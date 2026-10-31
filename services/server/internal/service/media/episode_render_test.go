package media

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestBuildEpisodeClipArgs(t *testing.T) {
	args, err := buildEpisodeClipArgs(EpisodeRenderClip{
		Path:        "/tmp/clip.mp4",
		SourceIn:    1.25,
		Duration:    2.5,
		Speed:       1.5,
		Volume:      0.8,
		FadeIn:      0.2,
		FadeOut:     0.4,
		X:           0.2,
		Y:           -0.1,
		Scale:       1.2,
		Rotation:    15,
		Opacity:     0.7,
		Brightness:  1.2,
		Contrast:    0.8,
		Saturation:  1.4,
		Temperature: 1.2,
	}, true, 1920, 1080, 30, "/tmp/out.mp4")
	if err != nil {
		t.Fatalf("buildEpisodeClipArgs() error = %v", err)
	}
	joined := strings.Join(args, " ")
	for _, want := range []string{
		"-ss 1.250000",
		"-i /tmp/clip.mp4",
		"trim=duration=3.750000",
		"setpts=(PTS-STARTPTS)/1.500000",
		"rotate=0.26179939",
		"eq=brightness=0.200000:contrast=0.800000:saturation=1.400000",
		"colorbalance=rs=0.100000:bs=-0.100000",
		"colorchannelmixer=aa=0.700000",
		"overlay=x=(main_w-overlay_w)/2+192.000000:y=(main_h-overlay_h)/2-54.000000",
		"atempo=1.500000",
		"volume=0.800000",
		"afade=t=in:st=0:d=0.200000",
		"afade=t=out:st=2.100000:d=0.400000",
		"apad=pad_dur=2.500000",
		"-t 2.500000",
		"-c:v libx264",
		"-c:a aac",
		"/tmp/out.mp4",
	} {
		if !strings.Contains(joined, want) {
			t.Fatalf("args = %q, missing %q", joined, want)
		}
	}
}

func TestBuildEpisodeClipArgsAddsSilentAudio(t *testing.T) {
	args, err := buildEpisodeClipArgs(EpisodeRenderClip{
		Path:     "/tmp/silent.mp4",
		Duration: 2,
		Speed:    1,
		Volume:   1,
		Scale:    1,
		Opacity:  1,
	}, false, 1280, 720, 30, "/tmp/out.mp4")
	if err != nil {
		t.Fatalf("buildEpisodeClipArgs() error = %v", err)
	}
	joined := strings.Join(args, " ")
	for _, want := range []string{
		"-f lavfi",
		"anullsrc=channel_layout=stereo:sample_rate=48000",
		"[1:a]anull[a]",
	} {
		if !strings.Contains(joined, want) {
			t.Fatalf("args = %q, missing %q", joined, want)
		}
	}
}

func TestBuildEpisodeFinalArgsAddsCaptionsAndAudio(t *testing.T) {
	spec := EpisodeRenderSpec{
		Width:    1920,
		Height:   1080,
		FPS:      30,
		Duration: 5,
		Audio: []EpisodeRenderAudio{{
			Path:     "/tmp/music.mp3",
			SourceIn: 0.5,
			Duration: 4,
			Speed:    1,
			Volume:   0.6,
			FadeIn:   0.5,
			FadeOut:  1,
			Start:    1,
		}},
		Captions: []EpisodeRenderCaption{{
			Text:              "你好",
			Start:             0.5,
			End:               2.5,
			FontSize:          54,
			Color:             "#FFCC00",
			Position:          "top",
			FontFamily:        "simsun",
			StrokeWidth:       4,
			StrokeColor:       "#112233",
			BackgroundColor:   "#000000",
			BackgroundOpacity: 50,
		}},
	}
	args, err := buildEpisodeFinalArgs(spec, []string{"/tmp/caption-0.txt"}, "/tmp/joined.mp4", "/tmp/out.mp4")
	if err != nil {
		t.Fatalf("buildEpisodeFinalArgs() error = %v", err)
	}
	joined := strings.Join(args, " ")
	for _, want := range []string{
		"drawtext=",
		"textfile='/tmp/caption-0.txt'",
		"fontcolor=#ffcc00",
		"fontsize=54",
		"borderw=4",
		"bordercolor=#112233",
		"box=1",
		"boxcolor=0x000000@0.50",
		"y=77",
		"enable='between(t,0.500,2.500)'",
		"amix=inputs=2",
		"adelay=1000|1000",
		"afade=t=in:st=0:d=0.500000",
		"afade=t=out:st=3.000000:d=1.000000",
		"-map [v0]",
		"-map [aout]",
		"-c:v libx264",
		"-c:a aac",
		"/tmp/out.mp4",
	} {
		if !strings.Contains(joined, want) {
			t.Fatalf("args = %q, missing %q", joined, want)
		}
	}
}

