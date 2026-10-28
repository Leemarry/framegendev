package settings

import (
	"context"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation/custom"
)

func TestDiscoveryDurations(t *testing.T) {
	cases := []struct {
		name     string
		duration *discoveryDuration
		want     []string
	}{
		{name: "step one", duration: &discoveryDuration{Min: 4, Max: 6, Step: 1}, want: []string{"4", "5", "6"}},
		{name: "step two", duration: &discoveryDuration{Min: 4, Max: 10, Step: 3}, want: []string{"4", "7", "10"}},
		{name: "missing", duration: nil, want: nil},
		{name: "zero min", duration: &discoveryDuration{Min: 0, Max: 10, Step: 1}, want: nil},
		{name: "reversed", duration: &discoveryDuration{Min: 10, Max: 4, Step: 1}, want: nil},
		{name: "zero step", duration: &discoveryDuration{Min: 4, Max: 10, Step: 0}, want: nil},
	}
	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			if got := discoveryDurations(test.duration); !reflect.DeepEqual(got, test.want) {
				t.Fatalf("discoveryDurations() = %v, want %v", got, test.want)
			}
		})
	}
}

func TestCleanDiscoveryValues(t *testing.T) {
	got := cleanDiscoveryValues([]string{" 16:9 ", "", "9:16", "16:9", "1:1"})
	want := []string{"16:9", "9:16", "1:1"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("cleanDiscoveryValues() = %v, want %v", got, want)
	}
	if got := cleanDiscoveryValues([]string{"  "}); got != nil {
		t.Fatalf("blank values should return nil, got %v", got)
	}
}

func TestDiscoverCustomModelsReadsVideoCapabilities(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/models" {
			http.NotFound(w, r)
			return
		}
		_, _ = w.Write([]byte(`{"data":[
			{"id":"kling-v3","category":"video","group_name":"video","max_reference_images":9,
			 "supported_duration":{"min":4,"max":6,"step":1},
			 "supported_ratios":["16:9","9:16","16:9"],
			 "supported_resolutions":["720p"],
			 "supported_qualities":["fast"]},
			{"id":"gpt-image-2","group_name":"image","max_reference_images":16,
			 "supported_ratios":["1:1"]}
		]}`))
	}))
	defer server.Close()
	service := customSettings(t, filepath.Join(t.TempDir(), "settings.db"))
	key := "test-key"
	models, err := service.DiscoverCustomModels(context.Background(), CustomModelDiscovery{
		BaseURL:  server.URL + "/v1",
		Protocol: custom.Chat,
		APIKey:   &key,
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(models) != 2 {
		t.Fatalf("got %d models: %+v", len(models), models)
	}
	video := models[0]
	if video.Kind != "video" {
		t.Fatalf("kind = %q, want video", video.Kind)
	}
	if !reflect.DeepEqual(video.Durations, []string{"4", "5", "6"}) {
		t.Fatalf("durations = %v", video.Durations)
	}
	if !reflect.DeepEqual(video.Ratios, []string{"16:9", "9:16"}) {
		t.Fatalf("ratios = %v", video.Ratios)
	}
	if video.MaxReferenceImages != 9 {
		t.Fatalf("maxReferenceImages = %v", video.MaxReferenceImages)
	}
	image := models[1]
	if image.Kind != "image" || image.Durations != nil || image.MaxReferenceImages != 16 {
		t.Fatalf("image model should retain its declared params: %+v", image)
	}
}

func TestDiscoverCustomModelsOnlyReadsExplicitRootModels(t *testing.T) {
	var paths []string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		paths = append(paths, r.URL.Path)
		if r.URL.Path != "/v1/models" {
			http.NotFound(w, r)
			return
		}
		_, _ = w.Write([]byte(`{"data":[{"id":"clip","category":"video"}]}`))
	}))
	defer server.Close()
	service := customSettings(t, filepath.Join(t.TempDir(), "settings.db"))
	key := "test-key"
	models, err := service.DiscoverCustomModels(context.Background(), CustomModelDiscovery{BaseURL: server.URL + "/v1", APIKey: &key})
	if err != nil || len(models) != 1 {
		t.Fatalf("models=%+v err=%v", models, err)
	}
	if !reflect.DeepEqual(paths, []string{"/v1/models"}) {
		t.Fatalf("unexpected discovery probes: %v", paths)
	}
}

func TestDiscoverCustomModelsFindsUniqueSameOriginRoot(t *testing.T) {
	var paths []string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		paths = append(paths, r.URL.Path)
		if r.URL.Path != "/v1/models" {
			http.NotFound(w, r)
			return
		}
		_, _ = w.Write([]byte(`{"data":[{"id":"clip","category":"video"}]}`))
	}))
	defer server.Close()
	service := customSettings(t, filepath.Join(t.TempDir(), "settings.db"))
	key := "test-key"
	models, root, err := service.DiscoverCustomModelsWithRoot(context.Background(), CustomModelDiscovery{BaseURL: server.URL, APIKey: &key})
	if err != nil || len(models) != 1 || root != server.URL+"/v1" {
		t.Fatalf("models=%+v root=%s err=%v", models, root, err)
	}
	if !reflect.DeepEqual(paths, []string{"/models", "/v1/models", "/api/v1/models"}) {
		t.Fatalf("unexpected paths: %v", paths)
	}
}

func TestDiscoverCustomModelsRejectsDifferentRoots(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/models" {
			_, _ = w.Write([]byte(`{"data":[{"id":"one"}]}`))
			return
		}
		if r.URL.Path == "/v1/models" {
			_, _ = w.Write([]byte(`{"data":[{"id":"two"}]}`))
			return
		}
		http.NotFound(w, r)
	}))
	defer server.Close()
	service := customSettings(t, filepath.Join(t.TempDir(), "settings.db"))
	key := "test-key"
	_, _, err := service.DiscoverCustomModelsWithRoot(context.Background(), CustomModelDiscovery{BaseURL: server.URL, APIKey: &key})
	if err == nil || !strings.Contains(err.Error(), "API 根地址") {
		t.Fatalf("expected explicit root error, got %v", err)
	}
}
