package handlers

import (
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	httpresponse "github.com/mediago-dev/mediago-drama/services/server/internal/http/response"
	service "github.com/mediago-dev/mediago-drama/services/server/internal/service/media"
	serviceshared "github.com/mediago-dev/mediago-drama/services/server/internal/service/shared"
)

// MediaAssets handles media asset HTTP routes.
type MediaAssets struct {
	service *service.MediaAssets
}

// NewMediaAssets returns a media assets route handler.
func NewMediaAssets(service *service.MediaAssets) MediaAssets {
	return MediaAssets{service: service}
}

// HandleMediaAssets godoc
// @Summary 获取媒体资产列表
// @Description 返回全局媒体资产，可按类型或关键词筛选。
// @Tags Media Assets
// @Produce json
// @Param kind query string false "Media kind"
// @Param q query string false "Search text"
// @Param includeUsage query boolean false "Include recorded usage in the current scope"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/media-assets [get]
func (handler MediaAssets) HandleMediaAssets(context *gin.Context) {
	if context.Query("status") == "trashed" {
		assets, err := handler.service.ListTrashed(optionalProjectID(context))
		if err != nil {
			httpresponse.Fail(context, http.StatusInternalServerError, "internal error", err)
			return
		}

		assets = service.FilterMediaAssets(assets, context.Query("kind"), context.Query("q"))
		httpresponse.OK(context, service.MediaAssetsResponse{Assets: assets})
		return
	}

	includeUsage := false
	if value, supplied := context.GetQuery("includeUsage"); supplied {
		var err error
		includeUsage, err = strconv.ParseBool(value)
		if err != nil {
			httpresponse.Error(context, http.StatusBadRequest, "invalid includeUsage")
			return
		}
	}
	if includeUsage {
		assets, err := handler.service.ListWithUsage(context.Request.Context(), optionalProjectID(context))
		if err != nil {
			httpresponse.Fail(context, http.StatusInternalServerError, "internal error", err)
			return
		}
		httpresponse.OK(context, service.MediaAssetsResponse{Assets: service.FilterMediaAssets(assets, context.Query("kind"), context.Query("q"))})
		return
	}
	assets, err := handler.service.List(optionalProjectID(context))
	if err != nil {
		httpresponse.Fail(context, http.StatusInternalServerError, "internal error", err)
		return
	}

	assets = service.FilterMediaAssets(assets, context.Query("kind"), context.Query("q"))
	httpresponse.OK(context, service.MediaAssetsResponse{Assets: assets})
}

// HandleProjectMediaAssets godoc
// @Summary 获取项目媒体资产列表
// @Description 返回项目范围内可用的媒体资产。
// @Tags Media Assets
// @Produce json
// @Param projectId path string true "Project ID"
// @Param kind query string false "Media kind"
// @Param q query string false "Search text"
// @Param includeUsage query boolean false "Include recorded usage in the current project"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/projects/{projectId}/media-assets [get]
func (handler MediaAssets) HandleProjectMediaAssets(context *gin.Context) {
	handler.HandleMediaAssets(context)
}

// HandleUploadMediaAsset godoc
// @Summary 上传媒体资产
// @Description 上传图片、视频或其他媒体资产到全局媒体库。
// @Tags Media Assets
// @Accept multipart/form-data
// @Produce json
// @Param file formData file true "Media file"
// @Param kind formData string false "Media kind"
// @Param name formData string false "Display name"
// @Param folderId formData string false "Logical folder owned by the upload scope"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/media-assets [post]
func (handler MediaAssets) HandleUploadMediaAsset(context *gin.Context) {
	context.Request.Body = http.MaxBytesReader(context.Writer, context.Request.Body, service.MaxMediaAssetUploadSize)
	file, err := context.FormFile("file")
	if err != nil {
		httpresponse.Error(context, http.StatusBadRequest, "file is required")
		return
	}

	asset, err := handler.service.SaveMultipartFile(context.Request.Context(), file, optionalProjectID(context), context.PostForm("folderId"))
	if err != nil {
		if errors.Is(err, service.ErrLibraryFolderNotFound) {
			httpresponse.ErrorFromStatus(context, http.StatusNotFound, err)
		} else {
			httpresponse.ErrorFromStatus(context, http.StatusBadRequest, err)
		}
		return
	}

	httpresponse.OK(context, asset)
}

