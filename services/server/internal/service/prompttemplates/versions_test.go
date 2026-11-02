package prompttemplates

import (
	"context"
	"errors"
	"sort"
	"strings"
	"testing"

	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
)

func TestSaveVersionStoresSnapshotAndAppliesIt(t *testing.T) {
	repo := newFakeTemplateRepo()
	versions := newFakeVersionRepo()
	store := NewServiceWithStoreAndVersions(repo, versions)

	template, version, err := store.SaveVersion(context.Background(), "PROMPT_OPTIMIZE", "版本一", "第一版")
	if err != nil {
		t.Fatalf("SaveVersion() error = %v", err)
	}
	if version.Label != "第一版" || version.Content != "版本一\n" || !version.Applied {
		t.Fatalf("version = %#v, want applied snapshot", version)
	}
	if template.Content != "版本一\n" || template.AppliedVersionID != version.ID {
		t.Fatalf("template = %#v, want applied version content", template)
	}
	if template.VersionCount != 1 {
		t.Fatalf("template.VersionCount = %d, want 1", template.VersionCount)
	}
	if repo.models["PROMPT_OPTIMIZE"].AppliedVersionID != version.ID {
		t.Fatalf("stored override = %#v, want applied version id", repo.models["PROMPT_OPTIMIZE"])
	}
}

func TestSaveVersionKeepsEverySavedVersionRollbackable(t *testing.T) {
	repo := newFakeTemplateRepo()
	versions := newFakeVersionRepo()
	store := NewServiceWithStoreAndVersions(repo, versions)
	ctx := context.Background()

	_, first, err := store.SaveVersion(ctx, "PROMPT_OPTIMIZE", "版本一", "")
	if err != nil {
		t.Fatalf("SaveVersion() error = %v", err)
	}
	if _, _, err := store.SaveVersion(ctx, "PROMPT_OPTIMIZE", "版本二", ""); err != nil {
		t.Fatalf("SaveVersion() error = %v", err)
	}

	listed, err := store.Versions(ctx, "PROMPT_OPTIMIZE")
	if err != nil {
		t.Fatalf("Versions() error = %v", err)
	}
	if len(listed) != 2 {
		t.Fatalf("Versions() = %#v, want two versions", listed)
	}
	if !listed[0].Applied || listed[1].Applied {
		t.Fatalf("Versions() = %#v, want only the newest version applied", listed)
	}

	applied, err := store.ApplyVersion(ctx, "PROMPT_OPTIMIZE", first.ID)
	if err != nil {
		t.Fatalf("ApplyVersion() error = %v", err)
	}
	if applied.Content != "版本一\n" || applied.AppliedVersionID != first.ID {
		t.Fatalf("applied = %#v, want first version content", applied)
	}
	listed, err = store.Versions(ctx, "PROMPT_OPTIMIZE")
	if err != nil {
		t.Fatalf("Versions() error = %v", err)
	}
	for _, version := range listed {
		if version.Applied != (version.ID == first.ID) {
			t.Fatalf("Versions() = %#v, want only %q applied", listed, first.ID)
		}
	}
}

func TestDeleteVersionKeepsAppliedContent(t *testing.T) {
	repo := newFakeTemplateRepo()
	versions := newFakeVersionRepo()
	store := NewServiceWithStoreAndVersions(repo, versions)
	ctx := context.Background()

	if _, _, err := store.SaveVersion(ctx, "PROMPT_OPTIMIZE", "版本一", ""); err != nil {
		t.Fatalf("SaveVersion() error = %v", err)
	}
	listed, err := store.Versions(ctx, "PROMPT_OPTIMIZE")
	if err != nil {
		t.Fatalf("Versions() error = %v", err)
	}
	template, err := store.DeleteVersion(ctx, "PROMPT_OPTIMIZE", listed[0].ID)
	if err != nil {
		t.Fatalf("DeleteVersion() error = %v", err)
	}
	if template.Content != "版本一\n" {
		t.Fatalf("template.Content = %q, want content preserved", template.Content)
	}
	if template.AppliedVersionID != "" {
		t.Fatalf("template.AppliedVersionID = %q, want detached", template.AppliedVersionID)
	}
	if template.VersionCount != 0 {
		t.Fatalf("template.VersionCount = %d, want 0", template.VersionCount)
	}
}

func TestResetKeepsSavedVersions(t *testing.T) {
	repo := newFakeTemplateRepo()
	versions := newFakeVersionRepo()
	store := NewServiceWithStoreAndVersions(repo, versions)
	ctx := context.Background()

	if _, _, err := store.SaveVersion(ctx, "PROMPT_OPTIMIZE", "版本一", ""); err != nil {
		t.Fatalf("SaveVersion() error = %v", err)
	}
	reset, err := store.Reset(ctx, "PROMPT_OPTIMIZE")
	if err != nil {
		t.Fatalf("Reset() error = %v", err)
	}
	if reset.Source != sourceOfficial || reset.Overridden {
		t.Fatalf("reset = %#v, want official default", reset)
	}
	if reset.VersionCount != 1 {
		t.Fatalf("reset.VersionCount = %d, want saved history kept", reset.VersionCount)
	}
}

