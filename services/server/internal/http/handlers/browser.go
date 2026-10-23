package handlers

import (
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"
	httpresponse "github.com/mediago-dev/mediago-drama/services/server/internal/http/response"
	browserdata "github.com/mediago-dev/mediago-drama/services/server/internal/service/browserdata"
)

// Browser handles local browser data routes (bookmarks, downloads, and search
// engine preferences). Real page rendering and download events come from the
// desktop shell; these routes persist the web-side data.
type Browser struct {
	service *browserdata.Service
}

// NewBrowser returns a browser data handler.
func NewBrowser(service *browserdata.Service) Browser {
	return Browser{service: service}
}

// BrowserBookmarkCreateRequest is the bookmark creation payload.
type BrowserBookmarkCreateRequest struct {
	Title      string `json:"title"`
	URL        string `json:"url"`
	FaviconURL string `json:"faviconUrl"`
}

// BrowserSearchEngineRequest is a custom search engine payload.
type BrowserSearchEngineRequest struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	URLTemplate string `json:"urlTemplate"`
}

// BrowserSettingsRequest is the browser settings PUT payload.
type BrowserSettingsRequest struct {
	SchemaVersion   int                          `json:"schemaVersion"`
	DefaultEngineID string                       `json:"defaultEngineId"`
	CustomEngines   []BrowserSearchEngineRequest `json:"customEngines"`
}

// BrowserDownloadCreateRequest is the desktop download-event payload.
type BrowserDownloadCreateRequest struct {
	ID         string `json:"id"`
	FileName   string `json:"fileName"`
	SourceURL  string `json:"sourceUrl"`
	MIMEType   string `json:"mimeType"`
	SourcePath string `json:"sourcePath"`
	Status     string `json:"status"`
	SizeBytes  int64  `json:"sizeBytes"`
}

// HandleListBrowserBookmarks godoc
// @Summary 获取浏览器收藏夹
// @Description 返回所有项目共享的浏览器收藏夹，按用户排序返回。
// @Tags Browser
// @Produce json
// @Success 200 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/browser-bookmarks [get]
func (handler Browser) HandleListBrowserBookmarks(context *gin.Context) {
	bookmarks, err := handler.service.ListBookmarks(context.Request.Context())
	if err != nil {
		writeBrowserError(context, err)
		return
	}
	httpresponse.OK(context, gin.H{"bookmarks": bookmarks})
}

// HandleCreateBrowserBookmark godoc
// @Summary 添加浏览器收藏
// @Description 添加一个网页到所有项目共享的收藏夹。
// @Tags Browser
// @Accept json
// @Produce json
// @Param payload body BrowserBookmarkCreateRequest true "Bookmark"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/browser-bookmarks [post]
func (handler Browser) HandleCreateBrowserBookmark(context *gin.Context) {
	var request BrowserBookmarkCreateRequest
	if err := context.ShouldBindJSON(&request); err != nil {
		httpresponse.Fail(context, http.StatusBadRequest, "invalid request body", err)
		return
	}
	bookmark, err := handler.service.CreateBookmark(context.Request.Context(), browserdata.BookmarkInput{
		Title:      request.Title,
		URL:        request.URL,
		FaviconURL: request.FaviconURL,
	})
	if err != nil {
		writeBrowserError(context, err)
		return
	}
	httpresponse.OK(context, bookmark)
}

// HandleUpdateBrowserBookmark godoc
// @Summary 重命名浏览器收藏
// @Description 只修改收藏标题，不改变 URL。
// @Tags Browser
// @Accept json
// @Produce json
// @Param id path string true "Bookmark ID"
// @Param payload body BrowserBookmarkUpdateRequest true "Title"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 404 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/browser-bookmarks/{id} [patch]
func (handler Browser) HandleUpdateBrowserBookmark(context *gin.Context) {
	var request BrowserBookmarkUpdateRequest
	if err := context.ShouldBindJSON(&request); err != nil {
		httpresponse.Fail(context, http.StatusBadRequest, "invalid request body", err)
		return
	}
	bookmark, err := handler.service.UpdateBookmark(context.Request.Context(), context.Param("id"), request.Title)
	if err != nil {
		writeBrowserError(context, err)
		return
	}
	httpresponse.OK(context, bookmark)
}