// HandleUploadProjectMediaAsset godoc
// @Summary 上传项目媒体资产
// @Description 上传媒体资产并关联到指定项目。
// @Tags Media Assets
// @Accept multipart/form-data
// @Produce json
// @Param projectId path string true "Project ID"
// @Param file formData file true "Media file"
// @Param kind formData string false "Media kind"
// @Param name formData string false "Display name"
// @Param folderId formData string false "Logical folder owned by the project"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/projects/{projectId}/media-assets [post]
func (handler MediaAssets) HandleUploadProjectMediaAsset(context *gin.Context) {
	handler.HandleUploadMediaAsset(context)
}

// HandleScanMediaAssets godoc
// @Summary 扫描素材目录
// @Description 扫描全局素材目录，登记磁盘新增的媒体文件并刷新已存在文件的元数据。
// @Tags Media Assets
// @Accept json
// @Produce json
// @Param payload body SwaggerObject false "folderId 指定新发现文件所属的逻辑文件夹；省略则归入根目录"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 404 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/media-assets/scan [post]
func (handler MediaAssets) HandleScanMediaAssets(context *gin.Context) {
	payload, err := decodeOptionalJSON[service.MediaAssetScanRequest](context)
	if err != nil {
		httpresponse.ErrorFromStatus(context, http.StatusBadRequest, err)
		return
	}

	result, err := handler.service.Scan(context.Request.Context(), optionalProjectID(context), payload.FolderID)
	if err != nil {
		if errors.Is(err, service.ErrLibraryFolderNotFound) {
			httpresponse.ErrorFromStatus(context, http.StatusNotFound, err)
			return
		}
		httpresponse.Fail(context, http.StatusInternalServerError, "internal error", err)
		return
	}

	httpresponse.OK(context, result)
}

// HandleScanProjectMediaAssets godoc
// @Summary 扫描项目素材目录
// @Description 扫描指定项目的素材目录，登记磁盘新增的媒体文件并刷新已存在文件的元数据。
// @Tags Media Assets
// @Accept json
// @Produce json
// @Param projectId path string true "Project ID"
// @Param payload body SwaggerObject false "folderId 指定新发现文件所属的逻辑文件夹；省略则归入根目录"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 404 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/projects/{projectId}/media-assets/scan [post]
func (handler MediaAssets) HandleScanProjectMediaAssets(context *gin.Context) {
	handler.HandleScanMediaAssets(context)
}

// HandleMediaAssetContent godoc
// @Summary 下载媒体资产内容
// @Description 返回媒体资产原始文件内容。
// @Tags Media Assets
// @Produce application/octet-stream
// @Param assetId path string true "Asset ID"
// @Success 200 {file} file
// @Failure 404 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/media-assets/{assetId}/content [get]
func (handler MediaAssets) HandleMediaAssetContent(context *gin.Context) {
	id := strings.TrimSpace(context.Param("assetId"))
	if id == "" {
		httpresponse.Error(context, http.StatusBadRequest, "asset id is required")
		return
	}

	asset, ok, err := handler.service.Get(id)
	if err != nil {
		httpresponse.Fail(context, http.StatusInternalServerError, "internal error", err)
		return
	}
	if !ok {
		httpresponse.Error(context, http.StatusNotFound, "media asset not found")
		return
	}
	filePath, err := handler.service.ServeFilePath(asset)
	if err != nil {
		httpresponse.Error(context, http.StatusNotFound, "media asset not found")
		return
	}

	context.Header("Content-Type", asset.MIMEType)
	context.Header("Content-Disposition", contentDispositionWithFilename("inline", asset.Filename))
	http.ServeFile(context.Writer, context.Request, filePath)
}

