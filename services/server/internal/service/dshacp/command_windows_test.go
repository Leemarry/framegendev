//go:build windows

package dshacp

import "testing"

func TestBatchCommandLineSurvivesSpacesInLauncherPath(t *testing.T) {
	got := batchCommandLine(
		`C:\Program Files\DeepSeek Harness\dsh.cmd`,
		[]string{"--profile", "headless", "--json", "-"},
	)
	want := `/c ""C:\Program Files\DeepSeek Harness\dsh.cmd" "--profile" "headless" "--json" "-""`
	if got != want {
		t.Fatalf("batchCommandLine =\n%s\nwant\n%s", got, want)
	}
}

func TestBatchCommandLineDoubleEscapesQuotes(t *testing.T) {
	got := batchCommandLine(`C:\dsh.cmd`, []string{`--note`, `a"b`})
	want := `/c ""C:\dsh.cmd" "--note" "a""b""`
	if got != want {
		t.Fatalf("batchCommandLine =\n%s\nwant\n%s", got, want)
	}
}
