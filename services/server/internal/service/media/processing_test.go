package media

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"math"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

func TestProcessingValidation(t *testing.T) {
	for _, test := range []struct {
		name    string
		request ProcessRequest
		audio   bool
		invalid bool
	}{
		{"slow", ProcessRequest{Action: "speed", Speed: 0.1}, true, false},
		{"fast", ProcessRequest{Action: "speed", Speed: 4}, true, false},
		{"invalid-speed", ProcessRequest{Action: "speed", Speed: math.NaN()}, true, true},
		{"no-audio", ProcessRequest{Action: "extractAudio"}, false, true},
		{"trim", ProcessRequest{Action: "trim", Start: 1, End: 2}, true, false},
		{"out-of-bounds", ProcessRequest{Action: "trim", End: 4}, true, true},
		{"unknown", ProcessRequest{Action: "shell"}, true, true},
	} {
		t.Run(test.name, func(t *testing.T) {
			args, _, _, err := processingArgs(test.request, 3, test.audio)
			if (err != nil) != test.invalid {
				t.Fatalf("args=%v err=%v", args, err)
			}
			if test.name == "slow" && !strings.Contains(strings.Join(args, " "), "atempo=0.5,atempo=0.5,atempo=0.5,atempo=0.8") {
				t.Fatal(args)
			}
		})
	}
}

func TestProcessingDurationLimit(t *testing.T) {
	for _, test := range []struct {
		name     string
		duration float64
		speed    float64
		exceeded bool
	}{
		{"slow-short", 60, 0.1, false},
		{"slow-long", 800, 0.1, true},
		{"fast-long", 3600, 4, false},
	} {
		t.Run(test.name, func(t *testing.T) {
			exceeded := test.speed > 0 && test.duration/test.speed > maxProcessedDuration
			if exceeded != test.exceeded {
				t.Fatalf("duration=%v speed=%v exceeded=%v", test.duration, test.speed, exceeded)
			}
		})
	}
}

func TestProcessingSkipsUnownedOrMissingAssets(t *testing.T) {
	store := NewMediaAssetsFromRepository(nil, t.TempDir(), t.TempDir(), nil, nil)
	for _, test := range []struct {
		name      string
		projectID string
	}{
		{"unknown-asset", "project-1"},
		{"missing-project", ""},
	} {
		t.Run(test.name, func(t *testing.T) {
			if _, err := store.Process(context.Background(), test.projectID, "missing", ProcessRequest{Action: "speed", Speed: 2}); err == nil {
				t.Fatal("Process() accepted an asset that is not in this project")
			}
		})
	}
}

func TestProcessingFFmpeg(t *testing.T) {
	ffmpeg, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("ffmpeg unavailable")
	}
	ffprobe, err := exec.LookPath("ffprobe")
	if err != nil {
		t.Skip("ffprobe unavailable")
	}
	dir := t.TempDir()
	source := filepath.Join(dir, "source.mp4")
	ctx := context.Background()
	if output, err := exec.CommandContext(ctx, ffmpeg, "-v", "error", "-f", "lavfi", "-i", "color=size=64x64:duration=2", "-f", "lavfi", "-i", "sine=frequency=440:duration=2", "-c:v", "libx264", "-c:a", "aac", "-shortest", source).CombinedOutput(); err != nil {
		t.Fatalf("fixture: %v %s", err, output)
	}
	for _, test := range []struct {
		request ProcessRequest
		seconds float64
		audio   bool
		video   bool
	}{
		// ACT: 变速用例覆盖快慢两个方向，并逐项校验 440Hz 正弦的音高保持不变。
		{ProcessRequest{Action: "speed", Speed: 2}, 1, true, false},
		{ProcessRequest{Action: "speed", Speed: 0.5}, 4, true, false},
		{ProcessRequest{Action: "speed", Speed: 0.1}, 20, true, false},
		{ProcessRequest{Action: "speed", Speed: 4}, 0.5, true, false},
		{ProcessRequest{Action: "trim", Start: 0.5, End: 1.5}, 1, true, true},
		{ProcessRequest{Action: "extractAudio"}, 2, true, false},
		{ProcessRequest{Action: "mute"}, 2, false, true},
	} {
		name := test.request.Action
		if name == "speed" {
			name = "speed-" + strconv.FormatFloat(test.request.Speed, 'g', -1, 64)
		}
		t.Run(name, func(t *testing.T) {
			args, ext, _, err := processingArgs(test.request, 2, true)
			if err != nil {
				t.Fatal(err)
			}
			output := filepath.Join(dir, name+ext)
			args = append(append([]string{"-v", "error", "-i", source}, args...), output)
			if data, err := exec.CommandContext(ctx, ffmpeg, args...).CombinedOutput(); err != nil {
				t.Fatalf("process: %v %s", err, data)
			}
			data, err := exec.CommandContext(ctx, ffprobe, "-v", "error", "-of", "json", "-show_streams", "-show_format", output).Output()
			if err != nil {
				t.Fatal(err)
			}
			var probe ffprobePayload
			if err := json.Unmarshal(data, &probe); err != nil {
				t.Fatal(err)
			}
			hasAudio, hasVideo := false, false
			for _, stream := range probe.Streams {
				hasAudio = hasAudio || stream.CodecType == "audio"
				hasVideo = hasVideo || stream.CodecType == "video"
			}
			if hasAudio != test.audio || hasVideo != test.video || math.Abs(metadataFromFFprobePayload(probe).DurationSeconds-test.seconds) > 0.15 {
				t.Fatalf("unexpected output: %s", data)
			}
			if test.request.Action == "speed" {
				pcm, err := exec.CommandContext(ctx, ffmpeg, "-v", "error", "-i", output, "-ss", "0.2", "-t", "0.5", "-ac", "1", "-ar", "16000", "-f", "s16le", "pipe:1").Output()
				if err != nil {
					t.Fatal(err)
				}
				crossings := 0
				for i := 2; i < len(pcm); i += 2 {
					if int16(binary.LittleEndian.Uint16(pcm[i-2:])) <= 0 && int16(binary.LittleEndian.Uint16(pcm[i:])) > 0 {
						crossings++
					}
				}
				frequency := float64(crossings) / (float64(len(pcm)/2) / 16000)
				if math.Abs(frequency-440) > 8 {
					t.Fatalf("pitch changed: %.1f Hz", frequency)
				}
			}
		})
	}
}