// HandleDeleteBrowserBookmark godoc
// @Summary 删除浏览器收藏
// @Description 从共享收藏夹删除一个收藏。
// @Tags Browser
// @Produce json
// @Param id path string true "Bookmark ID"
// @Success 204
// @Failure 404 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/browser-bookmarks/{id} [delete]
func (handler Browser) HandleDeleteBrowserBookmark(context *gin.Context) {
	if err := handler.service.DeleteBookmark(context.Request.Context(), context.Param("id")); err != nil {
		writeBrowserError(context, err)
		return
	}
	context.Status(http.StatusNoContent)
}

// HandleReorderBrowserBookmarks godoc
// @Summary 排序浏览器收藏
// @Description 按完整 ID 列表重排共享收藏夹。
// @Tags Browser
// @Accept json
// @Produce json
// @Param payload body BrowserBookmarkOrderRequest true "Ordered bookmark IDs"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/browser-bookmarks/order [put]
func (handler Browser) HandleReorderBrowserBookmarks(context *gin.Context) {
	var request BrowserBookmarkOrderRequest
	if err := context.ShouldBindJSON(&request); err != nil {
		httpresponse.Fail(context, http.StatusBadRequest, "invalid request body", err)
		return
	}
	bookmarks, err := handler.service.ReorderBookmarks(context.Request.Context(), request.IDs)
	if err != nil {
		writeBrowserError(context, err)
		return
	}
	httpresponse.OK(context, gin.H{"bookmarks": bookmarks})
}

// HandleListBrowserDownloads godoc
// @Summary 获取浏览器下载记录
// @Description 返回桌面浏览器上报的下载记录，最新的在前。
// @Tags Browser
// @Produce json
// @Success 200 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/browser-downloads [get]
func (handler Browser) HandleListBrowserDownloads(context *gin.Context) {
	downloads, err := handler.service.ListDownloads(context.Request.Context())
	if err != nil {
		writeBrowserError(context, err)
		return
	}
	httpresponse.OK(context, gin.H{"downloads": downloads})
}

// HandleCreateBrowserDownload godoc
// @Summary 记录浏览器下载
// @Description 供桌面壳上报浏览器下载事件；网页端不直接创建下载。
// @Tags Browser
// @Accept json
// @Produce json
// @Param payload body BrowserDownloadCreateRequest true "Download"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/browser-downloads [post]
func (handler Browser) HandleCreateBrowserDownload(context *gin.Context) {
	var request BrowserDownloadCreateRequest
	if err := context.ShouldBindJSON(&request); err != nil {
		httpresponse.Fail(context, http.StatusBadRequest, "invalid request body", err)
		return
	}
	download, err := handler.service.CreateDownload(context.Request.Context(), browserdata.DownloadInput{
		ID:         request.ID,
		FileName:   request.FileName,
		SourceURL:  request.SourceURL,
		MIMEType:   request.MIMEType,
		SourcePath: request.SourcePath,
		Status:     request.Status,
		SizeBytes:  request.SizeBytes,
	})
	if err != nil {
		writeBrowserError(context, err)
		return
	}
	httpresponse.OK(context, download)
}

// HandleUpdateBrowserDownloadTarget godoc
// @Summary 选择浏览器下载保存位置
// @Description 保存下载文件要进入的项目和素材库文件夹；空 projectId 表示全局素材库。
// @Tags Browser
// @Accept json
// @Produce json
// @Param id path string true "Download ID"
// @Param payload body BrowserDownloadTargetRequest true "Target"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 404 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/browser-downloads/{id} [put]
func (handler Browser) HandleUpdateBrowserDownloadTarget(context *gin.Context) {
	var request BrowserDownloadTargetRequest
	if err := context.ShouldBindJSON(&request); err != nil {
		httpresponse.Fail(context, http.StatusBadRequest, "invalid request body", err)
		return
	}
	download, err := handler.service.UpdateDownloadTarget(
		context.Request.Context(),
		context.Param("id"),
		request.ProjectID,
		request.Target,
	)
	if err != nil {
		writeBrowserError(context, err)
		return
	}
	httpresponse.OK(context, download)
}

