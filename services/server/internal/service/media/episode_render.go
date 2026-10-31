package media

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
)

// EpisodeRenderClip is one normalized video clip in an episode export.
type EpisodeRenderClip struct {
	Path        string
	SourceIn    float64
	Duration    float64
	Speed       float64
	Volume      float64
	FadeIn      float64
	FadeOut     float64
	X           float64
	Y           float64
	Scale       float64
	Rotation    float64
	Opacity     float64
	Brightness  float64
	Contrast    float64
	Saturation  float64
	Temperature float64
}

// EpisodeRenderAudio is one external audio clip in an episode export.
type EpisodeRenderAudio struct {
	Path     string
	SourceIn float64
	Duration float64
	Speed    float64
	Volume   float64
	FadeIn   float64
	FadeOut  float64
	Start    float64
}

// EpisodeRenderCaption is one burned-in caption in an episode export.
type EpisodeRenderCaption struct {
	Text              string
	Start             float64
	End               float64
	FontSize          int
	Color             string
	Position          string
	FontFamily        string
	StrokeWidth       int
	StrokeColor       string
	BackgroundColor   string
	BackgroundOpacity int
}

// EpisodeRenderSpec describes a fully resolved timeline export.
type EpisodeRenderSpec struct {
	Width    int
	Height   int
	FPS      int
	Duration float64
	Clips    []EpisodeRenderClip
	Audio    []EpisodeRenderAudio
	Captions []EpisodeRenderCaption
}

// EpisodeTimelineRenderer renders a resolved timeline into a single MP4.
type EpisodeTimelineRenderer struct {
	ffmpegPath   string
	ffmpegBinDir string
	ffprobePath  string
	probeAudio   func(context.Context, string) (bool, error)
}

// NewEpisodeTimelineRenderer returns a renderer backed by ffmpeg/ffprobe.
func NewEpisodeTimelineRenderer(ffmpegPath string, binDir string) *EpisodeTimelineRenderer {
	renderer := &EpisodeTimelineRenderer{
		ffmpegPath:   strings.TrimSpace(ffmpegPath),
		ffmpegBinDir: strings.TrimSpace(binDir),
	}
	renderer.probeAudio = renderer.hasAudioStream
	return renderer
}

// RenderEpisode renders spec to outputPath.
func (renderer *EpisodeTimelineRenderer) RenderEpisode(ctx context.Context, outputPath string, spec EpisodeRenderSpec) error {
	if renderer == nil {
		return errors.New("episode timeline renderer is nil")
	}
	if strings.TrimSpace(outputPath) == "" {
		return errors.New("episode export output path is required")
	}
	if len(spec.Clips) == 0 {
		return errors.New("episode export requires at least one video clip")
	}
	if spec.Width <= 0 || spec.Height <= 0 || spec.FPS <= 0 || spec.Duration <= 0 {
		return errors.New("episode export canvas is invalid")
	}
	ffmpegPath, err := ResolveFFmpegPath(renderer.ffmpegPath, renderer.ffmpegBinDir)
	if err != nil {
		return err
	}
	workDir, err := os.MkdirTemp("", "mediago-episode-export-*")
	if err != nil {
		return fmt.Errorf("creating episode export workspace: %w", err)
	}
	defer func() { _ = os.RemoveAll(workDir) }()

	clipPaths := make([]string, 0, len(spec.Clips))
	for index, clip := range spec.Clips {
		if err := ctx.Err(); err != nil {
			return err
		}
		hasAudio, probeErr := renderer.probeAudio(ctx, clip.Path)
		if probeErr != nil {
			return fmt.Errorf("probing clip %d audio: %w", index+1, probeErr)
		}
		clipPath := filepath.Join(workDir, fmt.Sprintf("clip-%03d.mp4", index))
		args, buildErr := buildEpisodeClipArgs(clip, hasAudio, spec.Width, spec.Height, spec.FPS, clipPath)
		if buildErr != nil {
			return fmt.Errorf("building clip %d render args: %w", index+1, buildErr)
		}
		if runErr := runEpisodeFFmpeg(ctx, ffmpegPath, args); runErr != nil {
			return fmt.Errorf("rendering clip %d: %w", index+1, runErr)
		}
		clipPaths = append(clipPaths, clipPath)
	}

	joinedPath := filepath.Join(workDir, "joined.mp4")
	concatArgs, err := buildEpisodeConcatArgs(clipPaths, joinedPath)
	if err != nil {
		return err
	}
	if err := runEpisodeFFmpeg(ctx, ffmpegPath, concatArgs); err != nil {
		return fmt.Errorf("concatenating episode clips: %w", err)
	}

	if len(spec.Audio) == 0 && len(spec.Captions) == 0 {
		return copyEpisodeExportFile(joinedPath, outputPath)
	}

	captionPaths := make([]string, len(spec.Captions))
	for index, caption := range spec.Captions {
		path := filepath.Join(workDir, fmt.Sprintf("caption-%03d.txt", index))
		if err := os.WriteFile(path, []byte(caption.Text), 0o600); err != nil {
			return fmt.Errorf("writing caption %d: %w", index+1, err)
		}
		captionPaths[index] = path
	}
	finalArgs, err := buildEpisodeFinalArgs(spec, captionPaths, joinedPath, outputPath)
	if err != nil {
		return err
	}
	if err := runEpisodeFFmpeg(ctx, ffmpegPath, finalArgs); err != nil {
		return fmt.Errorf("mixing episode audio/captions: %w", err)
	}
	return nil
}

