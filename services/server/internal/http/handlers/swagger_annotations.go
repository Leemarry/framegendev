//go:build !workspace_dist

package handlers

import "github.com/mediago-dev/mediago-drama/services/server/internal/http/dto"

// SwaggerEnvelope documents the common JSON response envelope.
type SwaggerEnvelope struct {
	Code    int         `json:"code" example:"0"`
	Message string      `json:"message" example:"成功"`
	Data    interface{} `json:"data"`
	Success bool        `json:"success" example:"true"`
}

// DirectorStagePlanEnvelope documents the typed director-stage plan response.
type DirectorStagePlanEnvelope struct {
	Code    int                           `json:"code" example:"0"`
	Message string                        `json:"message" example:"成功"`
	Data    dto.DirectorStagePlanResponse `json:"data"`
	Success bool                          `json:"success" example:"true"`
}

// SwaggerObject documents a flexible JSON request body.
type SwaggerObject map[string]interface{}
