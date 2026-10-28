package generation

import (
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
)

func TestHTTPErrorFromResponse(t *testing.T) {
	err := HTTPErrorFromResponse(ProviderDMX, &http.Response{
		StatusCode: http.StatusTooManyRequests,
		Body:       io.NopCloser(strings.NewReader("rate limited")),
	})

	var httpErr *HTTPError
	if !errors.As(err, &httpErr) {
		t.Fatalf("HTTPErrorFromResponse() error = %T, want *HTTPError", err)
	}
	if httpErr.Provider != ProviderDMX ||
		httpErr.StatusCode != http.StatusTooManyRequests ||
		httpErr.Body != "rate limited" {
		t.Fatalf("HTTPErrorFromResponse() = %#v", httpErr)
	}
	if got := err.Error(); got != "dmx request failed with status 429: rate limited" {
		t.Fatalf("Error() = %q", got)
	}
}

// 用户实际遇到的那次失败：通道把内容审核拒绝报成 400 + invalid_parameters，
// 中文说明却在 body 里。按 code 先判会误导成「参数填错了」，所以内容审核必须
// 优先识别，并且不可重试（重试同样会被拒）。
func TestHTTPErrorFromBodyClassifiesContentPolicyRejection(t *testing.T) {
	body := `{"error":{"message":"非常抱歉，该提示可能违反了我们的内容政策。如果你认为此判断有误，请重试或修改提示语。","type":"invalid_request_error","code":"lingdong_invalid_parameters"}}`

	httpErr := HTTPErrorFromBody("自定义供应商", http.StatusBadRequest, body)

	if httpErr.Reason != FailurePolicyViolation {
		t.Fatalf("Reason = %q, want %q", httpErr.Reason, FailurePolicyViolation)
	}
	if httpErr.Code != "policy_violation" {
		t.Fatalf("Code = %q", httpErr.Code)
	}
	if httpErr.Retryable {
		t.Fatal("content policy rejections must not be marked retryable")
	}

	failure, ok := FailureFromError(httpErr)
	if !ok {
		t.Fatal("FailureFromError() did not recognize the HTTPError")
	}
	if failure.Reason != FailurePolicyViolation {
		t.Fatalf("failure.Reason = %q", failure.Reason)
	}
	// 原始 body 必须留在 Raw 里供诊断，但不能变成给用户看的 Message。
	if !strings.Contains(failure.Raw, "内容政策") {
		t.Fatalf("Raw should keep the provider body, got %q", failure.Raw)
	}
	if strings.Contains(failure.Message, "{") {
		t.Fatalf("Message must not be raw provider JSON, got %q", failure.Message)
	}
}

func TestHTTPErrorFromBodyClassifiesParametersAndServerErrors(t *testing.T) {
	cases := []struct {
		name      string
		status    int
		body      string
		reason    FailureReason
		retryable bool
	}{
		{"invalid parameter", http.StatusBadRequest, `{"code":"invalid_parameter"}`, FailureInvalidParameter, false},
		{"unsupported parameter", http.StatusBadRequest, `{"error":{"code":"unsupported_parameter","message":"unsupported parameter: image_urls"}}`, FailureInvalidParameter, false},
		{"unknown field", http.StatusUnprocessableEntity, `{"detail":"unknown field aspect_ratio"}`, FailureInvalidParameter, false},
		{"rate limited", http.StatusTooManyRequests, "slow down", FailureRateLimited, true},
		{"auth", http.StatusUnauthorized, "bad key", FailureAuthentication, false},
		{"server error", http.StatusInternalServerError, "boom", FailureProviderError, true},
		{"plain bad request", http.StatusBadRequest, "nope", FailureProviderError, false},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			httpErr := HTTPErrorFromBody("p", testCase.status, testCase.body)
			if httpErr.Reason != testCase.reason {
				t.Fatalf("Reason = %q, want %q", httpErr.Reason, testCase.reason)
			}
			if httpErr.Retryable != testCase.retryable {
				t.Fatalf("Retryable = %v, want %v", httpErr.Retryable, testCase.retryable)
			}
		})
	}
}
