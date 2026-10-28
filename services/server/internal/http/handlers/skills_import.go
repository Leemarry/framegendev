package handlers

import (
	"errors"
	"io"
	"net/http"

	"github.com/gin-gonic/gin"
	httpresponse "github.com/mediago-dev/mediago-drama/services/server/internal/http/response"
	servicepack "github.com/mediago-dev/mediago-drama/services/server/internal/service/promptpack"
)

// maxSkillPackUploadBytes caps the uploaded archive size (decompressed limits are
// enforced separately by the skill service).
const maxSkillPackUploadBytes = 8 << 20

// HandleImportSkills godoc
// @Summary 导入技能包
// @Description 接收一个技能包 zip，按包命名空间原子校验和安装其中的 skills/<name>/SKILL.md。
// @Tags Skills
// @Accept multipart/form-data
// @Produce json
// @Param file formData file true "技能包 zip"
// @Success 200 {object} SwaggerEnvelope
// @Failure 400 {object} SwaggerEnvelope
// @Failure 413 {object} SwaggerEnvelope
// @Failure 500 {object} SwaggerEnvelope
// @Router /api/v1/skills/import [post]
func (handler Skills) HandleImportSkills(context *gin.Context) {
	fileHeader, err := context.FormFile("file")
	if err != nil {
		httpresponse.Error(context, http.StatusBadRequest, "缺少上传文件（字段名 file）")
		return
	}
	if fileHeader.Size > maxSkillPackUploadBytes {
		httpresponse.Error(context, http.StatusRequestEntityTooLarge, "技能包超过 8MB 上限")
		return
	}
	uploaded, err := fileHeader.Open()
	if err != nil {
		httpresponse.Fail(context, http.StatusInternalServerError, "internal error", err)
		return
	}
	defer func() { _ = uploaded.Close() }()

	data, err := io.ReadAll(io.LimitReader(uploaded, maxSkillPackUploadBytes+1))
	if err != nil {
		httpresponse.Fail(context, http.StatusInternalServerError, "internal error", err)
		return
	}
	if len(data) > maxSkillPackUploadBytes {
		httpresponse.Error(context, http.StatusRequestEntityTooLarge, "技能包超过 8MB 上限")
		return
	}

	result, err := handler.registry.ImportArchive(context.Request.Context(), data)
	if err != nil {
		status := http.StatusBadRequest
		if errors.Is(err, servicepack.ErrPackConflict) {
			status = http.StatusConflict
		}
		httpresponse.Error(context, status, err.Error())
		return
	}
	httpresponse.OK(context, result)
}
