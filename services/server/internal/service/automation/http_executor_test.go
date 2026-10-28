package automation

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

// fakeServer implements the four endpoints the automation script uses, so the
// whole chain can be exercised over real HTTP without a provider or a project on
// disk. It records what the script sent, which is what the assertions check.
type fakeServer struct {
	mu sync.Mutex
	// documents holds the last written workspace state per document id.
	documents map[string]workspaceDocument
	// batches records submitted batches in order.
	batches []recordedBatch
	// failOnce makes the first batch containing this section fail.
	failOnce map[string]bool
	failures map[string]bool
	// wholeStateWrites counts calls to the whole-workspace PUT endpoint, which
	// the chain must never use.
	wholeStateWrites int
}

type recordedBatch struct {
	Kind   string
	Items  []batchItem
	Failed map[string]bool
}

func newFakeServer() *fakeServer {
	return &fakeServer{
		documents: map[string]workspaceDocument{},
		failOnce:  map[string]bool{},
		failures:  map[string]bool{},
	}
}

func (fake *fakeServer) handler(t testing.TB) http.Handler {
	mux := http.NewServeMux()
	// The chain must write one document at a time. A whole-workspace PUT would
	// delete every document missing from the payload, so it is recorded as a
	// violation and asserted to stay at zero.
	mux.HandleFunc("PUT /api/v1/projects/{projectID}/workspace/state", func(writer http.ResponseWriter, _ *http.Request) {
		fake.mu.Lock()
		fake.wholeStateWrites++
		fake.mu.Unlock()
		writer.WriteHeader(http.StatusOK)
		_, _ = writer.Write([]byte(`{"documents":[]}`))
	})
	mux.HandleFunc("PATCH /api/v1/projects/{projectID}/workspace/documents/{documentID}", func(writer http.ResponseWriter, request *http.Request) {
		var payload workspaceDocument
		if err := json.NewDecoder(request.Body).Decode(&payload); err != nil {
			http.Error(writer, err.Error(), http.StatusBadRequest)
			return
		}
		documentID := request.PathValue("documentID")
		fake.mu.Lock()
		if _, exists := fake.documents[documentID]; !exists {
			fake.mu.Unlock()
			http.Error(writer, `{"message":"document not found"}`, http.StatusNotFound)
			return
		}
		payload.ID = documentID
		fake.documents[documentID] = payload
		fake.mu.Unlock()
		writer.WriteHeader(http.StatusOK)
		_, _ = writer.Write([]byte(`{}`))
	})
	mux.HandleFunc("POST /api/v1/projects/{projectID}/workspace/documents", func(writer http.ResponseWriter, request *http.Request) {
		var payload workspaceDocument
		if err := json.NewDecoder(request.Body).Decode(&payload); err != nil {
			http.Error(writer, err.Error(), http.StatusBadRequest)
			return
		}
		if payload.ID == "" {
			http.Error(writer, "document id is required", http.StatusBadRequest)
			return
		}
		fake.mu.Lock()
		_, exists := fake.documents[payload.ID]
		if !exists {
			fake.documents[payload.ID] = payload
		}
		fake.mu.Unlock()
		if exists {
			http.Error(writer, `{"message":"document exists"}`, http.StatusConflict)
			return
		}
		writer.WriteHeader(http.StatusOK)
		_, _ = writer.Write([]byte(`{}`))
	})
	mux.HandleFunc("GET /api/v1/projects/{projectID}/workspace/resources", func(writer http.ResponseWriter, _ *http.Request) {
		fake.mu.Lock()
		resources := []documentResource{}
		for _, document := range fake.documents {
			for _, section := range sectionsOf(document.Content) {
				resources = append(resources, documentResource{
					DocumentID: document.ID,
					ID:         document.Category + ":" + document.ID + ":" + section.id,
					Prompt:     section.body,
					SectionID:  section.id,
					Title:      section.title,
					Type:       document.Category,
				})
			}
		}
		fake.mu.Unlock()
		writer.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(writer).Encode(map[string]any{"resources": resources})
	})
	mux.HandleFunc("POST /api/v1/generation/batches", func(writer http.ResponseWriter, request *http.Request) {
		var payload batchRequest
		if err := json.NewDecoder(request.Body).Decode(&payload); err != nil {
			http.Error(writer, err.Error(), http.StatusBadRequest)
			return
		}
		// The chain must never submit an item without a document context.
		for _, item := range payload.Items {
			if item.Request["documentContext"] == nil || item.Request["prompt"] == "" {
				http.Error(writer, "item missing documentContext or prompt", http.StatusBadRequest)
				return
			}
		}
		fake.mu.Lock()
		failures := map[string]bool{}
		if len(fake.batches) == 0 && payload.Kind == "image" {
			for sectionID := range fake.failOnce {
				failures[sectionID] = true
			}
		}
		fake.batches = append(fake.batches, recordedBatch{
			Failed: failures,
			Items:  payload.Items,
			Kind:   payload.Kind,
		})
		items := make([]map[string]any, 0, len(payload.Items))
		for _, item := range payload.Items {
			taskID := ""
			if !failures[item.ID] {
				taskID = "task-" + item.ID
			}
			items = append(items, map[string]any{
				"error":  "",
				"id":     item.ID,
				"status": map[bool]string{true: "submitted", false: "failed"}[taskID != ""],
				"taskId": taskID,
			})
		}
		fake.mu.Unlock()
		writer.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(writer).Encode(map[string]any{
			"id":     "batch-" + payload.Kind,
			"items":  items,
			"status": "submitted",
		})
	})
	mux.HandleFunc("GET /api/v1/generation/batches/{batchID}/tasks", func(writer http.ResponseWriter, request *http.Request) {
		batchID := request.PathValue("batchID")
		kind := strings.TrimPrefix(batchID, "batch-")
		fake.mu.Lock()
		tasks := []map[string]any{}
		for _, batch := range fake.batches {
			if batch.Kind != kind {
				continue
			}
			for _, item := range batch.Items {
				if batch.Failed[item.ID] {
					continue
				}
				context := documentContextOf(t, item)
				tasks = append(tasks, map[string]any{
					"assets": []map[string]any{
						{"assetId": "", "kind": kind, "url": "https://example.invalid/" + item.ID + "." + kind},
					},
					"id":        "task-" + item.ID,
					"sectionId": context.SectionID,
					"status":    "completed",
				})
			}
		}
		fake.mu.Unlock()
		writer.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(writer).Encode(map[string]any{
			"id":     batchID,
			"status": "completed",
			"tasks":  tasks,
		})
	})
	return mux
}

