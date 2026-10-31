package handlers

import (
	"context"
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"
	httpresponse "github.com/mediago-dev/mediago-drama/services/server/internal/http/response"
	service "github.com/mediago-dev/mediago-drama/services/server/internal/service/prompttemplates"
)

// PromptTemplateService supplies prompt template persistence.
type PromptTemplateService interface {
	Load(ctx context.Context) (map[string]service.PromptTemplate, error)
	Save(ctx context.Context, id string, template service.PromptTemplate) (service.PromptTemplate, error)
	Reset(ctx context.Context, id string) (service.PromptTemplate, error)
	Versions(ctx context.Context, id string) ([]service.PromptTemplateVersion, error)
	SaveVersion(
		ctx context.Context,
		id string,
		content string,
		label string,
	) (service.PromptTemplate, service.PromptTemplateVersion, error)
	ApplyVersion(ctx context.Context, id string, versionID string) (service.PromptTemplate, error)
	DeleteVersion(ctx context.Context, id string, versionID string) (service.PromptTemplate, error)
}

// PromptTemplates handles prompt template HTTP routes.
type PromptTemplates struct {
	store PromptTemplateService
}

// NewPromptTemplates returns a prompt template route handler.
func NewPromptTemplates(store PromptTemplateService) PromptTemplates {
	return PromptTemplates{store: store}
}

type promptTemplateListResponse struct {
	Templates    []service.PromptTemplate `json:"templates"`
	VersionLimit int                      `json:"versionLimit"`
}

type promptTemplateVersionsResponse struct {
	Versions []service.PromptTemplateVersion `json:"versions"`
}

type promptTemplateVersionResponse struct {
	Template service.PromptTemplate        `json:"template"`
	Version  service.PromptTemplateVersion `json:"version"`
}

type promptTemplateVersionPayload struct {
	Content string `json:"content"`
	Label   string `json:"label"`
}

// HandleListPromptTemplates godoc
// @Summary 获取系统提示词模板
// @Description 返回可编辑的系统提示词模板列表。
// @Tags Prompt Templates
// @Produce json
// @Success 200 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/prompt-templates [get]
func (handler PromptTemplates) HandleListPromptTemplates(context *gin.Context) {
	templateMap, err := handler.store.Load(context.Request.Context())
	if err != nil {
		httpresponse.Fail(context, http.StatusInternalServerError, "internal error", err)
		return
	}

	httpresponse.OK(context, promptTemplateListResponse{
		Templates:    service.OrderedTemplates(templateMap),
		VersionLimit: service.VersionLimit,
	})
}

// HandlePutPromptTemplate godoc
// @Summary 保存系统提示词模板
// @Description 直接保存一个可编辑系统提示词模板的正文；不产生版本记录。
// @Tags Prompt Templates
// @Accept json
// @Produce json
// @Param id path string true "Template ID"
// @Param payload body SwaggerObject true "Prompt template payload"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/prompt-templates/{id} [put]
func (handler PromptTemplates) HandlePutPromptTemplate(context *gin.Context) {
	payload, err := decodeJSON[service.PromptTemplate](context)
	if err != nil {
		httpresponse.ErrorFromStatus(context, http.StatusBadRequest, err)
		return
	}

	templateID := context.Param("id")
	template, err := handler.store.Save(context.Request.Context(), templateID, payload)
	if err != nil {
		writePromptTemplateError(context, err)
		return
	}

	httpresponse.OK(context, template)
}

// HandleResetPromptTemplate godoc
// @Summary 恢复系统提示词模板
// @Description 将一个可编辑系统提示词模板恢复为官方默认内容；已保存的版本保留。
// @Tags Prompt Templates
// @Produce json
// @Param id path string true "Template ID"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/prompt-templates/{id}/reset [post]
func (handler PromptTemplates) HandleResetPromptTemplate(context *gin.Context) {
	template, err := handler.store.Reset(context.Request.Context(), context.Param("id"))
	if err != nil {
		writePromptTemplateError(context, err)
		return
	}

	httpresponse.OK(context, template)
}

// HandleListPromptTemplateVersions godoc
// @Summary 获取系统提示词版本
// @Description 返回一个系统提示词保存过的版本，按时间倒序。
// @Tags Prompt Templates
// @Produce json
// @Param id path string true "Template ID"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/prompt-templates/{id}/versions [get]
func (handler PromptTemplates) HandleListPromptTemplateVersions(context *gin.Context) {
	versions, err := handler.store.Versions(context.Request.Context(), context.Param("id"))
	if err != nil {
		writePromptTemplateError(context, err)
		return
	}

	httpresponse.OK(context, promptTemplateVersionsResponse{Versions: versions})
}

// HandlePostPromptTemplateVersion godoc
// @Summary 保存系统提示词版本
// @Description 保存一份新的系统提示词版本并立即应用。
// @Tags Prompt Templates
// @Accept json
// @Produce json
// @Param id path string true "Template ID"
// @Param payload body SwaggerObject true "Version payload"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/prompt-templates/{id}/versions [post]
func (handler PromptTemplates) HandlePostPromptTemplateVersion(context *gin.Context) {
	payload, err := decodeJSON[promptTemplateVersionPayload](context)
	if err != nil {
		httpresponse.ErrorFromStatus(context, http.StatusBadRequest, err)
		return
	}

	template, version, err := handler.store.SaveVersion(
		context.Request.Context(),
		context.Param("id"),
		payload.Content,
		payload.Label,
	)
	if err != nil {
		writePromptTemplateError(context, err)
		return
	}

	httpresponse.OK(context, promptTemplateVersionResponse{Template: template, Version: version})
}

// HandleApplyPromptTemplateVersion godoc
// @Summary 应用系统提示词版本
// @Description 将一个已保存版本设为当前生效内容。
// @Tags Prompt Templates
// @Produce json
// @Param id path string true "Template ID"
// @Param versionId path string true "Version ID"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 404 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/prompt-templates/{id}/versions/{versionId}/apply [post]
func (handler PromptTemplates) HandleApplyPromptTemplateVersion(context *gin.Context) {
	template, err := handler.store.ApplyVersion(
		context.Request.Context(),
		context.Param("id"),
		context.Param("versionId"),
	)
	if err != nil {
		writePromptTemplateError(context, err)
		return
	}

	httpresponse.OK(context, template)
}

// HandleDeletePromptTemplateVersion godoc
// @Summary 删除系统提示词版本
// @Description 删除一个已保存版本；当前生效内容保持不变。
// @Tags Prompt Templates
// @Produce json
// @Param id path string true "Template ID"
// @Param versionId path string true "Version ID"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/prompt-templates/{id}/versions/{versionId} [delete]
func (handler PromptTemplates) HandleDeletePromptTemplateVersion(context *gin.Context) {
	template, err := handler.store.DeleteVersion(
		context.Request.Context(),
		context.Param("id"),
		context.Param("versionId"),
	)
	if err != nil {
		writePromptTemplateError(context, err)
		return
	}

	httpresponse.OK(context, template)
}

func writePromptTemplateError(context *gin.Context, err error) {
	if errors.Is(err, service.ErrInvalidTemplate) {
		httpresponse.ErrorFromStatus(context, http.StatusBadRequest, err)
		return
	}
	if errors.Is(err, service.ErrVersionNotFound) {
		httpresponse.ErrorFromStatus(context, http.StatusNotFound, err)
		return
	}
	httpresponse.Fail(context, http.StatusInternalServerError, "internal error", err)
}
