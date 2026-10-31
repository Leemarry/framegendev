package episodeexport

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"

	servicemedia "github.com/mediago-dev/mediago-drama/services/server/internal/service/media"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/model"
)

// Export errors returned by the episode export service.
var (
	ErrInvalidTimeline  = errors.New("invalid episode timeline")
	ErrNoVideoClips     = errors.New("episode has no generated video clips")
	ErrMediaUnavailable = errors.New("episode media is unavailable")
)

// MediaStore supplies local media files referenced by an episode.
type MediaStore interface {
	Get(id string) (servicemedia.MediaAsset, bool, error)
	ServeFilePath(asset servicemedia.MediaAsset) (string, error)
}

// Renderer renders a resolved timeline into an MP4 file.
type Renderer interface {
	RenderEpisode(ctx context.Context, outputPath string, spec servicemedia.EpisodeRenderSpec) error
}

// Options controls episode export size.
type Options struct {
	Resolution string `json:"resolution,omitempty"`
}

// Request is the HTTP payload for rendering the current workbench timeline.
type Request struct {
	Episode    json.RawMessage `json:"episode"`
	Resolution string          `json:"resolution,omitempty"`
}

// Result describes a rendered episode export.
type Result struct {
	Path         string
	CleanupDir   string
	Title        string
	Duration     float64
	Width        int
	Height       int
	ClipCount    int
	SkippedCount int
}

// Service renders persisted or unsaved episode timeline JSON to MP4.
type Service struct {
	media    MediaStore
	renderer Renderer
	tempDir  string
}

// NewService creates an episode export service.
func NewService(media MediaStore, renderer Renderer) *Service {
	return &Service{media: media, renderer: renderer}
}