type parsedSection struct {
	body  string
	id    string
	title string
}

// documentContextOf reads the item's document context back out of the JSON the
// script sent, so the fake reports the same section ids a real server would.
func documentContextOf(t testing.TB, item batchItem) struct {
	DocumentID string `json:"documentId"`
	ProjectID  string `json:"projectId"`
	SectionID  string `json:"sectionId"`
} {
	t.Helper()
	var request struct {
		DocumentContext struct {
			DocumentID string `json:"documentId"`
			ProjectID  string `json:"projectId"`
			SectionID  string `json:"sectionId"`
		} `json:"documentContext"`
	}
	raw, err := json.Marshal(item.Request)
	if err != nil {
		t.Fatalf("marshal item request: %v", err)
	}
	if err := json.Unmarshal(raw, &request); err != nil {
		t.Fatalf("unmarshal item request: %v", err)
	}
	return request.DocumentContext
}

// sectionsOf is a tolerant reader for the anchor format the script writes. It is
// test-only: production parsing lives in the document service.
func sectionsOf(content string) []parsedSection {
	lines := strings.Split(content, "\n")
	sections := []parsedSection{}
	current := parsedSection{}
	body := []string{}
	flush := func() {
		if current.id != "" {
			current.body = strings.TrimSpace(strings.Join(body, "\n"))
			sections = append(sections, current)
		}
		body = nil
	}
	for _, line := range lines {
		if strings.HasPrefix(line, "<!-- section-id: ") {
			flush()
			current = parsedSection{id: strings.TrimSuffix(strings.TrimPrefix(line, "<!-- section-id: "), " -->")}
			continue
		}
		if strings.HasPrefix(line, "## ") {
			current.title = strings.TrimPrefix(line, "## ")
			continue
		}
		body = append(body, line)
	}
	flush()
	return sections
}

func testMediaSettings() MediaSettings {
	return MediaSettings{
		FamilyID:  "family-image",
		Model:     "test-model",
		ModelID:   "model-1",
		Params:    map[string]any{"aspectRatio": "16:9"},
		Provider:  "test-provider",
		RouteID:   "route-1",
		VersionID: "version-1",
	}
}

func newTestExecutor(server *httptest.Server) *HTTPExecutor {
	executor := NewHTTPExecutor(server.URL, testMediaSettings())
	executor.PollInterval = time.Millisecond
	executor.PollTimeout = 5 * time.Second
	return executor
}

