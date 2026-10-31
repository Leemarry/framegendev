package handlers

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	serviceepisodeexport "github.com/mediago-dev/mediago-drama/services/server/internal/service/episodeexport"
)

type fakeEpisodeExporter struct {
	result serviceepisodeexport.Result
	err    error
}

func (exporter fakeEpisodeExporter) RenderEpisode(_ context.Context, _ string, _ serviceepisodeexport.Request) (serviceepisodeexport.Result, error) {
	return exporter.result, exporter.err
}

func newEpisodeExportTestContext(t *testing.T, body string) (*gin.Context, *httptest.ResponseRecorder) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	context, _ := gin.CreateTestContext(recorder)
	context.Request = httptest.NewRequest(http.MethodPost, "/api/v1/projects/project-1/workspace/episodes/doc-1/export.mp4", strings.NewReader(body))
	context.Request.Header.Set("Content-Type", "application/json")
	context.Params = gin.Params{
		{Key: "projectId", Value: "project-1"},
		{Key: "documentId", Value: "doc-1"},
	}
	return context, recorder
}

func TestEpisodeExportHandlerServesMP4(t *testing.T) {
	dir := t.TempDir()
	output := filepath.Join(dir, "episode.mp4")
	if err := os.WriteFile(output, []byte("fake mp4"), 0o600); err != nil {
		t.Fatalf("writing fake export: %v", err)
	}
	handler := NewEpisodeExport(fakeEpisodeExporter{result: serviceepisodeexport.Result{
		Path:         output,
		CleanupDir:   dir,
		Title:        "第一集",
		Duration:     21.184,
		Width:        1920,
		Height:       1080,
		ClipCount:    2,
		SkippedCount: 1,
	}})
	context, recorder := newEpisodeExportTestContext(t, `{"episode":{"aspectRatio":"16:9","tracks":[]}}`)
	handler.HandleEpisodeExportVideo(context)

	if recorder.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %s", recorder.Code, recorder.Body.String())
	}
	if body := recorder.Body.String(); body != "fake mp4" {
		t.Fatalf("body = %q", body)
	}
	if got := recorder.Header().Get("Content-Type"); got != "video/mp4" {
		t.Fatalf("content type = %q", got)
	}
	if got := recorder.Header().Get("Content-Disposition"); !strings.Contains(got, "filename*=UTF-8''") {
		t.Fatalf("content disposition = %q", got)
	}
	if got := recorder.Header().Get("X-Export-Skipped-Clips"); got != "1" {
		t.Fatalf("skipped header = %q", got)
	}
	if got := recorder.Header().Get("X-Export-Duration"); got != "21.184" {
		t.Fatalf("duration header = %q", got)
	}
}

func TestEpisodeExportHandlerRejectsMissingEpisode(t *testing.T) {
	handler := NewEpisodeExport(fakeEpisodeExporter{})
	context, recorder := newEpisodeExportTestContext(t, `{"resolution":"1080p"}`)
	handler.HandleEpisodeExportVideo(context)
	if recorder.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, body = %s", recorder.Code, recorder.Body.String())
	}
}

func TestEpisodeExportHandlerMapsTimelineErrors(t *testing.T) {
	handler := NewEpisodeExport(fakeEpisodeExporter{err: serviceepisodeexport.ErrInvalidTimeline})
	context, recorder := newEpisodeExportTestContext(t, `{"episode":{"aspectRatio":"16:9","tracks":[]}}`)
	handler.HandleEpisodeExportVideo(context)
	if recorder.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, body = %s", recorder.Code, recorder.Body.String())
	}
}

func TestEpisodeExportHandlerMapsMissingMedia(t *testing.T) {
	handler := NewEpisodeExport(fakeEpisodeExporter{err: serviceepisodeexport.ErrMediaUnavailable})
	context, recorder := newEpisodeExportTestContext(t, `{"episode":{"aspectRatio":"16:9","tracks":[]}}`)
	handler.HandleEpisodeExportVideo(context)
	if recorder.Code != http.StatusNotFound {
		t.Fatalf("status = %d, body = %s", recorder.Code, recorder.Body.String())
	}
}

func TestEpisodeExportHandlerMapsInternalErrors(t *testing.T) {
	handler := NewEpisodeExport(fakeEpisodeExporter{err: errors.New("boom")})
	context, recorder := newEpisodeExportTestContext(t, `{"episode":{"aspectRatio":"16:9","tracks":[]}}`)
	handler.HandleEpisodeExportVideo(context)
	if recorder.Code != http.StatusInternalServerError {
		t.Fatalf("status = %d, body = %s", recorder.Code, recorder.Body.String())
	}
}

func TestExportDownloadFilename(t *testing.T) {
	tests := []struct {
		title string
		want  string
	}{
		{title: "第一集", want: "第一集-成片.mp4"},
		{title: "a/b:c", want: "abc-成片.mp4"},
		{title: "  ", want: "成片-成片.mp4"},
	}
	for _, test := range tests {
		if got := exportDownloadFilename(test.title); got != test.want {
			t.Fatalf("exportDownloadFilename(%q) = %q, want %q", test.title, got, test.want)
		}
	}
}