// RenderEpisode resolves episode media and renders it to a temporary MP4.
func (service *Service) RenderEpisode(ctx context.Context, projectID string, request Request) (Result, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if service == nil || service.media == nil || service.renderer == nil {
		return Result{}, errors.New("episode export service is unavailable")
	}
	projectID = strings.TrimSpace(projectID)
	if projectID == "" {
		return Result{}, fmt.Errorf("%w: projectId is required", ErrInvalidTimeline)
	}
	if len(request.Episode) == 0 {
		return Result{}, fmt.Errorf("%w: episode is required", ErrInvalidTimeline)
	}

	var episode model.EpisodeRecord
	if err := json.Unmarshal(request.Episode, &episode); err != nil {
		return Result{}, fmt.Errorf("%w: episode must be valid JSON: %v", ErrInvalidTimeline, err)
	}
	width, height, err := canvasSize(episode.AspectRatio, request.Resolution)
	if err != nil {
		return Result{}, err
	}
	videoClips, err := episodeVideoClips(episode)
	if err != nil {
		return Result{}, err
	}

	spec := servicemedia.EpisodeRenderSpec{
		Width:  width,
		Height: height,
		FPS:    30,
	}
	segments := make([]timelineSegment, 0, len(videoClips))
	outputStart := 0.0
	previousEnd := 0.0
	foundReady := false
	skippedCount := 0
	for index, clip := range videoClips {
		if err := ctx.Err(); err != nil {
			return Result{}, err
		}
		ready := strings.TrimSpace(clip.Status) == "ready" && strings.TrimSpace(clip.VideoURL) != ""
		if !ready {
			if hasReadyVideoClipAfter(videoClips, index) {
				return Result{}, fmt.Errorf("%w: 视频轨第 %d 段未生成，无法导出完整成片", ErrInvalidTimeline, index+1)
			}
			skippedCount++
			continue
		}
		if !foundReady && clip.Start > 1.0/30 {
			return Result{}, fmt.Errorf("%w: 视频轨开头有空白区间", ErrInvalidTimeline)
		}
		if foundReady && clip.Start > previousEnd+1.0/30 {
			return Result{}, fmt.Errorf("%w: 视频轨第 %d 段前有空白区间", ErrInvalidTimeline, index+1)
		}
		if foundReady && clip.Start < previousEnd-1.0/30 {
			return Result{}, fmt.Errorf("%w: 视频轨第 %d 段与上一段重叠", ErrInvalidTimeline, index+1)
		}
		if clip.Start < 0 || clip.End <= clip.Start {
			return Result{}, fmt.Errorf("%w: 视频轨第 %d 段时间无效", ErrInvalidTimeline, index+1)
		}
		edit := normalizedEdit(clip.Edit)
		if err := validateEdit(edit); err != nil {
			return Result{}, fmt.Errorf("%w: 视频轨第 %d 段%s", ErrInvalidTimeline, index+1, err.Error())
		}
		filePath, asset, err := service.resolveMedia(projectID, clip.VideoURL, servicemedia.MediaKindVideo)
		if err != nil {
			return Result{}, fmt.Errorf("视频轨第 %d 段：%w", index+1, err)
		}
		slotDuration := clip.End - clip.Start
		actualDuration := slotDuration
		if asset.DurationSeconds > 0 {
			available := (asset.DurationSeconds - edit.SourceIn) / edit.Speed
			if available <= 0 {
				return Result{}, fmt.Errorf("%w: 视频轨第 %d 段素材起点超出时长", ErrInvalidTimeline, index+1)
			}
			if available < actualDuration {
				actualDuration = available
			}
		}
		if actualDuration < 1.0/30 {
			return Result{}, fmt.Errorf("%w: 视频轨第 %d 段可导出时长不足一帧", ErrInvalidTimeline, index+1)
		}
		if edit.FadeIn+edit.FadeOut > actualDuration+1e-6 {
			return Result{}, fmt.Errorf("%w: 视频轨第 %d 段淡入淡出时长超过片段时长", ErrInvalidTimeline, index+1)
		}
		spec.Clips = append(spec.Clips, servicemedia.EpisodeRenderClip{
			Path:        filePath,
			SourceIn:    edit.SourceIn,
			Duration:    actualDuration,
			Speed:       edit.Speed,
			Volume:      edit.Volume,
			FadeIn:      edit.FadeIn,
			FadeOut:     edit.FadeOut,
			X:           edit.X,
			Y:           edit.Y,
			Scale:       edit.Scale,
			Rotation:    edit.Rotation,
			Opacity:     edit.Opacity,
			Brightness:  edit.Brightness,
			Contrast:    edit.Contrast,
			Saturation:  edit.Saturation,
			Temperature: edit.Temperature,
		})
		segments = append(segments, timelineSegment{
			originalStart: clip.Start,
			originalEnd:   clip.End,
			outputStart:   outputStart,
			outputEnd:     outputStart + actualDuration,
		})
		outputStart += actualDuration
		previousEnd = clip.End
		foundReady = true
	}
	if len(spec.Clips) == 0 {
		return Result{}, ErrNoVideoClips
	}
	spec.Duration = outputStart

	for _, track := range episode.Tracks {
		if strings.TrimSpace(track.Type) != "caption" {
			continue
		}
		for _, clip := range track.Clips {
			text := strings.TrimSpace(clip.Content)
			if text == "" {
				continue
			}
			start := mapTimelineTime(segments, clip.Start)
			end := mapTimelineTime(segments, clip.End)
			if end-start < 0.05 {
				continue
			}
			spec.Captions = append(spec.Captions, servicemedia.EpisodeRenderCaption{
				Text:              text,
				Start:             start,
				End:               end,
				FontSize:          captionStyleFontSize(clip.CaptionStyle),
				Color:             captionStyleColor(clip.CaptionStyle),
				Position:          captionStylePosition(clip.CaptionStyle),
				FontFamily:        captionStyleFontFamily(clip.CaptionStyle),
				StrokeWidth:       captionStyleStrokeWidth(clip.CaptionStyle),
				StrokeColor:       captionStyleStrokeColor(clip.CaptionStyle),
				BackgroundColor:   captionStyleBackgroundColor(clip.CaptionStyle),
				BackgroundOpacity: captionStyleBackgroundOpacity(clip.CaptionStyle),
			})
		}
	}
	sort.SliceStable(spec.Captions, func(first, second int) bool {
		return spec.Captions[first].Start < spec.Captions[second].Start
	})

	for _, track := range episode.Tracks {
		if track.Type != "voiceover" && track.Type != "music" {
			continue
		}
		for index, clip := range track.Clips {
			if err := ctx.Err(); err != nil {
				return Result{}, err
			}
			if strings.TrimSpace(clip.AudioURL) == "" {
				continue
			}
			edit := normalizedEdit(clip.Edit)
			if err := validateEdit(edit); err != nil {
				return Result{}, fmt.Errorf("%w: %s第 %d 段%s", ErrInvalidTimeline, track.Label, index+1, err.Error())
			}
			filePath, asset, err := service.resolveMedia(projectID, clip.AudioURL, servicemedia.MediaKindAudio)
			if err != nil {
				return Result{}, fmt.Errorf("%s第 %d 段：%w", track.Label, index+1, err)
			}
			start := mapTimelineTime(segments, clip.Start)
			end := mapTimelineTime(segments, clip.End)
			if end-start < 0.05 {
				continue
			}
			targetDuration := end - start
			if asset.DurationSeconds > 0 {
				available := (asset.DurationSeconds - edit.SourceIn) / edit.Speed
				if available <= 0 {
					return Result{}, fmt.Errorf("%w: %s第 %d 段素材起点超出时长", ErrInvalidTimeline, track.Label, index+1)
				}
				if available < targetDuration {
					targetDuration = available
				}
			}
			if targetDuration < 0.05 {
				continue
			}
			if edit.FadeIn+edit.FadeOut > targetDuration+1e-6 {
				return Result{}, fmt.Errorf("%w: %s第 %d 段淡入淡出时长超过片段时长", ErrInvalidTimeline, track.Label, index+1)
			}
			spec.Audio = append(spec.Audio, servicemedia.EpisodeRenderAudio{
				Path:     filePath,
				SourceIn: edit.SourceIn,
				Duration: targetDuration,
				Speed:    edit.Speed,
				Volume:   edit.Volume,
				FadeIn:   edit.FadeIn,
				FadeOut:  edit.FadeOut,
				Start:    start,
			})
		}
	}
	sort.SliceStable(spec.Audio, func(first, second int) bool {
		return spec.Audio[first].Start < spec.Audio[second].Start
	})

	cleanupDir, err := os.MkdirTemp(service.tempDir, "mediago-episode-export-*")
	if err != nil {
		return Result{}, fmt.Errorf("creating episode export directory: %w", err)
	}
	outputPath := filepath.Join(cleanupDir, "episode.mp4")
	if err := service.renderer.RenderEpisode(ctx, outputPath, spec); err != nil {
		_ = os.RemoveAll(cleanupDir)
		return Result{}, err
	}
	title := strings.TrimSpace(episode.Title)
	if title == "" {
		title = "成片"
	}
	return Result{
		Path:         outputPath,
		CleanupDir:   cleanupDir,
		Title:        title,
		Duration:     spec.Duration,
		Width:        width,
		Height:       height,
		ClipCount:    len(spec.Clips),
		SkippedCount: skippedCount,
	}, nil
}

