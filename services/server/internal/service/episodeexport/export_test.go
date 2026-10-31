package episodeexport

import (
	"context"
	"encoding/json"
	"errors"
	"math"
	"os"
	"path/filepath"
	"testing"

	servicemedia "github.com/mediago-dev/mediago-drama/services/server/internal/service/media"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/model"
)

type fakeMediaStore struct {
	assets map[string]servicemedia.MediaAsset
	paths  map[string]string
}

func (store fakeMediaStore) Get(id string) (servicemedia.MediaAsset, bool, error) {
	asset, ok := store.assets[id]
	return asset, ok, nil
}

func (store fakeMediaStore) ServeFilePath(asset servicemedia.MediaAsset) (string, error) {
	return store.paths[asset.ID], nil
}

type fakeRenderer struct {
	spec   servicemedia.EpisodeRenderSpec
	output string
	err    error
}

func (renderer *fakeRenderer) RenderEpisode(_ context.Context, outputPath string, spec servicemedia.EpisodeRenderSpec) error {
	renderer.spec = spec
	renderer.output = outputPath
	if renderer.err != nil {
		return renderer.err
	}
	return os.WriteFile(outputPath, []byte("rendered"), 0o600)
}

func TestRenderEpisodeUsesRealMediaLengthsAndMapsCaptions(t *testing.T) {
	media := fakeMediaStore{
		assets: map[string]servicemedia.MediaAsset{
			"video-a": {ID: "video-a", Kind: servicemedia.MediaKindVideo, DurationSeconds: 10.08},
			"video-b": {ID: "video-b", Kind: servicemedia.MediaKindVideo, DurationSeconds: 11.104},
			"music-a": {ID: "music-a", Kind: servicemedia.MediaKindAudio, DurationSeconds: 30},
		},
		paths: map[string]string{
			"video-a": "/tmp/video-a.mp4",
			"video-b": "/tmp/video-b.mp4",
			"music-a": "/tmp/music-a.mp3",
		},
	}
	renderer := &fakeRenderer{}
	service := NewService(media, renderer)
	episode := model.EpisodeRecord{
		Title:       "导出测试",
		AspectRatio: "16:9",
		Duration:    45,
		Tracks: []model.TimelineTrackRecord{
			{Type: "video", Label: "视频", Clips: []model.TimelineClipRecord{
				{ID: "a", Start: 0, End: 15, Status: "ready", VideoURL: "/api/v1/media-assets/video-a/content", Edit: &model.TimelineClipEditRecord{Speed: 1, Volume: 1, Scale: 1, Opacity: 1, Brightness: 1, Contrast: 1, Saturation: 1, Temperature: 1.2}},
				{ID: "b", Start: 15, End: 30, Status: "ready", VideoURL: "/api/v1/media-assets/video-b/content"},
				{ID: "c", Start: 30, End: 45, Status: "draft"},
			}},
			{Type: "caption", Label: "字幕", Clips: []model.TimelineClipRecord{
				{
					Start:   0,
					End:     5,
					Content: "第一句",
					CaptionStyle: &model.TimelineCaptionStyleRecord{
						FontSize:          52,
						Color:             "#FFCC00",
						Position:          "top",
						FontFamily:        "simsun",
						StrokeWidth:       4,
						StrokeColor:       "#112233",
						BackgroundColor:   "#000000",
						BackgroundOpacity: 50,
					},
				},
				{Start: 15, End: 20, Content: "第二句"},
			}},
			{Type: "music", Label: "音乐", Clips: []model.TimelineClipRecord{
				{Start: 0, End: 30, Status: "ready", AudioURL: "/api/v1/media-assets/music-a/content"},
			}},
		},
	}
	raw, err := json.Marshal(episode)
	if err != nil {
		t.Fatalf("marshalling episode: %v", err)
	}
	result, err := service.RenderEpisode(context.Background(), "project-1", Request{Episode: raw})
	if err != nil {
		t.Fatalf("RenderEpisode() error = %v", err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(result.CleanupDir) })

	if result.Title != "导出测试" || result.Width != 1920 || result.Height != 1080 {
		t.Fatalf("result = %#v", result)
	}
	if result.ClipCount != 2 || result.SkippedCount != 1 {
		t.Fatalf("clip count = %d, skipped = %d, want 2 and 1", result.ClipCount, result.SkippedCount)
	}
	if len(renderer.spec.Clips) == 0 || math.Abs(renderer.spec.Clips[0].Temperature-1.2) > 0.001 {
		t.Fatalf("first clip temperature = %#v, want 1.2", renderer.spec.Clips)
	}
	if math.Abs(result.Duration-21.184) > 0.001 {
		t.Fatalf("duration = %.3f, want 21.184", result.Duration)
	}
	if len(renderer.spec.Clips) != 2 ||
		math.Abs(renderer.spec.Clips[0].Duration-10.08) > 0.001 ||
		math.Abs(renderer.spec.Clips[1].Duration-11.104) > 0.001 {
		t.Fatalf("spec clips = %#v", renderer.spec.Clips)
	}
	if len(renderer.spec.Captions) != 2 ||
		math.Abs(renderer.spec.Captions[0].Start) > 0.001 ||
		math.Abs(renderer.spec.Captions[0].End-5) > 0.001 ||
		math.Abs(renderer.spec.Captions[1].Start-10.08) > 0.001 ||
		math.Abs(renderer.spec.Captions[1].End-15.08) > 0.001 ||
		renderer.spec.Captions[0].FontSize != 52 ||
		renderer.spec.Captions[0].Color != "#FFCC00" ||
		renderer.spec.Captions[0].Position != "top" ||
		renderer.spec.Captions[0].FontFamily != "simsun" ||
		renderer.spec.Captions[0].StrokeWidth != 4 ||
		renderer.spec.Captions[0].StrokeColor != "#112233" ||
		renderer.spec.Captions[0].BackgroundColor != "#000000" ||
		renderer.spec.Captions[0].BackgroundOpacity != 50 {
		t.Fatalf("spec captions = %#v", renderer.spec.Captions)
	}
	if len(renderer.spec.Audio) != 1 ||
		math.Abs(renderer.spec.Audio[0].Duration-result.Duration) > 0.001 {
		t.Fatalf("spec audio = %#v, duration = %.3f", renderer.spec.Audio, result.Duration)
	}
	if filepath.Dir(result.Path) != result.CleanupDir {
		t.Fatalf("result path = %q, cleanup = %q", result.Path, result.CleanupDir)
	}
}