func TestDirectSaveDetachesAppliedVersion(t *testing.T) {
	repo := newFakeTemplateRepo()
	versions := newFakeVersionRepo()
	store := NewServiceWithStoreAndVersions(repo, versions)
	ctx := context.Background()

	if _, _, err := store.SaveVersion(ctx, "PROMPT_OPTIMIZE", "版本一", ""); err != nil {
		t.Fatalf("SaveVersion() error = %v", err)
	}
	saved, err := store.Save(ctx, "PROMPT_OPTIMIZE", PromptTemplate{ID: "PROMPT_OPTIMIZE", Content: "手改"})
	if err != nil {
		t.Fatalf("Save() error = %v", err)
	}
	if saved.Content != "手改\n" || saved.AppliedVersionID != "" {
		t.Fatalf("saved = %#v, want detached hand edit", saved)
	}
}

func TestSaveVersionRejectsUnknownTemplate(t *testing.T) {
	store := NewServiceWithStoreAndVersions(newFakeTemplateRepo(), newFakeVersionRepo())

	_, _, err := store.SaveVersion(context.Background(), "UNKNOWN", "内容", "")
	if !errors.Is(err, ErrInvalidTemplate) {
		t.Fatalf("SaveVersion() error = %v, want ErrInvalidTemplate", err)
	}
}

func TestApplyVersionRejectsUnknownVersion(t *testing.T) {
	store := NewServiceWithStoreAndVersions(newFakeTemplateRepo(), newFakeVersionRepo())

	_, err := store.ApplyVersion(context.Background(), "PROMPT_OPTIMIZE", "ver-missing")
	if !errors.Is(err, ErrVersionNotFound) {
		t.Fatalf("ApplyVersion() error = %v, want ErrVersionNotFound", err)
	}
}

func TestAssistantTemplatesExcludeAgentInstructions(t *testing.T) {
	store := NewServiceWithStoreAndVersions(newFakeTemplateRepo(), newFakeVersionRepo())

	templates, err := store.Load(context.Background())
	if err != nil {
		t.Fatalf("Load() error = %v", err)
	}
	ids := make([]string, 0)
	for _, template := range AssistantTemplates(templates) {
		ids = append(ids, template.ID)
	}
	sort.Strings(ids)
	want := "AGENT_FINAL_MESSAGE,AGENT_PERSONA,CAPTION_TRANSLATION,DIRECTOR_PLANNER," +
		"NLE_EDIT_ASSISTANT,PROMPT_OPTIMIZE,SESSION_TITLE,STORYBOARD_CONTINUITY_FIX," +
		"STORYBOARD_OPTIMIZE,SYSTEM_PROMPT_DOCTOR,TEXT_REWRITE,TEXT_UTILITY,VIDEO_PROMPT_OPTIMIZE"
	if strings.Join(ids, ",") != want {
		t.Fatalf("assistant ids = %v, want %s", ids, want)
	}
}

func TestResolveContentFallsBackWithoutStore(t *testing.T) {
	SetActiveStore(nil)

	if got := ResolveContent(context.Background(), "PROMPT_OPTIMIZE", "默认"); got != "默认" {
		t.Fatalf("ResolveContent() = %q, want fallback", got)
	}
}

func TestResolveContentPrefersAppliedOverride(t *testing.T) {
	repo := newFakeTemplateRepo()
	store := NewServiceWithStoreAndVersions(repo, newFakeVersionRepo())
	if _, err := store.Save(context.Background(), "PROMPT_OPTIMIZE", PromptTemplate{ID: "PROMPT_OPTIMIZE", Content: "自定义"}); err != nil {
		t.Fatalf("Save() error = %v", err)
	}
	SetActiveStore(store)
	t.Cleanup(func() { SetActiveStore(nil) })

	if got := ResolveContent(context.Background(), "PROMPT_OPTIMIZE", "默认"); got != "自定义" {
		t.Fatalf("ResolveContent() = %q, want override", got)
	}
}

type fakeVersionRepo struct {
	models []domain.InstructionTemplateVersionModel
}

func newFakeVersionRepo() *fakeVersionRepo {
	return &fakeVersionRepo{}
}

func (repo *fakeVersionRepo) List(
	_ context.Context,
	templateID string,
) ([]domain.InstructionTemplateVersionModel, error) {
	models := make([]domain.InstructionTemplateVersionModel, 0, len(repo.models))
	for index := len(repo.models) - 1; index >= 0; index-- {
		model := repo.models[index]
		if model.TemplateID == templateID {
			models = append(models, model)
		}
	}
	return models, nil
}

func (repo *fakeVersionRepo) ListAll(context.Context) ([]domain.InstructionTemplateVersionModel, error) {
	return append([]domain.InstructionTemplateVersionModel(nil), repo.models...), nil
}

func (repo *fakeVersionRepo) Create(
	_ context.Context,
	model domain.InstructionTemplateVersionModel,
) error {
	repo.models = append(repo.models, model)
	return nil
}

func (repo *fakeVersionRepo) Delete(_ context.Context, templateID string, id string) error {
	kept := make([]domain.InstructionTemplateVersionModel, 0, len(repo.models))
	for _, model := range repo.models {
		if model.TemplateID == templateID && model.ID == id {
			continue
		}
		kept = append(kept, model)
	}
	repo.models = kept
	return nil
}