// HandleProjectMediaAssetContent godoc
// @Summary 下载项目媒体资产内容
// @Description 返回项目媒体资产原始文件内容。
// @Tags Media Assets
// @Produce application/octet-stream
// @Param projectId path string true "Project ID"
// @Param assetId path string true "Asset ID"
// @Success 200 {file} file
// @Failure 400 {object} SwaggerEnvelope
// @Failure 404 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/projects/{projectId}/media-assets/{assetId}/content [get]
func (handler MediaAssets) HandleProjectMediaAssetContent(context *gin.Context) {
	handler.HandleMediaAssetContent(context)
}

// HandleMediaAssetPoster godoc
// @Summary 获取媒体资产封面
// @Description 返回视频或生成媒体资产的封面图片。
// @Tags Media Assets
// @Produce image/png
// @Param assetId path string true "Asset ID"
// @Success 200 {file} file
// @Failure 404 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/media-assets/{assetId}/poster [get]
func (handler MediaAssets) HandleMediaAssetPoster(context *gin.Context) {
	id := strings.TrimSpace(context.Param("assetId"))
	if id == "" {
		httpresponse.Error(context, http.StatusBadRequest, "asset id is required")
		return
	}

	asset, ok, err := handler.service.Get(id)
	if err != nil {
		httpresponse.Fail(context, http.StatusInternalServerError, "internal error", err)
		return
	}
	if !ok {
		httpresponse.Error(context, http.StatusNotFound, "media asset not found")
		return
	}
	filePath, err := handler.service.ServePosterFilePath(asset)
	if err != nil {
		httpresponse.Error(context, http.StatusNotFound, "media asset poster not found")
		return
	}

	context.Header("Content-Type", "image/jpeg")
	context.Header("Content-Disposition", contentDispositionWithFilename("inline", asset.ID+"-poster.jpg"))
	releasePosterLease := serviceshared.AcquireMediaPosterUse(filePath)
	defer releasePosterLease()
	http.ServeFile(context.Writer, context.Request, filePath)
}

// HandleProjectMediaAssetPoster godoc
// @Summary 获取项目媒体资产封面
// @Description 返回项目媒体资产的视频封面或预览图。
// @Tags Media Assets
// @Produce image/png
// @Param projectId path string true "Project ID"
// @Param assetId path string true "Asset ID"
// @Success 200 {file} file
// @Failure 400 {object} SwaggerEnvelope
// @Failure 404 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/projects/{projectId}/media-assets/{assetId}/poster [get]
func (handler MediaAssets) HandleProjectMediaAssetPoster(context *gin.Context) {
	handler.HandleMediaAssetPoster(context)
}

// HandleMediaAssetReferences godoc
// @Summary 获取媒体资产引用详情
// @Description 返回选入该媒体资产的项目列表（项目名、资源类型与资源标题）。
// @Tags Media Assets
// @Produce json
// @Param assetId path string true "Asset ID"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 404 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/media-assets/{assetId}/references [get]
func (handler MediaAssets) HandleMediaAssetReferences(context *gin.Context) {
	id := strings.TrimSpace(context.Param("assetId"))
	if id == "" {
		httpresponse.Error(context, http.StatusBadRequest, "asset id is required")
		return
	}

	references, ok, err := handler.service.ListAssetReferences(id)
	if err != nil {
		httpresponse.Fail(context, http.StatusInternalServerError, "internal error", err)
		return
	}
	if !ok {
		httpresponse.Error(context, http.StatusNotFound, "media asset not found")
		return
	}

	httpresponse.OK(context, references)
}

// HandleProjectMediaAssetReferences godoc
// @Summary 获取项目媒体资产引用详情
// @Description 返回选入该媒体资产的项目列表，路由按项目范围委托。
// @Tags Media Assets
// @Produce json
// @Param projectId path string true "Project ID"
// @Param assetId path string true "Asset ID"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 404 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/projects/{projectId}/media-assets/{assetId}/references [get]
func (handler MediaAssets) HandleProjectMediaAssetReferences(context *gin.Context) {
	handler.HandleMediaAssetReferences(context)
}

