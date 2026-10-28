package generation

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
)

// ErrMissingPrompt is returned when a generation request has no prompt.
var ErrMissingPrompt = errors.New("generation prompt is required")

// ErrUnsupportedKind is returned when a provider does not support the requested generation kind.
var ErrUnsupportedKind = errors.New("generation kind is unsupported")

// ErrMissingAPIKey is returned when a remote provider has no configured API key.
var ErrMissingAPIKey = errors.New("generation provider API key is required")

// ErrTextStreamingUnsupported is returned when a text provider can generate
// text but cannot emit incremental text events.
var ErrTextStreamingUnsupported = errors.New("text streaming is unsupported")

// FailureReason identifies the normalized reason a provider request failed.
type FailureReason string

const (
	// FailureProviderError is used when a provider failed without a more specific reason.
	FailureProviderError FailureReason = "provider_error"
	// FailureInvalidParameter is used when provider validation rejects request parameters.
	FailureInvalidParameter FailureReason = "invalid_parameter"
	// FailurePolicyViolation is used when provider safety policy rejects a request or result.
	FailurePolicyViolation FailureReason = "policy_violation"
	// FailureRateLimited is used when provider quota or rate limits reject a request.
	FailureRateLimited FailureReason = "rate_limited"
	// FailureAuthentication is used when provider credentials are missing or invalid.
	FailureAuthentication FailureReason = "authentication"
	// FailureTimeout is used when provider communication exceeds the configured deadline.
	FailureTimeout FailureReason = "timeout"
)

// FailureInfo carries provider error semantics without losing the raw detail.
type FailureInfo struct {
	Provider  string
	Code      string
	Reason    FailureReason
	Message   string
	Raw       string
	Retryable bool
}

// HTTPError carries provider HTTP failure details while keeping a concise error string.
type HTTPError struct {
	Provider   string
	StatusCode int
	Body       string
	Code       string
	Reason     FailureReason
	Message    string
	Retryable  bool
}

// Error returns a stable provider HTTP error message.
func (err *HTTPError) Error() string {
	if err == nil {
		return ""
	}
	provider := err.Provider
	if provider == "" {
		provider = "generation provider"
	}
	if err.Body == "" {
		return fmt.Sprintf("%s request failed with status %d", provider, err.StatusCode)
	}

	return fmt.Sprintf("%s request failed with status %d: %s", provider, err.StatusCode, err.Body)
}

// HTTPErrorFromResponse creates an HTTPError from a non-2xx provider response.
func HTTPErrorFromResponse(provider string, response *http.Response) error {
	if response == nil {
		return &HTTPError{
			Provider: provider,
			Code:     "provider_http_error",
			Reason:   FailureProviderError,
			Message:  "Provider request failed.",
		}
	}

	body, _ := io.ReadAll(io.LimitReader(response.Body, 4096))
	return HTTPErrorFromBody(provider, response.StatusCode, string(body))
}

// HTTPErrorFromBody creates an HTTPError when the caller already read (and
// possibly redacted) the response body. Keeping classification here means every
// provider channel normalizes failures the same way.
func HTTPErrorFromBody(provider string, statusCode int, body string) *HTTPError {
	trimmedBody := strings.TrimSpace(body)
	code, reason, message, retryable := classifyHTTPFailure(statusCode, trimmedBody)
	return &HTTPError{
		Provider:   provider,
		StatusCode: statusCode,
		Body:       trimmedBody,
		Code:       code,
		Reason:     reason,
		Message:    message,
		Retryable:  retryable,
	}
}

// Markers that mean the provider refused the content itself rather than the
// request shape. Checked before parameter markers because several channels
// report moderation rejections with an `invalid_parameters` code — trusting the
// code first would tell the user "你的参数填错了" when the real problem is the
// prompt.
var policyViolationMarkers = []string{
	"policyviolation",
	"policy_violation",
	"content policy",
	"content_policy",
	"contentpolicy",
	"usage polic",
	"违反",
	"内容政策",
	"内容审核",
	"违规内容",
}

var invalidParameterMarkers = []string{
	"invalidparameter",
	"invalid_parameter",
	"invalid_request",
	"badrequest",
	// 不少中转把“字段名不对/不认识这个参数”报成 400，而不是 invalid_parameter。
	// 不认这些词，v2 的“先默认形状、被明确拒绝后再用配置重试”就不会触发。
	"unsupported_parameter",
	"unsupported parameter",
	"unsupported field",
	"unknown_parameter",
	"unknown parameter",
	"unknown field",
	"unrecognized parameter",
	"unrecognized field",
	"unrecognized argument",
	"unrecognized key",
	"extra fields not permitted",
	"不支持参数",
}

func classifyHTTPFailure(statusCode int, body string) (string, FailureReason, string, bool) {
	normalized := strings.ToLower(body)
	for _, marker := range policyViolationMarkers {
		if strings.Contains(normalized, marker) {
			return "policy_violation", FailurePolicyViolation, "Provider policy rejected the request.", false
		}
	}
	for _, marker := range invalidParameterMarkers {
		if strings.Contains(normalized, marker) {
			return "invalid_parameter", FailureInvalidParameter, "Provider rejected request parameters.", false
		}
	}
	if statusCode == http.StatusTooManyRequests {
		return "rate_limited", FailureRateLimited, "Provider rate limit exceeded.", true
	}
	if statusCode == http.StatusUnauthorized || statusCode == http.StatusForbidden {
		return "authentication", FailureAuthentication, "Provider authentication failed.", false
	}
	if statusCode >= 500 {
		return "provider_http_error", FailureProviderError, "Provider service failed.", true
	}
	return "provider_http_error", FailureProviderError, "Provider request failed.", false
}

// FailureFromError extracts normalized provider failure details from an error.
func FailureFromError(err error) (FailureInfo, bool) {
	if err == nil {
		return FailureInfo{}, false
	}

	var httpErr *HTTPError
	if errors.As(err, &httpErr) {
		return FailureInfo{
			Provider:  httpErr.Provider,
			Code:      firstNonEmpty(httpErr.Code, "provider_http_error"),
			Reason:    failureReasonOrDefault(httpErr.Reason),
			Message:   firstNonEmpty(httpErr.Message, "Provider request failed."),
			Raw:       firstNonEmpty(httpErr.Body, httpErr.Error()),
			Retryable: httpErr.Retryable,
		}, true
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return FailureInfo{
			Code:      "timeout",
			Reason:    FailureTimeout,
			Message:   "Provider request timed out.",
			Raw:       err.Error(),
			Retryable: true,
		}, true
	}
	if errors.Is(err, ErrMissingAPIKey) {
		return FailureInfo{
			Code:      "authentication",
			Reason:    FailureAuthentication,
			Message:   "Provider API key is not configured.",
			Raw:       err.Error(),
			Retryable: false,
		}, true
	}

	return FailureInfo{}, false
}

func failureReasonOrDefault(reason FailureReason) FailureReason {
	if reason == "" {
		return FailureProviderError
	}
	return reason
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		if strings.TrimSpace(value) != "" {
			return strings.TrimSpace(value)
		}
	}
	return ""
}