func TestRenderEpisodeMergesMultipleVideoTracks(t *testing.T) {
	media := fakeMediaStore{
		assets: map[string]servicemedia.MediaAsset{
			"video-a": {ID: "video-a", Kind: servicemedia.MediaKindVideo, DurationSeconds: 10},
			"video-b": {ID: "video-b", Kind: servicemedia.MediaKindVideo, DurationSeconds: 10},
		},
		paths: map[string]string{
			"video-a": "/tmp/video-a.mp4",
			"video-b": "/tmp/video-b.mp4",
		},
	}
	renderer := &fakeRenderer{}
	service := NewService(media, renderer)
	episode := model.EpisodeRecord{
		AspectRatio: "16:9",
		Tracks: []model.TimelineTrackRecord{
			{Type: "video", Label: "视频", Clips: []model.TimelineClipRecord{
				{Start: 0, End: 10, Status: "ready", VideoURL: "/api/v1/media-assets/video-a/content"},
			}},
			{Type: "video", Label: "视频 2", Clips: []model.TimelineClipRecord{
				{Start: 10, End: 20, Status: "ready", VideoURL: "/api/v1/media-assets/video-b/content"},
			}},
		},
	}
	raw, _ := json.Marshal(episode)
	result, err := service.RenderEpisode(context.Background(), "project-1", Request{Episode: raw})
	if err != nil {
		t.Fatalf("RenderEpisode() error = %v", err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(result.CleanupDir) })
	if result.ClipCount != 2 || len(renderer.spec.Clips) != 2 {
		t.Fatalf("clip count = %d, spec clips = %d, want 2", result.ClipCount, len(renderer.spec.Clips))
	}
	if math.Abs(result.Duration-20) > 0.001 {
		t.Fatalf("duration = %.3f, want 20", result.Duration)
	}
	if renderer.spec.Clips[0].Path != "/tmp/video-a.mp4" || renderer.spec.Clips[1].Path != "/tmp/video-b.mp4" {
		t.Fatalf("spec clips = %#v", renderer.spec.Clips)
	}
}

func TestRenderEpisodeRejectsMiddleGap(t *testing.T) {
	media := fakeMediaStore{
		assets: map[string]servicemedia.MediaAsset{
			"video-a": {ID: "video-a", Kind: servicemedia.MediaKindVideo, DurationSeconds: 10},
			"video-b": {ID: "video-b", Kind: servicemedia.MediaKindVideo, DurationSeconds: 10},
		},
		paths: map[string]string{
			"video-a": "/tmp/video-a.mp4",
			"video-b": "/tmp/video-b.mp4",
		},
	}
	service := NewService(media, &fakeRenderer{})
	episode := model.EpisodeRecord{
		AspectRatio: "16:9",
		Tracks: []model.TimelineTrackRecord{{Type: "video", Clips: []model.TimelineClipRecord{
			{Start: 0, End: 10, Status: "ready", VideoURL: "/api/v1/media-assets/video-a/content"},
			{Start: 12, End: 20, Status: "ready", VideoURL: "/api/v1/media-assets/video-b/content"},
		}}},
	}
	raw, _ := json.Marshal(episode)
	_, err := service.RenderEpisode(context.Background(), "project-1", Request{Episode: raw})
	if !errors.Is(err, ErrInvalidTimeline) {
		t.Fatalf("error = %v, want ErrInvalidTimeline", err)
	}
}

func TestRenderEpisodeRequiresVideo(t *testing.T) {
	service := NewService(fakeMediaStore{}, &fakeRenderer{})
	raw := json.RawMessage(`{"aspectRatio":"16:9","tracks":[{"type":"caption","clips":[]}]}`)
	_, err := service.RenderEpisode(context.Background(), "project-1", Request{Episode: raw})
	if !errors.Is(err, ErrNoVideoClips) {
		t.Fatalf("error = %v, want ErrNoVideoClips", err)
	}
}

func TestRenderEpisodePropagatesRendererError(t *testing.T) {
	media := fakeMediaStore{
		assets: map[string]servicemedia.MediaAsset{
			"video-a": {ID: "video-a", Kind: servicemedia.MediaKindVideo, DurationSeconds: 2},
		},
		paths: map[string]string{"video-a": "/tmp/video-a.mp4"},
	}
	renderer := &fakeRenderer{err: errors.New("ffmpeg exploded")}
	service := NewService(media, renderer)
	raw := json.RawMessage(`{"aspectRatio":"16:9","tracks":[{"type":"video","clips":[{"start":0,"end":2,"status":"ready","videoUrl":"/api/v1/media-assets/video-a/content"}]}]}`)
	_, err := service.RenderEpisode(context.Background(), "project-1", Request{Episode: raw})
	if err == nil || err.Error() != "ffmpeg exploded" {
		t.Fatalf("error = %v, want renderer error", err)
	}
}