// HandleUpdateMediaAsset godoc
// @Summary 更新媒体资产
// @Description 更新媒体资产文件名或元数据。
// @Tags Media Assets
// @Accept json
// @Produce json
// @Param assetId path string true "Asset ID"
// @Param payload body SwaggerObject true "filename/tags/note/rating/favorite/folderId; omitted/null unchanged; empty folderId returns to root"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 404 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/media-assets/{assetId} [put]
func (handler MediaAssets) HandleUpdateMediaAsset(context *gin.Context) {
	id := strings.TrimSpace(context.Param("assetId"))
	if id == "" {
		httpresponse.Error(context, http.StatusBadRequest, "asset id is required")
		return
	}

	payload, err := decodeJSON[service.MediaAssetUpdateRequest](context)
	if err != nil {
		httpresponse.ErrorFromStatus(context, http.StatusBadRequest, err)
		return
	}

	asset, ok, err := handler.service.Update(id, optionalProjectID(context), payload)
	if err != nil {
		status := http.StatusInternalServerError
		if errors.Is(err, service.ErrInvalidMediaAssetUpdate) {
			status = http.StatusBadRequest
		}
		if errors.Is(err, service.ErrLibraryFolderNotFound) {
			status = http.StatusNotFound
		}
		httpresponse.ErrorFromStatus(context, status, err)
		return
	}
	if !ok {
		httpresponse.Error(context, http.StatusNotFound, "media asset not found")
		return
	}

	httpresponse.OK(context, asset)
}

// HandleUpdateProjectMediaAsset godoc
// @Summary 更新项目媒体资产
// @Description 更新项目范围内媒体资产文件名或元数据。
// @Tags Media Assets
// @Accept json
// @Produce json
// @Param projectId path string true "Project ID"
// @Param assetId path string true "Asset ID"
// @Param payload body SwaggerObject true "filename/tags/note/rating/favorite/folderId; scope must own asset and target folder"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 404 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/projects/{projectId}/media-assets/{assetId} [put]
func (handler MediaAssets) HandleUpdateProjectMediaAsset(context *gin.Context) {
	handler.HandleUpdateMediaAsset(context)
}

// HandleDeleteMediaAsset godoc
// @Summary 删除媒体资产
// @Description 删除全局媒体资产记录。
// @Tags Media Assets
// @Produce json
// @Param assetId path string true "Asset ID"
// @Success 200 {object} SwaggerEnvelope
// @Failure 404 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/media-assets/{assetId} [delete]
func (handler MediaAssets) HandleDeleteMediaAsset(context *gin.Context) {
	id := strings.TrimSpace(context.Param("assetId"))
	if id == "" {
		httpresponse.Error(context, http.StatusBadRequest, "asset id is required")
		return
	}

	deleted, err := handler.service.DeleteInScope(id, optionalProjectID(context))
	if err != nil {
		if errors.Is(err, service.ErrMediaAssetInUse) {
			httpresponse.ErrorFromStatus(context, http.StatusConflict, err)
			return
		}
		httpresponse.Fail(context, http.StatusInternalServerError, "internal error", err)
		return
	}
	if !deleted {
		httpresponse.Error(context, http.StatusNotFound, "media asset not found")
		return
	}

	handler.HandleMediaAssets(context)
}

// HandleDeleteProjectMediaAsset godoc
// @Summary 删除项目媒体资产
// @Description 删除项目范围内的媒体资产记录。
// @Tags Media Assets
// @Produce json
// @Param projectId path string true "Project ID"
// @Param assetId path string true "Asset ID"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 404 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/projects/{projectId}/media-assets/{assetId} [delete]
func (handler MediaAssets) HandleDeleteProjectMediaAsset(context *gin.Context) {
	handler.HandleDeleteMediaAsset(context)
}