type timelineSegment struct {
	originalStart float64
	originalEnd   float64
	outputStart   float64
	outputEnd     float64
}

func mapTimelineTime(segments []timelineSegment, value float64) float64 {
	if len(segments) == 0 {
		return 0
	}
	if value <= segments[0].originalStart {
		return segments[0].outputStart
	}
	for _, segment := range segments {
		if value <= segment.originalEnd {
			offset := value - segment.originalStart
			if maxOffset := segment.outputEnd - segment.outputStart; offset > maxOffset {
				offset = maxOffset
			}
			return segment.outputStart + offset
		}
	}
	return segments[len(segments)-1].outputEnd
}

func episodeVideoClips(episode model.EpisodeRecord) ([]model.TimelineClipRecord, error) {
	var clips []model.TimelineClipRecord
	for _, candidate := range episode.Tracks {
		if strings.TrimSpace(candidate.Type) != "video" {
			continue
		}
		clips = append(clips, candidate.Clips...)
	}
	if len(clips) == 0 {
		return nil, ErrNoVideoClips
	}
	sort.SliceStable(clips, func(first, second int) bool {
		if clips[first].Start == clips[second].Start {
			return clips[first].End < clips[second].End
		}
		return clips[first].Start < clips[second].Start
	})
	return clips, nil
}