func runEpisodeFFmpeg(ctx context.Context, ffmpegPath string, args []string) error {
	command := exec.CommandContext(ctx, ffmpegPath, args...)
	var stderr strings.Builder
	command.Stderr = &stderr
	if err := command.Run(); err != nil {
		message := strings.TrimSpace(stderr.String())
		if message != "" {
			return fmt.Errorf("ffmpeg export failed: %w: %s", err, message)
		}
		return fmt.Errorf("ffmpeg export failed: %w", err)
	}
	return nil
}

func (renderer *EpisodeTimelineRenderer) hasAudioStream(ctx context.Context, path string) (bool, error) {
	ffprobePath := strings.TrimSpace(renderer.ffprobePath)
	if ffprobePath == "" {
		var err error
		ffprobePath, err = ResolveFFprobePath("", renderer.ffmpegBinDir)
		if err != nil {
			return false, err
		}
	}
	command := exec.CommandContext(
		ctx,
		ffprobePath,
		"-v", "error",
		"-select_streams", "a:0",
		"-show_entries", "stream=index",
		"-of", "csv=p=0",
		path,
	)
	output, err := command.Output()
	if err != nil {
		return false, fmt.Errorf("ffprobe audio stream: %w", err)
	}
	return strings.TrimSpace(string(output)) != "", nil
}

