package media

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/mediago-dev/mediago-drama/services/server/internal/service/shared"
)

// ProcessRequest selects a bounded media transformation; paths and commands are never client supplied.
type ProcessRequest struct {
	Action string  `json:"action" binding:"required"`
	Speed  float64 `json:"speed"`
	Start  float64 `json:"start"`
	End    float64 `json:"end"`
}

// ACT: atempo 的输出时长上限，覆盖 0.1 倍速下 10 分钟以上的素材。
const maxProcessedDuration = 2 * 60 * 60

func processingArgs(request ProcessRequest, duration float64, hasAudio bool) ([]string, string, string, error) {
	number := func(value float64) string { return strconv.FormatFloat(value, 'f', -1, 64) }
	finite := func(value float64) bool { return !math.IsNaN(value) && !math.IsInf(value, 0) }
	switch request.Action {
	case "speed":
		if !hasAudio || !finite(request.Speed) || request.Speed < 0.1 || request.Speed > 4 {
			return nil, "", "", fmt.Errorf("音频速度须在 0.1 至 4 倍之间，且素材须包含音轨")
		}
		tempo := request.Speed
		// ACT: 每级 atempo 保持在 0.5–2 倍，避免高倍时跳采样；0.1 倍展开为 0.5、0.5、0.5、0.8。
		filters := []string{}
		for tempo < 0.5 {
			filters = append(filters, "atempo=0.5")
			tempo /= 0.5
		}
		for tempo > 2 {
			filters = append(filters, "atempo=2")
			tempo /= 2
		}
		filters = append(filters, "atempo="+number(tempo))
		return []string{"-map", "0:a:0", "-vn", "-af", strings.Join(filters, ","), "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart"}, ".m4a", "audio/mp4", nil
	case "extractAudio":
		if !hasAudio {
			return nil, "", "", fmt.Errorf("视频没有音轨")
		}
		return []string{"-map", "0:a:0", "-vn", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart"}, ".m4a", "audio/mp4", nil
	case "mute":
		return []string{"-map", "0:v:0", "-an", "-c:v", "libx264", "-preset", "fast", "-crf", "18", "-pix_fmt", "yuv420p", "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2", "-movflags", "+faststart"}, ".mp4", "video/mp4", nil
	case "trim":
		if !finite(request.Start) || !finite(request.End) || request.Start < 0 || request.End <= request.Start || request.End > duration {
			return nil, "", "", fmt.Errorf("请选择有效的视频起止时间")
		}
		// ACT: 按帧精度重编码截取，奇数边长只补齐到偶数，不拉伸画面。
		return []string{"-ss", number(request.Start), "-t", number(request.End - request.Start), "-map", "0:v:0", "-map", "0:a:0?", "-c:v", "libx264", "-preset", "fast", "-crf", "18", "-pix_fmt", "yuv420p", "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart"}, ".mp4", "video/mp4", nil
	default:
		return nil, "", "", fmt.Errorf("未知媒体处理操作")
	}
}

// Process transforms an owned catalog asset and registers the resulting file without changing the source.
func (store *MediaAssets) Process(ctx context.Context, projectID, assetID string, request ProcessRequest) (MediaAsset, error) {
	asset, found, err := store.Get(assetID)
	if err != nil {
		return MediaAsset{}, fmt.Errorf("loading source asset: %w", err)
	}
	if !found || asset.ProjectID != projectID || asset.TrashedAt != "" {
		return MediaAsset{}, fmt.Errorf("项目素材不存在")
	}
	if (request.Action == "speed" && !sourceHasAudio(asset)) || (request.Action != "speed" && asset.Kind != MediaKindVideo) {
		return MediaAsset{}, fmt.Errorf("素材类型不支持此操作")
	}
	source, err := store.ServeFilePath(asset)
	if err != nil {
		return MediaAsset{}, fmt.Errorf("resolving source asset: %w", err)
	}
	ffmpeg, err := ResolveFFmpegPath(store.ffmpegPath, store.ffmpegBinDir)
	if err != nil {
		return MediaAsset{}, fmt.Errorf("locating ffmpeg: %w", err)
	}
	ffprobe, err := ResolveFFprobePath("", store.ffmpegBinDir)
	if err != nil {
		return MediaAsset{}, fmt.Errorf("locating ffprobe: %w", err)
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Minute)
	defer cancel()
	raw, err := exec.CommandContext(ctx, ffprobe, "-v", "error", "-show_format", "-show_streams", "-of", "json", source).Output()
	if err != nil {
		return MediaAsset{}, fmt.Errorf("probing source: %w", err)
	}
	var probe ffprobePayload
	if err = json.Unmarshal(raw, &probe); err != nil {
		return MediaAsset{}, fmt.Errorf("decoding source metadata: %w", err)
	}
	hasAudio := false
	for _, stream := range probe.Streams {
		if stream.CodecType == "audio" {
			hasAudio = true
		}
	}
	duration := metadataFromFFprobePayload(probe).DurationSeconds
	args, extension, mime, err := processingArgs(request, duration, hasAudio)
	if err != nil {
		return MediaAsset{}, err
	}
	// ACT: 0.1 倍速会把 10 分钟素材拉成约 100 分钟音频；处理上限按输出时长前置拦截，避免畸形输入长时间占用 ffmpeg。
	if request.Action == "speed" && !math.IsNaN(request.Speed) && request.Speed > 0 && duration/request.Speed > maxProcessedDuration {
		return MediaAsset{}, fmt.Errorf("变速后的音频时长超出 2 小时处理上限")
	}
	// ACT: 中间产物放在工作区内的临时目录，随工作区清理且不受系统临时目录权限影响。
	tempRoot := store.processingTempRoot()
	if tempRoot != "" {
		if err := os.MkdirAll(tempRoot, 0o700); err != nil {
			return MediaAsset{}, fmt.Errorf("creating processing root: %w", err)
		}
	}
	dir, err := os.MkdirTemp(tempRoot, "workflow-media-")
	if err != nil {
		return MediaAsset{}, fmt.Errorf("creating processing directory: %w", err)
	}
	defer os.RemoveAll(dir)
	output := filepath.Join(dir, "result"+extension)
	command := append([]string{"-nostdin", "-hide_banner", "-loglevel", "error", "-y", "-i", source}, args...)
	command = append(command, "-fs", strconv.Itoa(MaxMediaAssetUploadSize+1), output)
	if err = runPreviewFFmpeg(ctx, ffmpeg, command); err != nil {
		return MediaAsset{}, fmt.Errorf("processing media: %w", err)
	}
	// ACT: 结果必须含对应流且时长有效，避免把空的或损坏的产物登记成素材；先探测再读入，超长文件不必整体载入内存。
	raw, err = exec.CommandContext(ctx, ffprobe, "-v", "error", "-show_format", "-show_streams", "-of", "json", output).Output()
	if err != nil {
		return MediaAsset{}, fmt.Errorf("probing processed media: %w", err)
	}
	var processed ffprobePayload
	if err = json.Unmarshal(raw, &processed); err != nil {
		return MediaAsset{}, fmt.Errorf("decoding processed metadata: %w", err)
	}
	wanted := "video"
	if mime == "audio/mp4" {
		wanted = "audio"
	}
	hasStream := false
	for _, stream := range processed.Streams {
		if stream.CodecType == wanted {
			hasStream = true
		}
	}
	processedDuration := metadataFromFFprobePayload(processed).DurationSeconds
	if !hasStream || math.IsNaN(processedDuration) || processedDuration <= 0 {
		return MediaAsset{}, fmt.Errorf("处理结果无效，未保存素材")
	}
	file, err := os.Open(output)
	if err != nil {
		return MediaAsset{}, fmt.Errorf("opening processed media: %w", err)
	}
	defer file.Close()
	data, err := shared.ReadLimited(file, MaxMediaAssetUploadSize)
	if err != nil {
		return MediaAsset{}, fmt.Errorf("processed media exceeds the asset size limit: %w", err)
	}
	if err = ctx.Err(); err != nil {
		return MediaAsset{}, err
	}
	name := strings.TrimSuffix(asset.Filename, filepath.Ext(asset.Filename)) + "-" + request.Action + extension
	return store.saveBytesWithOptions(data, name, mime, "", MediaAssetSaveOptions{ProjectID: projectID, Source: MediaSourceToolbox})
}

// sourceHasAudio keeps the speed action available for video assets while still rejecting silent files.
func sourceHasAudio(asset MediaAsset) bool {
	return asset.Kind == MediaKindAudio || asset.Kind == MediaKindVideo
}

func (store *MediaAssets) processingTempRoot() string {
	if root := strings.TrimSpace(store.workspaceRoot); root != "" {
		return filepath.Join(root, ".mediago-drama", "temp")
	}
	return ""
}