// HandleAssetCatalogUse godoc
// @Summary 用于创作
// @Description 把选中的素材保存到目标项目素材库，可同时加入一个章节的候选列表；请求带 operationId，重试同一 operationId 会返回首次结果。
// @Tags Media Assets
// @Accept json
// @Produce json
// @Param payload body SwaggerObject true "operationId/projectId/assetIds，可选 sourceProjectId 与 target{documentId,sectionId}"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 404 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/asset-catalog/use [post]
func (handler MediaAssets) HandleAssetCatalogUse(context *gin.Context) {
	payload, err := decodeJSON[service.AssetCatalogUseRequest](context)
	if err != nil {
		httpresponse.ErrorFromStatus(context, http.StatusBadRequest, err)
		return
	}

	result, err := handler.service.UseForCreation(context.Request.Context(), payload)
	if err != nil {
		status := http.StatusInternalServerError
		if errors.Is(err, service.ErrAssetCatalogUseInvalid) {
			status = http.StatusBadRequest
		}
		if errors.Is(err, service.ErrCatalogSectionNotFound) {
			status = http.StatusNotFound
		}
		httpresponse.ErrorFromStatus(context, status, err)
		return
	}

	httpresponse.OK(context, result)
}

// HandleProjectAssetCatalogUse godoc
// @Summary 项目范围内用于创作
// @Description 与全局 POST /asset-catalog/use 等价，目标是请求体里的 projectId。
// @Tags Media Assets
// @Accept json
// @Produce json
// @Param projectId path string true "Project ID"
// @Param payload body SwaggerObject true "与全局接口同构"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 404 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/projects/{projectId}/asset-catalog/use [post]
func (handler MediaAssets) HandleProjectAssetCatalogUse(context *gin.Context) {
	handler.HandleAssetCatalogUse(context)
}

// HandleTrashMediaAsset godoc
// @Summary 移入回收站
// @Description 把媒体资产移入回收站，文件保留以便恢复。
// @Tags Media Assets
// @Produce json
// @Param assetId path string true "Asset ID"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 404 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/media-assets/{assetId}/trash [post]
func (handler MediaAssets) HandleTrashMediaAsset(context *gin.Context) {
	id := strings.TrimSpace(context.Param("assetId"))
	if id == "" {
		httpresponse.Error(context, http.StatusBadRequest, "asset id is required")
		return
	}

	asset, ok, err := handler.service.MoveToTrashInScope(id, optionalProjectID(context))
	if err != nil {
		httpresponse.Fail(context, http.StatusInternalServerError, "internal error", err)
		return
	}
	if !ok {
		httpresponse.Error(context, http.StatusNotFound, "media asset not found")
		return
	}

	httpresponse.OK(context, asset)
}

// HandleRestoreMediaAsset godoc
// @Summary 恢复媒体资产
// @Description 从回收站恢复媒体资产到素材库。
// @Tags Media Assets
// @Produce json
// @Param assetId path string true "Asset ID"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 404 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/media-assets/{assetId}/restore [post]
func (handler MediaAssets) HandleRestoreMediaAsset(context *gin.Context) {
	id := strings.TrimSpace(context.Param("assetId"))
	if id == "" {
		httpresponse.Error(context, http.StatusBadRequest, "asset id is required")
		return
	}

	asset, ok, err := handler.service.RestoreInScope(id, optionalProjectID(context))
	if err != nil {
		httpresponse.Fail(context, http.StatusInternalServerError, "internal error", err)
		return
	}
	if !ok {
		httpresponse.Error(context, http.StatusNotFound, "media asset not found")
		return
	}

	httpresponse.OK(context, asset)
}

// HandleTrashProjectMediaAsset godoc
// @Summary 项目素材移入回收站
// @Description 把项目范围内的媒体资产移入回收站。
// @Tags Media Assets
// @Produce json
// @Param projectId path string true "Project ID"
// @Param assetId path string true "Asset ID"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 404 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/projects/{projectId}/media-assets/{assetId}/trash [post]
func (handler MediaAssets) HandleTrashProjectMediaAsset(context *gin.Context) {
	handler.HandleTrashMediaAsset(context)
}

// HandleRestoreProjectMediaAsset godoc
// @Summary 恢复项目媒体资产
// @Description 从回收站恢复项目范围内的媒体资产。
// @Tags Media Assets
// @Produce json
// @Param projectId path string true "Project ID"
// @Param assetId path string true "Asset ID"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 404 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/projects/{projectId}/media-assets/{assetId}/restore [post]
func (handler MediaAssets) HandleRestoreProjectMediaAsset(context *gin.Context) {
	handler.HandleRestoreMediaAsset(context)
}