func buildEpisodeClipArgs(clip EpisodeRenderClip, hasAudio bool, width int, height int, fps int, outputPath string) ([]string, error) {
	if strings.TrimSpace(clip.Path) == "" {
		return nil, errors.New("clip path is required")
	}
	if clip.Duration <= 0 || clip.Speed <= 0 || clip.SourceIn < 0 {
		return nil, errors.New("clip timing is invalid")
	}
	if width <= 0 || height <= 0 || fps <= 0 {
		return nil, errors.New("clip canvas is invalid")
	}
	if clip.Scale <= 0 || clip.Opacity < 0 || clip.Opacity > 1 {
		return nil, errors.New("clip transform is invalid")
	}
	brightness := clip.Brightness
	if brightness == 0 {
		brightness = 1
	}
	contrast := clip.Contrast
	if contrast == 0 {
		contrast = 1
	}
	saturation := clip.Saturation
	if saturation == 0 {
		saturation = 1
	}
	temperature := clip.Temperature
	if temperature == 0 {
		temperature = 1
	}
	if brightness < 0.1 || brightness > 2 || contrast < 0.1 || contrast > 2 || saturation < 0.1 || saturation > 2 || temperature < 0.5 || temperature > 1.5 {
		return nil, errors.New("clip color adjustment is invalid")
	}

	args := []string{"-hide_banner", "-loglevel", "error", "-nostdin"}
	if clip.SourceIn > 0 {
		args = append(args, "-ss", formatSeconds(clip.SourceIn))
	}
	args = append(args, "-i", clip.Path)
	if !hasAudio {
		args = append(args,
			"-f", "lavfi",
			"-t", formatSeconds(clip.Duration),
			"-i", "anullsrc=channel_layout=stereo:sample_rate=48000",
		)
	}

	sourceDuration := clip.Duration * clip.Speed
	videoFilter := fmt.Sprintf(
		"[0:v:0]trim=duration=%.6f,setpts=(PTS-STARTPTS)/%.6f,fps=%d,scale=iw*%.6f:ih*%.6f,scale=trunc(iw/2)*2:trunc(ih/2)*2",
		sourceDuration,
		clip.Speed,
		fps,
		clip.Scale,
		clip.Scale,
	)
	rotation := clip.Rotation * math.Pi / 180
	if math.Abs(rotation) > 1e-9 {
		videoFilter += fmt.Sprintf(
			",rotate=%.8f:ow=rotw(%.8f):oh=roth(%.8f):c=none",
			rotation,
			rotation,
			rotation,
		)
	}
	if math.Abs(brightness-1) > 1e-9 || math.Abs(contrast-1) > 1e-9 || math.Abs(saturation-1) > 1e-9 {
		videoFilter += fmt.Sprintf(
			",eq=brightness=%.6f:contrast=%.6f:saturation=%.6f",
			brightness-1,
			contrast,
			saturation,
		)
	}
	if math.Abs(temperature-1) > 1e-9 {
		videoFilter += fmt.Sprintf(
			",colorbalance=rs=%.6f:bs=%.6f",
			0.5*(temperature-1),
			-0.5*(temperature-1),
		)
	}
	videoFilter += fmt.Sprintf(",format=rgba,colorchannelmixer=aa=%.6f[vclip];", clip.Opacity)
	videoFilter += fmt.Sprintf(
		"color=c=black:s=%dx%d:r=%d:d=%.6f[bg];[bg][vclip]overlay=x=(main_w-overlay_w)/2%+.6f:y=(main_h-overlay_h)/2%+.6f:shortest=1,tpad=stop_mode=clone:stop_duration=%.6f,trim=duration=%.6f,format=yuv420p[v]",
		width,
		height,
		fps,
		clip.Duration,
		clip.X*float64(width)/2,
		clip.Y*float64(height)/2,
		clip.Duration,
		clip.Duration,
	)

	audioFilter := "[1:a]anull[a]"
	if hasAudio {
		audioFilter = fmt.Sprintf(
			"[0:a:0]atrim=duration=%.6f,asetpts=PTS-STARTPTS%s,volume=%.6f%s,apad=pad_dur=%.6f,atrim=duration=%.6f[a]",
			sourceDuration,
			atempoFilter(clip.Speed),
			clip.Volume,
			afadeFilter(clip.FadeIn, clip.FadeOut, clip.Duration),
			clip.Duration,
			clip.Duration,
		)
	}
	filter := videoFilter + ";" + audioFilter

	args = append(args,
		"-filter_complex", filter,
		"-map", "[v]",
		"-map", "[a]",
		"-c:v", "libx264",
		"-preset", "veryfast",
		"-crf", "18",
		"-pix_fmt", "yuv420p",
		"-r", strconv.Itoa(fps),
		"-g", strconv.Itoa(fps*2),
		"-c:a", "aac",
		"-b:a", "192k",
		"-ar", "48000",
		"-ac", "2",
		"-t", formatSeconds(clip.Duration),
		"-movflags", "+faststart",
		"-f", "mp4",
		"-y", outputPath,
	)
	return args, nil
}

func buildEpisodeConcatArgs(clipPaths []string, outputPath string) ([]string, error) {
	if len(clipPaths) == 0 {
		return nil, errors.New("at least one normalized clip is required")
	}
	listPath := filepath.Join(filepath.Dir(outputPath), "concat.txt")
	file, err := os.Create(listPath)
	if err != nil {
		return nil, fmt.Errorf("creating concat list: %w", err)
	}
	writer := bufio.NewWriter(file)
	for _, clipPath := range clipPaths {
		if _, err := fmt.Fprintf(writer, "file '%s'\n", strings.ReplaceAll(clipPath, "'", "'\\''")); err != nil {
			_ = file.Close()
			return nil, fmt.Errorf("writing concat list: %w", err)
		}
	}
	if err := writer.Flush(); err != nil {
		_ = file.Close()
		return nil, fmt.Errorf("flushing concat list: %w", err)
	}
	if err := file.Close(); err != nil {
		return nil, fmt.Errorf("closing concat list: %w", err)
	}
	return []string{
		"-hide_banner", "-loglevel", "error", "-nostdin",
		"-f", "concat",
		"-safe", "0",
		"-i", listPath,
		"-c", "copy",
		"-movflags", "+faststart",
		"-f", "mp4",
		"-y", outputPath,
	}, nil
}

