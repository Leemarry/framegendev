package upscale

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// remoteStatus 是微服务返回的任务状态，与前端展示状态一一对应。
type remoteStatus string

const (
	remoteQueued   remoteStatus = "queued"
	remoteRunning  remoteStatus = "running"
	remoteDone     remoteStatus = "succeeded"
	remoteFailed   remoteStatus = "failed"
	remoteCanceled remoteStatus = "canceled"
)

// remoteError 是微服务给出的结构化失败原因。
type remoteError struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

// remoteJob 是微服务任务查询的响应体。
type remoteJob struct {
	ID       string       `json:"job_id"`
	Status   remoteStatus `json:"status"`
	Progress float64      `json:"progress"`
	Width    int          `json:"width"`
	Height   int          `json:"height"`
	FPS      float64      `json:"fps"`
	Frames   int          `json:"frames"`
	CostMS   int64        `json:"cost_ms"`
	Error    *remoteError `json:"error"`
}

// remoteHealth 是微服务健康检查的响应体。
type remoteHealth struct {
	Status    string `json:"status"`
	Model     string `json:"model"`
	Dtype     string `json:"dtype"`
	Device    string `json:"device"`
	VRAMTotal int    `json:"vram_total_mb"`
	Queue     int    `json:"queue_depth"`
	Version   string `json:"version"`
}

// client 是超分微服务的 HTTP 客户端；只认识接口契约，不关心模型实现。
type client struct {
	baseURL string
	http    *http.Client
}

func newClient(baseURL string, timeout time.Duration) *client {
	return &client{
		baseURL: strings.TrimRight(strings.TrimSpace(baseURL), "/"),
		http:    &http.Client{Timeout: timeout},
	}
}

func (c *client) endpoint(path string) string {
	return c.baseURL + path
}

// health 探测微服务是否就绪。
func (c *client) health(ctx context.Context) (remoteHealth, error) {
	var result remoteHealth
	if err := c.doJSON(ctx, http.MethodGet, "/v1/health", nil, &result); err != nil {
		return remoteHealth{}, err
	}
	return result, nil
}

// createJob 上传源素材并提交一次超分任务。
func (c *client) createJob(ctx context.Context, filename string, source io.Reader, params remoteParams) (remoteJob, error) {
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	part, err := writer.CreateFormFile("file", filename)
	if err != nil {
		return remoteJob{}, fmt.Errorf("building upscale upload: %w", err)
	}
	if _, err = io.Copy(part, source); err != nil {
		return remoteJob{}, fmt.Errorf("reading source media: %w", err)
	}
	for name, value := range params.fields() {
		if err = writer.WriteField(name, value); err != nil {
			return remoteJob{}, fmt.Errorf("writing upscale field %s: %w", name, err)
		}
	}
	if err = writer.Close(); err != nil {
		return remoteJob{}, fmt.Errorf("closing upscale upload: %w", err)
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, c.endpoint("/v1/jobs"), &body)
	if err != nil {
		return remoteJob{}, fmt.Errorf("building upscale request: %w", err)
	}
	request.Header.Set("Content-Type", writer.FormDataContentType())
	var job remoteJob
	if err = c.send(request, &job); err != nil {
		return remoteJob{}, err
	}
	return job, nil
}

// getJob 查询一次任务状态。
func (c *client) getJob(ctx context.Context, id string) (remoteJob, error) {
	var job remoteJob
	path := "/v1/jobs/" + url.PathEscape(id)
	if err := c.doJSON(ctx, http.MethodGet, path, nil, &job); err != nil {
		return remoteJob{}, err
	}
	return job, nil
}

// cancelJob 请求微服务终止任务；任务已结束时微服务返回 409，这里视为已结束。
func (c *client) cancelJob(ctx context.Context, id string) error {
	request, err := http.NewRequestWithContext(ctx, http.MethodDelete, c.endpoint("/v1/jobs/"+url.PathEscape(id)), nil)
	if err != nil {
		return fmt.Errorf("building upscale cancel: %w", err)
	}
	response, err := c.http.Do(request)
	if err != nil {
		return fmt.Errorf("cancelling upscale job: %w", err)
	}
	defer response.Body.Close()
	if response.StatusCode == http.StatusConflict {
		return nil
	}
	if response.StatusCode >= 300 {
		return fmt.Errorf("cancelling upscale job: %s", response.Status)
	}
	return nil
}

// download 读取任务结果并把响应头一起带回，供入库时决定扩展名与 MIME。
func (c *client) download(ctx context.Context, id string) (io.ReadCloser, string, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, c.endpoint("/v1/jobs/"+url.PathEscape(id)+"/result"), nil)
	if err != nil {
		return nil, "", fmt.Errorf("building upscale download: %w", err)
	}
	response, err := c.http.Do(request)
	if err != nil {
		return nil, "", fmt.Errorf("downloading upscale result: %w", err)
	}
	if response.StatusCode >= 300 {
		defer response.Body.Close()
		return nil, "", fmt.Errorf("downloading upscale result: %s", response.Status)
	}
	return response.Body, response.Header.Get("Content-Type"), nil
}

func (c *client) doJSON(ctx context.Context, method, path string, body io.Reader, target any) error {
	request, err := http.NewRequestWithContext(ctx, method, c.endpoint(path), body)
	if err != nil {
		return fmt.Errorf("building upscale request: %w", err)
	}
	return c.send(request, target)
}

func (c *client) send(request *http.Request, target any) error {
	response, err := c.http.Do(request)
	if err != nil {
		return fmt.Errorf("calling upscale service: %w", err)
	}
	defer response.Body.Close()
	if response.StatusCode >= 300 {
		raw, _ := io.ReadAll(io.LimitReader(response.Body, 512))
		return fmt.Errorf("upscale service returned %s: %s", response.Status, strings.TrimSpace(string(raw)))
	}
	if target == nil {
		return nil
	}
	if err = json.NewDecoder(response.Body).Decode(target); err != nil {
		return fmt.Errorf("decoding upscale response: %w", err)
	}
	return nil
}

// remoteParams 是提交任务时的表单字段；数值统一转成字符串。
type remoteParams struct {
	Kind       string
	Scale      int
	Dtype      string
	Model      string
	LocalRange int
	Mode       string
}

func (p remoteParams) fields() map[string]string {
	fields := map[string]string{
		"kind":  p.Kind,
		"scale": strconv.Itoa(p.Scale),
	}
	if p.Dtype != "" {
		fields["dtype"] = p.Dtype
	}
	if p.Model != "" {
		fields["model"] = p.Model
	}
	if p.LocalRange > 0 {
		fields["local_range"] = strconv.Itoa(p.LocalRange)
	}
	if p.Mode != "" {
		fields["mode"] = p.Mode
	}
	return fields
}