func TestEpisodeTimelineRendererRendersSyntheticTimeline(t *testing.T) {
	ffmpeg, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("ffmpeg is unavailable")
	}
	ffprobe, err := exec.LookPath("ffprobe")
	if err != nil {
		t.Skip("ffprobe is unavailable")
	}
	dir := t.TempDir()
	source := filepath.Join(dir, "source.mp4")
	command := exec.Command(
		ffmpeg, "-hide_banner", "-loglevel", "error", "-y",
		"-f", "lavfi", "-i", "testsrc=size=320x180:rate=30:duration=2",
		"-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=2",
		"-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
		"-c:a", "aac", "-shortest", source,
	)
	if output, err := command.CombinedOutput(); err != nil {
		t.Fatalf("creating synthetic source: %v: %s", err, output)
	}

	renderer := NewEpisodeTimelineRenderer(ffmpeg, "")
	renderer.ffprobePath = ffprobe
	output := filepath.Join(dir, "episode.mp4")
	spec := EpisodeRenderSpec{
		Width:    320,
		Height:   180,
		FPS:      30,
		Duration: 2.2,
		Clips: []EpisodeRenderClip{
			{Path: source, Duration: 1.1, Speed: 1, Volume: 1, FadeIn: 0.2, FadeOut: 0.2, Scale: 1, Opacity: 1},
			{Path: source, Duration: 1.1, Speed: 1, Volume: 1, FadeIn: 0.2, FadeOut: 0.2, Scale: 1, Opacity: 1},
		},
		Captions: []EpisodeRenderCaption{{Text: "测试字幕", Start: 0.2, End: 1.8, FontSize: 54, Color: "#FFCC00", StrokeWidth: 4, StrokeColor: "#112233", BackgroundColor: "#000000", BackgroundOpacity: 50}},
	}
	if err := renderer.RenderEpisode(context.Background(), output, spec); err != nil {
		t.Fatalf("RenderEpisode() error = %v", err)
	}
	probe := exec.Command(ffprobe, "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", output)
	body, err := probe.Output()
	if err != nil {
		t.Fatalf("probing rendered episode: %v", err)
	}
	if duration := strings.TrimSpace(string(body)); duration == "" || duration == "N/A" {
		t.Fatalf("rendered episode duration = %q", duration)
	}
	info, err := os.Stat(output)
	if err != nil || info.Size() == 0 {
		t.Fatalf("rendered episode is missing: %v", err)
	}
}

func TestCaptionColor(t *testing.T) {
	for _, test := range []struct {
		name  string
		input string
		want  string
	}{
		{name: "lowercases hex", input: "#FFCC00", want: "#ffcc00"},
		{name: "defaults empty", input: "", want: "white"},
		{name: "rejects named", input: "red", want: "white"},
		{name: "rejects short hex", input: "#fff", want: "white"},
		{name: "rejects bad digit", input: "#12zz00", want: "white"},
	} {
		t.Run(test.name, func(t *testing.T) {
			if got := captionColor(test.input); got != test.want {
				t.Fatalf("captionColor(%q) = %q, want %q", test.input, got, test.want)
			}
		})
	}
}

func TestCaptionY(t *testing.T) {
	for _, test := range []struct {
		name     string
		position string
		want     string
	}{
		{name: "top", position: "top", want: "77"},
		{name: "center", position: "center", want: "(h-text_h)/2"},
		{name: "bottom", position: "bottom", want: "h-text_h-77"},
		{name: "unknown defaults bottom", position: "unknown", want: "h-text_h-77"},
	} {
		t.Run(test.name, func(t *testing.T) {
			if got := captionY(test.position, 1080); got != test.want {
				t.Fatalf("captionY(%q) = %q, want %q", test.position, got, test.want)
			}
		})
	}
}

func TestCaptionFontCandidates(t *testing.T) {
	if got := captionFontCandidates("simsun"); len(got) == 0 || !strings.Contains(got[0], "simsun") {
		t.Fatalf("simsun candidates = %#v", got)
	}
	if got := captionFontCandidates("simhei"); len(got) == 0 || !strings.Contains(got[0], "simhei") {
		t.Fatalf("simhei candidates = %#v", got)
	}
	if got := captionFontCandidates("microsoft-yahei"); len(got) == 0 || !strings.Contains(got[0], "msyh") {
		t.Fatalf("microsoft yahei candidates = %#v", got)
	}
	if got := captionFontCandidates("unknown"); len(got) == 0 || !strings.Contains(got[0], "msyh") {
		t.Fatalf("default candidates = %#v", got)
	}
}

func TestCaptionStroke(t *testing.T) {
	for _, test := range []struct {
		name      string
		width     int
		color     string
		wantWidth int
		wantColor string
	}{
		{name: "defaults", width: 0, color: "", wantWidth: 2, wantColor: "black"},
		{name: "custom", width: 4, color: "#112233", wantWidth: 4, wantColor: "#112233"},
		{name: "clamps high", width: 20, color: "#AABBCC", wantWidth: 2, wantColor: "#aabbcc"},
		{name: "rejects bad color", width: 3, color: "red", wantWidth: 3, wantColor: "black"},
	} {
		t.Run(test.name, func(t *testing.T) {
			if got := captionStrokeWidth(test.width); got != test.wantWidth {
				t.Fatalf("captionStrokeWidth(%d) = %d, want %d", test.width, got, test.wantWidth)
			}
			if got := captionStrokeColor(test.color); got != test.wantColor {
				t.Fatalf("captionStrokeColor(%q) = %q, want %q", test.color, got, test.wantColor)
			}
		})
	}
}

func TestCaptionBackground(t *testing.T) {
	for _, test := range []struct {
		name    string
		color   string
		opacity int
		want    string
	}{
		{name: "transparent by default", color: "", opacity: 0, want: ""},
		{name: "half black", color: "#000000", opacity: 50, want: ":box=1:boxcolor=0x000000@0.50:boxborderw=6"},
		{name: "clamps opacity", color: "#AABBCC", opacity: 150, want: ":box=1:boxcolor=0xAABBCC@1.00:boxborderw=6"},
		{name: "zero opacity", color: "#000000", opacity: 0, want: ""},
		{name: "rejects bad color", color: "black", opacity: 50, want: ""},
	} {
		t.Run(test.name, func(t *testing.T) {
			if got := captionBackgroundFilter(test.color, test.opacity); got != test.want {
				t.Fatalf("captionBackgroundFilter(%q, %d) = %q, want %q", test.color, test.opacity, got, test.want)
			}
		})
	}
}