func buildEpisodeFinalArgs(spec EpisodeRenderSpec, captionPaths []string, inputPath string, outputPath string) ([]string, error) {
	if len(spec.Captions) != len(captionPaths) {
		return nil, errors.New("caption text files do not match captions")
	}
	args := []string{"-hide_banner", "-loglevel", "error", "-nostdin", "-i", inputPath}
	for _, audio := range spec.Audio {
		args = append(args, "-i", audio.Path)
	}

	filters := make([]string, 0, len(spec.Captions)+len(spec.Audio)+2)
	videoLabel := "0:v"
	if len(spec.Captions) > 0 {
		for index, caption := range spec.Captions {
			outputLabel := fmt.Sprintf("v%d", index)
			fontFile := captionFontFileFor(caption.FontFamily)
			fontOption := "font=Sans"
			if fontFile != "" {
				fontOption = "fontfile='" + escapeFilterValue(fontFile) + "'"
			}
			fontSize := captionFontSize(spec.Height)
			if caption.FontSize > 0 {
				fontSize = caption.FontSize * spec.Height / 1080
				if fontSize < 12 {
					fontSize = 12
				}
			}
			filters = append(filters, fmt.Sprintf(
				"[%s]drawtext=%s:textfile='%s':expansion=none:fontcolor=%s:fontsize=%d:borderw=%d:bordercolor=%s%s:shadowcolor=black@0.45:shadowx=1:shadowy=1:line_spacing=8:x=(w-text_w)/2:y=%s:enable='between(t,%.3f,%.3f)'[%s]",
				videoLabel,
				fontOption,
				escapeFilterValue(captionPaths[index]),
				captionColor(caption.Color),
				fontSize,
				captionStrokeWidth(caption.StrokeWidth),
				captionStrokeColor(caption.StrokeColor),
				captionBackgroundFilter(caption.BackgroundColor, caption.BackgroundOpacity),
				captionY(caption.Position, spec.Height),
				caption.Start,
				caption.End,
				outputLabel,
			))
			videoLabel = outputLabel
		}
	}

	audioLabel := "0:a"
	if len(spec.Audio) > 0 {
		filters = append(filters, "[0:a]anull[abase]")
		audioInputs := []string{"[abase]"}
		for index, audio := range spec.Audio {
			outputLabel := fmt.Sprintf("a%d", index)
			sourceDuration := audio.Duration * audio.Speed
			chain := fmt.Sprintf(
				"[%d:a]atrim=start=%.6f:duration=%.6f,asetpts=PTS-STARTPTS%s,volume=%.6f%s,apad=pad_dur=%.6f,atrim=duration=%.6f",
				index+1,
				audio.SourceIn,
				sourceDuration,
				atempoFilter(audio.Speed),
				audio.Volume,
				afadeFilter(audio.FadeIn, audio.FadeOut, audio.Duration),
				audio.Duration,
				audio.Duration,
			)
			if delay := int(math.Round(audio.Start * 1000)); delay > 0 {
				chain += fmt.Sprintf(",adelay=%d|%d", delay, delay)
			}
			chain += "[" + outputLabel + "]"
			filters = append(filters, chain)
			audioInputs = append(audioInputs, "["+outputLabel+"]")
		}
		filters = append(filters, fmt.Sprintf(
			"%samix=inputs=%d:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.95[aout]",
			strings.Join(audioInputs, ""),
			len(audioInputs),
		))
		audioLabel = "aout"
	}

	args = append(args, "-filter_complex", strings.Join(filters, ";"))
	if videoLabel == "0:v" {
		args = append(args, "-map", "0:v")
	} else {
		args = append(args, "-map", "["+videoLabel+"]")
	}
	if audioLabel == "0:a" {
		args = append(args, "-map", "0:a")
	} else {
		args = append(args, "-map", "["+audioLabel+"]")
	}

	if videoLabel == "0:v" {
		args = append(args, "-c:v", "copy")
	} else {
		args = append(args,
			"-c:v", "libx264",
			"-preset", "medium",
			"-crf", "20",
			"-pix_fmt", "yuv420p",
			"-r", strconv.Itoa(spec.FPS),
		)
	}
	if audioLabel == "0:a" {
		args = append(args, "-c:a", "copy")
	} else {
		args = append(args,
			"-c:a", "aac",
			"-b:a", "192k",
			"-ar", "48000",
			"-ac", "2",
		)
	}
	args = append(args,
		"-t", formatSeconds(spec.Duration),
		"-movflags", "+faststart",
		"-f", "mp4",
		"-y", outputPath,
	)
	return args, nil
}

func atempoFilter(speed float64) string {
	if math.Abs(speed-1) < 1e-9 {
		return ""
	}
	filters := make([]string, 0, 2)
	remaining := speed
	for remaining < 0.5-1e-9 {
		filters = append(filters, "atempo=0.5")
		remaining /= 0.5
	}
	for remaining > 2+1e-9 {
		filters = append(filters, "atempo=2")
		remaining /= 2
	}
	filters = append(filters, fmt.Sprintf("atempo=%.6f", remaining))
	return "," + strings.Join(filters, ",")
}

