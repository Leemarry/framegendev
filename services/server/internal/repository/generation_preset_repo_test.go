package repository

import (
	"errors"
	"path/filepath"
	"testing"

	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	"github.com/mediago-dev/mediago-drama/services/server/internal/testutil"
)

func TestGenerationPresetRepositoryUpsertListDelete(t *testing.T) {
	repo, err := NewGenerationPresetRepository(filepath.Join(t.TempDir(), "settings.sqlite"))
	if repo != nil {
		testutil.CloseDB(t, repo.db)
	}
	if err != nil {
		t.Fatalf("NewGenerationPresetRepository returned error: %v", err)
	}

	save := func(id, projectID, kind, name, payload string) {
		t.Helper()
		if err := repo.UpsertGenerationPreset(domain.GenerationPresetModel{
			ID:          id,
			ProjectID:   projectID,
			Kind:        kind,
			Name:        name,
			PayloadJSON: payload,
		}); err != nil {
			t.Fatalf("upserting %s/%s/%s: %v", projectID, kind, name, err)
		}
	}

	save("p1", "project-a", "image", "草图", `{"routeId":"r1"}`)
	save("p2", "project-a", "image", "成片", `{"routeId":"r2"}`)
	save("p3", "project-a", "video", "草图", `{"routeId":"v1"}`)
	save("p4", "project-b", "image", "草图", `{"routeId":"rb"}`)

	images, err := repo.ListGenerationPresets("project-a", "image")
	if err != nil {
		t.Fatalf("ListGenerationPresets returned error: %v", err)
	}
	if len(images) != 2 {
		t.Fatalf("expected 2 image presets for project-a, got %d", len(images))
	}

	// 同名保存是更新：payload 替换、行数不变、ID 保持。
	save("p1", "project-a", "image", "草图", `{"routeId":"r9"}`)
	existing, err := repo.GetGenerationPreset("project-a", "image", "草图")
	if err != nil {
		t.Fatalf("GetGenerationPreset returned error: %v", err)
	}
	if existing.ID != "p1" || existing.PayloadJSON != `{"routeId":"r9"}` {
		t.Fatalf("expected updated preset p1, got %+v", existing)
	}
	images, err = repo.ListGenerationPresets("project-a", "image")
	if err != nil {
		t.Fatalf("ListGenerationPresets returned error: %v", err)
	}
	if len(images) != 2 {
		t.Fatalf("expected upsert to keep 2 image presets, got %d", len(images))
	}

	// 删除必须带项目范围，别的项目同 ID 不能删。
	if err := repo.DeleteGenerationPreset("project-b", "p1"); !errors.Is(err, ErrRecordNotFound) {
		t.Fatalf("expected ErrRecordNotFound for cross-project delete, got %v", err)
	}
	if err := repo.DeleteGenerationPreset("project-a", "p1"); err != nil {
		t.Fatalf("DeleteGenerationPreset returned error: %v", err)
	}
	remaining, err := repo.ListGenerationPresets("project-a", "image")
	if err != nil {
		t.Fatalf("ListGenerationPresets returned error: %v", err)
	}
	if len(remaining) != 1 || remaining[0].ID != "p2" {
		t.Fatalf("expected only p2 to remain, got %+v", remaining)
	}
}
