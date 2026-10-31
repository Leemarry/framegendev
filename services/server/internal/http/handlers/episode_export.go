package handlers

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"

	"github.com/gin-gonic/gin"
	httpresponse "github.com/mediago-dev/mediago-drama/services/server/internal/http/response"
	serviceepisodeexport "github.com/mediago-dev/mediago-drama/services/server/internal/service/episodeexport"
)

// EpisodeVideoExporter renders a workbench timeline into a downloadable MP4.
type EpisodeVideoExporter interface {
	RenderEpisode(ctx context.Context, projectID string, request serviceepisodeexport.Request) (serviceepisodeexport.Result, error)
}

// EpisodeExport handles current-timeline video export routes.
type EpisodeExport struct {
	exporter EpisodeVideoExporter
}

// NewEpisodeExport returns an episode export handler.
func NewEpisodeExport(exporter EpisodeVideoExporter) EpisodeExport {
	return EpisodeExport{exporter: exporter}
}

// HandleEpisodeExportVideo godoc
// @Summary 导出剪辑成片
// @Description 将当前剪辑工作台时间线渲染为可下载的 MP4；请求体携带尚未保存的当前时间线。
// @Tags Episodes
// @Accept json
// @Produce video/mp4
// @Param projectId path string true "Project ID"
// @Param documentId path string true "Document ID"
// @Param request body object true "当前时间线与导出分辨率"
// @Success 200 {file} file
// @Failure 400 {object} SwaggerEnvelope
// @Failure 404 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/projects/{projectId}/workspace/episodes/{documentId}/export.mp4 [post]
func (handler EpisodeExport) HandleEpisodeExportVideo(c *gin.Context) {
	projectID, ok := requiredProjectID(c)
	if !ok {
		return
	}
	if _, ok := requiredPathParam(c, "documentId", "documentId"); !ok {
		return
	}
	if handler.exporter == nil {
		httpresponse.Error(c, http.StatusServiceUnavailable, "成片导出服务尚未配置")
		return
	}
	var request serviceepisodeexport.Request
	if err := c.ShouldBindJSON(&request); err != nil {
		httpresponse.Error(c, http.StatusBadRequest, "请求参数无效")
		return
	}
	if len(request.Episode) == 0 || string(request.Episode) == "null" {
		httpresponse.Error(c, http.StatusBadRequest, "缺少当前时间线")
		return
	}

	result, err := handler.exporter.RenderEpisode(c.Request.Context(), projectID, request)
	if err != nil {
		switch {
		case errors.Is(err, serviceepisodeexport.ErrInvalidTimeline),
			errors.Is(err, serviceepisodeexport.ErrNoVideoClips):
			httpresponse.Error(c, http.StatusBadRequest, err.Error())
		case errors.Is(err, serviceepisodeexport.ErrMediaUnavailable):
			httpresponse.Error(c, http.StatusNotFound, err.Error())
		case errors.Is(err, context.Canceled):
			return
		default:
			httpresponse.Fail(c, http.StatusInternalServerError, "成片导出失败", err)
		}
		return
	}
	if result.CleanupDir != "" {
		defer func() { _ = os.RemoveAll(result.CleanupDir) }()
	}
	file, err := os.Open(result.Path)
	if err != nil {
		httpresponse.Fail(c, http.StatusInternalServerError, "成片读取失败", err)
		return
	}
	defer func() { _ = file.Close() }()
	info, err := file.Stat()
	if err != nil {
		httpresponse.Fail(c, http.StatusInternalServerError, "成片读取失败", err)
		return
	}

	filename := exportDownloadFilename(result.Title)
	c.Header("Content-Type", "video/mp4")
	c.Header(
		"Content-Disposition",
		fmt.Sprintf("attachment; filename=\"episode.mp4\"; filename*=UTF-8''%s", url.PathEscape(filename)),
	)
	c.Header("Cache-Control", "no-store")
	c.Header("X-Content-Type-Options", "nosniff")
	c.Header("X-Export-Duration", fmt.Sprintf("%.3f", result.Duration))
	c.Header("X-Export-Skipped-Clips", fmt.Sprintf("%d", result.SkippedCount))
	c.Header("X-Export-Clip-Count", fmt.Sprintf("%d", result.ClipCount))
	c.Header("X-Export-Width", fmt.Sprintf("%d", result.Width))
	c.Header("X-Export-Height", fmt.Sprintf("%d", result.Height))
	http.ServeContent(c.Writer, c.Request, filename, info.ModTime(), file)
}

func exportDownloadFilename(title string) string {
	base := strings.TrimSpace(title)
	if base == "" {
		base = "成片"
	}
	replacer := strings.NewReplacer(
		"<", "",
		">", "",
		":", "",
		"\"", "",
		"/", "",
		"\\", "",
		"|", "",
		"?", "",
		"*", "",
	)
	base = strings.TrimSpace(replacer.Replace(base))
	if base == "" {
		base = "成片"
	}
	if !strings.HasSuffix(base, "-成片") {
		base += "-成片"
	}
	return filepath.Base(base + ".mp4")
}