func afadeFilter(fadeIn, fadeOut, duration float64) string {
	filters := make([]string, 0, 2)
	if fadeIn > 0 {
		filters = append(filters, fmt.Sprintf("afade=t=in:st=0:d=%.6f", fadeIn))
	}
	if fadeOut > 0 {
		start := math.Max(0, duration-fadeOut)
		filters = append(filters, fmt.Sprintf("afade=t=out:st=%.6f:d=%.6f", start, fadeOut))
	}
	if len(filters) == 0 {
		return ""
	}
	return "," + strings.Join(filters, ",")
}

func captionFontFile() string {
	return captionFontFileFor("")
}

func captionFontFileFor(fontFamily string) string {
	for _, path := range captionFontCandidates(fontFamily) {
		if strings.TrimSpace(path) == "" {
			continue
		}
		if info, err := os.Stat(path); err == nil && !info.IsDir() {
			return path
		}
	}
	return ""
}

func captionFontCandidates(fontFamily string) []string {
	defaults := []string{
		filepath.Join(os.Getenv("WINDIR"), "Fonts", "msyh.ttc"),
		`C:\Windows\Fonts\msyh.ttc`,
		"/System/Library/Fonts/PingFang.ttc",
		"/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
		"/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc",
	}
	switch strings.ToLower(strings.TrimSpace(fontFamily)) {
	case "microsoft-yahei":
		return defaults
	case "simsun":
		return append([]string{
			filepath.Join(os.Getenv("WINDIR"), "Fonts", "simsun.ttc"),
			`C:\Windows\Fonts\simsun.ttc`,
		}, defaults...)
	case "simhei":
		return append([]string{
			filepath.Join(os.Getenv("WINDIR"), "Fonts", "simhei.ttf"),
			`C:\Windows\Fonts\simhei.ttf`,
		}, defaults...)
	default:
		return defaults
	}
}

func captionFontSize(height int) int {
	size := height / 28
	if size < 24 {
		return 24
	}
	return size
}

func captionBottomMargin(height int) int {
	margin := height / 14
	if margin < 32 {
		return 32
	}
	return margin
}

func captionY(position string, height int) string {
	switch position {
	case "top":
		return fmt.Sprintf("%d", height/14)
	case "center":
		return "(h-text_h)/2"
	default:
		return fmt.Sprintf("h-text_h-%d", captionBottomMargin(height))
	}
}

func captionColor(value string) string {
	if color, ok := captionHexColor(value); ok {
		return color
	}
	return "white"
}

func captionStrokeColor(value string) string {
	if color, ok := captionHexColor(value); ok {
		return color
	}
	return "black"
}

func captionStrokeWidth(value int) int {
	if value < 2 || value > 10 {
		return 2
	}
	return value
}

func captionBackgroundFilter(color string, opacity int) string {
	hex, ok := captionHexColor(color)
	if !ok || opacity <= 0 {
		return ""
	}
	if opacity > 100 {
		opacity = 100
	}
	return fmt.Sprintf(
		":box=1:boxcolor=0x%s@%.2f:boxborderw=6",
		strings.ToUpper(hex[1:]),
		float64(opacity)/100,
	)
}

func captionHexColor(value string) (string, bool) {
	if len(value) != 7 || value[0] != '#' {
		return "", false
	}
	for _, char := range value[1:] {
		if !((char >= '0' && char <= '9') || (char >= 'a' && char <= 'f') || (char >= 'A' && char <= 'F')) {
			return "", false
		}
	}
	return strings.ToLower(value), true
}

func escapeFilterValue(value string) string {
	replacer := strings.NewReplacer(
		"\\", "/",
		":", "\\:",
		"'", "\\'",
		"[", "\\[",
		"]", "\\]",
		",", "\\,",
		";", "\\;",
	)
	return replacer.Replace(value)
}

func copyEpisodeExportFile(source string, destination string) error {
	input, err := os.Open(source)
	if err != nil {
		return fmt.Errorf("opening rendered episode: %w", err)
	}
	defer func() { _ = input.Close() }()
	if err := os.MkdirAll(filepath.Dir(destination), 0o755); err != nil {
		return fmt.Errorf("creating episode export directory: %w", err)
	}
	output, err := os.Create(destination)
	if err != nil {
		return fmt.Errorf("creating episode export: %w", err)
	}
	if _, err := io.Copy(output, input); err != nil {
		_ = output.Close()
		_ = os.Remove(destination)
		return fmt.Errorf("copying rendered episode: %w", err)
	}
	if err := output.Close(); err != nil {
		return fmt.Errorf("finalizing episode export: %w", err)
	}
	return nil
}

func formatSeconds(value float64) string {
	return strconv.FormatFloat(value, 'f', 6, 64)
}