func hasReadyVideoClipAfter(clips []model.TimelineClipRecord, index int) bool {
	for _, clip := range clips[index+1:] {
		if strings.TrimSpace(clip.Status) == "ready" && strings.TrimSpace(clip.VideoURL) != "" {
			return true
		}
	}
	return false
}

func normalizedEdit(edit *model.TimelineClipEditRecord) model.TimelineClipEditRecord {
	if edit == nil {
		return model.TimelineClipEditRecord{
			Speed:       1,
			Volume:      1,
			Scale:       1,
			Opacity:     1,
			Brightness:  1,
			Contrast:    1,
			Saturation:  1,
			Temperature: 1,
		}
	}
	normalized := *edit
	if normalized.Speed == 0 {
		normalized.Speed = 1
	}
	if normalized.Scale == 0 {
		normalized.Scale = 1
	}
	if normalized.Brightness == 0 {
		normalized.Brightness = 1
	}
	if normalized.Contrast == 0 {
		normalized.Contrast = 1
	}
	if normalized.Saturation == 0 {
		normalized.Saturation = 1
	}
	if normalized.Temperature == 0 {
		normalized.Temperature = 1
	}
	return normalized
}

func validateEdit(edit model.TimelineClipEditRecord) error {
	values := []float64{
		edit.SourceIn,
		edit.Speed,
		edit.Volume,
		edit.FadeIn,
		edit.FadeOut,
		edit.X,
		edit.Y,
		edit.Scale,
		edit.Rotation,
		edit.Opacity,
		edit.Brightness,
		edit.Contrast,
		edit.Saturation,
		edit.Temperature,
	}
	for _, value := range values {
		if math.IsNaN(value) || math.IsInf(value, 0) {
			return errors.New("参数必须是有效数字")
		}
	}
	if edit.SourceIn < 0 ||
		edit.Speed < 0.25 ||
		edit.Speed > 4 ||
		edit.Volume < 0 ||
		edit.Volume > 2 ||
		edit.FadeIn < 0 ||
		edit.FadeOut < 0 ||
		edit.X < -1 ||
		edit.X > 1 ||
		edit.Y < -1 ||
		edit.Y > 1 ||
		edit.Scale < 0.1 ||
		edit.Scale > 3 ||
		math.Abs(edit.Rotation) > 180 ||
		edit.Opacity < 0 ||
		edit.Opacity > 1 ||
		edit.Brightness < 0.1 ||
		edit.Brightness > 2 ||
		edit.Contrast < 0.1 ||
		edit.Contrast > 2 ||
		edit.Saturation < 0.1 ||
		edit.Saturation > 2 ||
		edit.Temperature < 0.5 ||
		edit.Temperature > 1.5 {
		return errors.New("参数超出有效范围")
	}
	return nil
}