// HandleImportBrowserDownload godoc
// @Summary 导入浏览器下载到素材库
// @Description 将已下载的本地文件复制到所选项目/全局素材库，并返回导入后的下载记录。
// @Tags Browser
// @Produce json
// @Param id path string true "Download ID"
// @Success 200 {object} SwaggerEnvelope
// @Failure 404 {object} SwaggerEnvelope
// @Failure 409 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Failure 501 {object} SwaggerEnvelope
// @Router /api/v1/browser-downloads/{id}/import [post]
func (handler Browser) HandleImportBrowserDownload(context *gin.Context) {
	download, err := handler.service.ImportDownload(context.Request.Context(), context.Param("id"))
	if err != nil {
		writeBrowserError(context, err)
		return
	}
	httpresponse.OK(context, download)
}

// HandleDeleteBrowserDownload godoc
// @Summary 删除浏览器下载记录
// @Description 只删除下载记录，不删除已经导入素材库的资产。
// @Tags Browser
// @Produce json
// @Param id path string true "Download ID"
// @Success 204
// @Failure 404 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/browser-downloads/{id} [delete]
func (handler Browser) HandleDeleteBrowserDownload(context *gin.Context) {
	if err := handler.service.DeleteDownload(context.Request.Context(), context.Param("id")); err != nil {
		writeBrowserError(context, err)
		return
	}
	context.Status(http.StatusNoContent)
}

// HandleGetBrowserSettings godoc
// @Summary 获取浏览器设置
// @Description 返回默认搜索引擎和自定义搜索引擎列表。
// @Tags Browser
// @Produce json
// @Success 200 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/settings/browser [get]
func (handler Browser) HandleGetBrowserSettings(context *gin.Context) {
	settings, err := handler.service.GetSettings(context.Request.Context())
	if err != nil {
		writeBrowserError(context, err)
		return
	}
	httpresponse.OK(context, settings)
}

// HandlePutBrowserSettings godoc
// @Summary 保存浏览器设置
// @Description 保存默认搜索引擎和自定义搜索引擎（最多 20 个，模板必须包含 %s）。
// @Tags Browser
// @Accept json
// @Produce json
// @Param payload body BrowserSettingsRequest true "Browser settings"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/settings/browser [put]
func (handler Browser) HandlePutBrowserSettings(context *gin.Context) {
	var request BrowserSettingsRequest
	if err := context.ShouldBindJSON(&request); err != nil {
		httpresponse.Fail(context, http.StatusBadRequest, "invalid request body", err)
		return
	}
	engines := make([]browserdata.SearchEngine, 0, len(request.CustomEngines))
	for _, engine := range request.CustomEngines {
		engines = append(engines, browserdata.SearchEngine{
			ID:          engine.ID,
			Name:        engine.Name,
			URLTemplate: engine.URLTemplate,
		})
	}
	settings, err := handler.service.SaveSettings(context.Request.Context(), browserdata.Settings{
		SchemaVersion:   request.SchemaVersion,
		DefaultEngineID: request.DefaultEngineID,
		CustomEngines:   engines,
	})
	if err != nil {
		writeBrowserError(context, err)
		return
	}
	httpresponse.OK(context, settings)
}

// BrowserBookmarkUpdateRequest is the title-only PATCH payload.
type BrowserBookmarkUpdateRequest struct {
	Title string `json:"title"`
}

// BrowserBookmarkOrderRequest is the full reorder payload.
type BrowserBookmarkOrderRequest struct {
	IDs []string `json:"ids"`
}

// BrowserDownloadTargetRequest selects the destination for a download import.
type BrowserDownloadTargetRequest struct {
	ProjectID string `json:"projectId"`
	Target    string `json:"target"`
}

func writeBrowserError(context *gin.Context, err error) {
	switch {
	case errors.Is(err, browserdata.ErrInvalidSettings),
		errors.Is(err, browserdata.ErrInvalidBookmark),
		errors.Is(err, browserdata.ErrInvalidOrder),
		errors.Is(err, browserdata.ErrInvalidDownload):
		httpresponse.Fail(context, http.StatusBadRequest, err.Error(), err)
	case errors.Is(err, browserdata.ErrBookmarkNotFound),
		errors.Is(err, browserdata.ErrDownloadNotFound):
		httpresponse.Fail(context, http.StatusNotFound, err.Error(), err)
	case errors.Is(err, browserdata.ErrDownloadNotReady):
		httpresponse.Fail(context, http.StatusConflict, err.Error(), err)
	case errors.Is(err, browserdata.ErrImportUnavailable):
		httpresponse.Fail(context, http.StatusNotImplemented, err.Error(), err)
	default:
		httpresponse.Fail(context, http.StatusInternalServerError, "internal error", err)
	}
}