func TestHTTPExecutorRunsWholeChainOverHTTP(t *testing.T) {
	fake := newFakeServer()
	server := httptest.NewServer(fake.handler(t))
	defer server.Close()

	executor := newTestExecutor(server)
	engine := NewEngine(executor, DefaultPolicy())

	run, err := engine.Start(context.Background(), "run-1", testTarget())
	if err != nil {
		t.Fatalf("Start() error = %v", err)
	}
	if run.Status != RunSucceeded {
		t.Fatalf("status = %q, want succeeded (summary %q)", run.Status, run.Summary())
	}

	fake.mu.Lock()
	defer fake.mu.Unlock()

	// Two catalog documents written, then the storyboard document.
	if _, ok := fake.documents["doc-characters"]; !ok {
		t.Fatal("character document was not written")
	}
	if _, ok := fake.documents["doc-props"]; !ok {
		t.Fatal("prop document was not written")
	}
	if _, ok := fake.documents["doc-storyboard"]; !ok {
		t.Fatal("storyboard document was not written")
	}
	if !strings.Contains(fake.documents["doc-storyboard"].Content, "mention://doc-characters/section_qingli") {
		t.Fatalf("storyboard must reference the character by mention link:\n%s", fake.documents["doc-storyboard"].Content)
	}
	if !strings.HasPrefix(fake.documents["doc-props"].Content, "# 道具设定") {
		t.Fatalf("prop document title = %q", fake.documents["doc-props"].Content)
	}
	// Anchors are explicit, never hash-derived.
	if !strings.Contains(fake.documents["doc-props"].Content, "<!-- section-id: section_pouch -->") {
		t.Fatalf("prop document must carry an explicit anchor:\n%s", fake.documents["doc-props"].Content)
	}
	// A run must never replace the whole workspace: unrelated documents would be
	// deleted by a PUT /workspace/state.
	if fake.wholeStateWrites != 0 {
		t.Fatalf("wholeStateWrites = %d, want 0 (documents must be written one by one)", fake.wholeStateWrites)
	}

	// Media was submitted in stage order: images first, then videos.
	kinds := make([]string, 0, len(fake.batches))
	for _, batch := range fake.batches {
		kinds = append(kinds, batch.Kind)
	}
	if strings.Join(kinds, ",") != "image,video" {
		t.Fatalf("batch kinds = %v, want [image video]", kinds)
	}
	if len(fake.batches[0].Items) != 2 {
		t.Fatalf("image batch items = %d, want 2", len(fake.batches[0].Items))
	}
	if len(fake.batches[1].Items) != 1 {
		t.Fatalf("video batch items = %d, want 1", len(fake.batches[1].Items))
	}
}

func TestHTTPExecutorResumesOnlyFailedItems(t *testing.T) {
	fake := newFakeServer()
	fake.failOnce["section_pouch"] = true
	server := httptest.NewServer(fake.handler(t))
	defer server.Close()

	executor := newTestExecutor(server)
	engine := NewEngine(executor, DefaultPolicy())

	run, err := engine.Start(context.Background(), "run-1", testTarget())
	if err != nil {
		t.Fatalf("Start() error = %v", err)
	}
	if run.Status != RunPartial {
		t.Fatalf("status = %q, want partial", run.Status)
	}
	if retryable := run.RetryableSteps(); len(retryable) != 2 || retryable[0].ItemID != "section_pouch" || retryable[1].Attempts != 0 {
		t.Fatalf("retryable = %#v, want only section_pouch", retryable)
	}

	fake.failOnce = map[string]bool{}
	resumed, err := engine.Resume(context.Background(), run, testTarget())
	if err != nil {
		t.Fatalf("Resume() error = %v", err)
	}
	if resumed.Status != RunSucceeded {
		t.Fatalf("resumed status = %q, want succeeded", resumed.Status)
	}

	fake.mu.Lock()
	defer fake.mu.Unlock()
	// The retry batch must contain exactly the failed item.
	var retryItems []batchItem
	for _, batch := range fake.batches {
		if batch.Kind == "image" && len(batch.Items) == 1 {
			retryItems = batch.Items
		}
	}
	if len(retryItems) != 1 || retryItems[0].ID != "section_pouch" {
		t.Fatalf("retry items = %#v, want only section_pouch", retryItems)
	}
}

func TestHTTPExecutorFailsWhenEntityHasNoParsedResource(t *testing.T) {
	fake := newFakeServer()
	server := httptest.NewServer(fake.handler(t))
	defer server.Close()

	executor := newTestExecutor(server)
	_, err := executor.GenerateImages(context.Background(), testTarget(), []Entity{
		{Category: "character", DocumentID: "doc-missing", SectionID: "section_none", Title: "缺失"},
	})
	if err == nil || !strings.Contains(err.Error(), "no parsed resource") {
		t.Fatalf("error = %v, want missing resource error", err)
	}
}