func (service *Service) resolveMedia(projectID string, rawURL string, kind string) (string, servicemedia.MediaAsset, error) {
	assetID, ok := mediaAssetIDFromURL(rawURL)
	if !ok {
		return "", servicemedia.MediaAsset{}, fmt.Errorf("%w: unsupported media url", ErrMediaUnavailable)
	}
	asset, ok, err := service.media.Get(assetID)
	if err != nil {
		return "", servicemedia.MediaAsset{}, err
	}
	if !ok {
		return "", servicemedia.MediaAsset{}, fmt.Errorf("%w: media asset %s was not found", ErrMediaUnavailable, assetID)
	}
	if strings.TrimSpace(asset.ProjectID) != "" && asset.ProjectID != projectID {
		return "", servicemedia.MediaAsset{}, fmt.Errorf("%w: media asset %s was not found", ErrMediaUnavailable, assetID)
	}
	if asset.Kind != kind {
		return "", servicemedia.MediaAsset{}, fmt.Errorf("%w: media asset %s has the wrong kind", ErrMediaUnavailable, assetID)
	}
	filePath, err := service.media.ServeFilePath(asset)
	if err != nil {
		return "", servicemedia.MediaAsset{}, fmt.Errorf("%w: media asset %s is unavailable", ErrMediaUnavailable, assetID)
	}
	return filePath, asset, nil
}

func canvasSize(aspectRatio string, resolution string) (int, int, error) {
	ratio := strings.TrimSpace(aspectRatio)
	switch ratio {
	case "", "16:9":
		ratio = "16:9"
	case "9:16", "1:1":
	default:
		return 0, 0, fmt.Errorf("%w: 不支持的画幅 %s", ErrInvalidTimeline, aspectRatio)
	}
	high := strings.TrimSpace(resolution) != "720p"
	switch ratio {
	case "9:16":
		if high {
			return 1080, 1920, nil
		}
		return 720, 1280, nil
	case "1:1":
		if high {
			return 1080, 1080, nil
		}
		return 720, 720, nil
	default:
		if high {
			return 1920, 1080, nil
		}
		return 1280, 720, nil
	}
}

func mediaAssetIDFromURL(value string) (string, bool) {
	parsed, err := url.Parse(strings.TrimSpace(value))
	if err != nil {
		return "", false
	}
	segments := strings.Split(parsed.Path, "/")
	for index, segment := range segments {
		switch {
		case segment == "media-assets" && index+2 < len(segments) && segments[index+2] == "content":
			return cleanMediaAssetIDSegment(segments[index+1])
		case segment == "media" &&
			index+3 < len(segments) &&
			segments[index+1] == "assets" &&
			segments[index+3] == "content":
			return cleanMediaAssetIDSegment(segments[index+2])
		}
	}
	return "", false
}

func cleanMediaAssetIDSegment(segment string) (string, bool) {
	id, err := url.PathUnescape(segment)
	if err != nil {
		return "", false
	}
	id = strings.TrimSpace(id)
	return id, id != ""
}

func captionStyleFontSize(style *model.TimelineCaptionStyleRecord) int {
	if style == nil {
		return 0
	}
	return style.FontSize
}

func captionStyleColor(style *model.TimelineCaptionStyleRecord) string {
	if style == nil {
		return ""
	}
	return style.Color
}

func captionStylePosition(style *model.TimelineCaptionStyleRecord) string {
	if style == nil {
		return ""
	}
	return style.Position
}

func captionStyleFontFamily(style *model.TimelineCaptionStyleRecord) string {
	if style == nil {
		return ""
	}
	return style.FontFamily
}

func captionStyleStrokeWidth(style *model.TimelineCaptionStyleRecord) int {
	if style == nil {
		return 0
	}
	return style.StrokeWidth
}

func captionStyleStrokeColor(style *model.TimelineCaptionStyleRecord) string {
	if style == nil {
		return ""
	}
	return style.StrokeColor
}

func captionStyleBackgroundColor(style *model.TimelineCaptionStyleRecord) string {
	if style == nil {
		return ""
	}
	return style.BackgroundColor
}

func captionStyleBackgroundOpacity(style *model.TimelineCaptionStyleRecord) int {
	if style == nil {
		return 0
	}
	return style.BackgroundOpacity
}
