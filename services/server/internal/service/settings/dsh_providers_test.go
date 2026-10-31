package settings

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"testing"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation/custom"
)

const dshTestProfile = `# patch layer
- id: ui-chat
  config:
    transcriptView: standard
- id: llm-pi-ai
  name: "@deepseek-ai/dsh-llm-pi-ai"
  config:
    providers:
      kkrich:
        displayName: kkrich
        apiKeyEnv: KKRICH_API_KEY
        api: openai-completions
        baseURL: https://api.kkrich.ltd/v1
        models:
          - id: deepseek-v4.1-flash
            name: deepseek-v4.1-flash
            input:
              - text
              - image
      lk888:
        displayName: lk888
        apiKeyEnv: LK888_API_KEY
        api: openai-completions
        baseURL: https://api.lk888.ai/v1
        models:
          - id: deepseek-v4.1-flash
            name: deepseek-v4.1-flash
            input:
              - text
- id: agent-default-model
  config:
    provider: lk888
`

const dshTestCredentials = `version: 1
records: {}
refs:
  KKRICH_API_KEY: kk-secret
  LK888_API_KEY: lk-secret
`

const dshSingleProviderProfile = `
- id: llm-pi-ai
  config:
    providers:
      kkrich:
        displayName: kkrich
        apiKeyEnv: KKRICH_API_KEY
        api: openai-completions
        baseURL: https://api.kkrich.ltd/v2
        models:
          - id: deepseek-v4.1-flash
            name: deepseek-v4.1-flash
`

const dshTestProfileLk888Only = `
- id: llm-pi-ai
  config:
    providers:
      lk888:
        displayName: lk888
        apiKeyEnv: LK888_API_KEY
        api: openai-completions
        baseURL: https://api.lk888.ai/v1
        models:
          - id: deepseek-v4.1-flash
            name: deepseek-v4.1-flash
`

func writeDSHProfile(t *testing.T, home, profile, credentials string) {
	t.Helper()
	dir := filepath.Join(home, "profiles", "desktop")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "cordis.patch.yml"), []byte(profile), 0o644); err != nil {
		t.Fatal(err)
	}
	if credentials != "" {
		if err := os.WriteFile(filepath.Join(home, ".credentials.yaml"), []byte(credentials), 0o644); err != nil {
			t.Fatal(err)
		}
	}
}

func syncSettings(t *testing.T, home string) *Settings {
	t.Helper()
	service := customSettings(t, filepath.Join(t.TempDir(), "settings.db"))
	service.SetDSHHomeDir(home)
	return service
}

func findCustomProvider(t *testing.T, service *Settings, id string) CustomProvider {
	t.Helper()
	items, err := service.ListCustomProviders(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	for _, provider := range items {
		if provider.Definition.ID == id {
			return provider
		}
	}
	t.Fatalf("custom provider %q not found", id)
	return CustomProvider{}
}

func dshIDs(t *testing.T, service *Settings) []string {
	t.Helper()
	items, err := service.ListCustomProviders(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	ids := []string{}
	for _, item := range items {
		if strings.HasPrefix(item.Definition.ID, dshProviderIDPrefix) {
			ids = append(ids, item.Definition.ID)
		}
	}
	sort.Strings(ids)
	return ids
}

func TestListCustomProvidersFollowsDSHEdits(t *testing.T) {
	home := t.TempDir()
	writeDSHProfile(t, home, dshTestProfile, dshTestCredentials)
	service := syncSettings(t, home)
	service.EnableDSHProviderSync()

	if got := dshIDs(t, service); strings.Join(got, ",") != "dsh-kkrich,dsh-lk888" {
		t.Fatalf("initial providers = %#v", got)
	}

	// 用户在 DSH 里删掉 lk888、改掉 kkrich 的地址，不点任何按钮也算数。
	writeDSHProfile(t, home, dshSingleProviderProfile, dshTestCredentials)
	if got := dshIDs(t, service); strings.Join(got, ",") != "dsh-kkrich" {
		t.Fatalf("after edit providers = %#v", got)
	}
	kkrich := findCustomProvider(t, service, "dsh-kkrich")
	if kkrich.Definition.BaseURL != "https://api.kkrich.ltd/v2" {
		t.Fatalf("baseURL = %q", kkrich.Definition.BaseURL)
	}
}

func TestListCustomProvidersSkipsDSHSyncWhenDisabled(t *testing.T) {
	home := t.TempDir()
	writeDSHProfile(t, home, dshTestProfile, dshTestCredentials)
	service := syncSettings(t, home)

	if got := dshIDs(t, service); len(got) != 0 {
		t.Fatalf("providers imported without opt-in: %#v", got)
	}
}

func TestReadDSHProviderRoutes(t *testing.T) {
	home := t.TempDir()
	writeDSHProfile(t, home, dshTestProfile, "")
	routes, err := ReadDSHProviderRoutes(home)
	if err != nil {
		t.Fatal(err)
	}
	if len(routes) != 2 {
		t.Fatalf("routes = %#v", routes)
	}
	kkrich := routes[0]
	if kkrich.Route != "kkrich" || kkrich.DisplayName != "kkrich" || kkrich.APIKeyEnv != "KKRICH_API_KEY" {
		t.Fatalf("kkrich = %#v", kkrich)
	}
	if kkrich.BaseURL != "https://api.kkrich.ltd/v1" {
		t.Fatalf("baseURL = %q", kkrich.BaseURL)
	}
	if len(kkrich.Models) != 1 || kkrich.Models[0].ID != "deepseek-v4.1-flash" {
		t.Fatalf("models = %#v", kkrich.Models)
	}
	if got := strings.Join(kkrich.Models[0].Input, ","); got != "text,image" {
		t.Fatalf("input = %q", got)
	}
}

func TestReadDSHProviderRoutesWithoutEntry(t *testing.T) {
	home := t.TempDir()
	writeDSHProfile(t, home, "- id: ui-chat\n  config:\n    enabled: true\n", "")
	routes, err := ReadDSHProviderRoutes(home)
	if err != nil {
		t.Fatal(err)
	}
	if len(routes) != 0 {
		t.Fatalf("routes = %#v", routes)
	}
}

func TestReadDSHProviderRoutesKeepsUnknownTags(t *testing.T) {
	home := t.TempDir()
	profile := "- id: ui-chat\n  config:\n    expression: !!js \"() => 1\"\n" + dshTestProfile
	writeDSHProfile(t, home, profile, "")
	routes, err := ReadDSHProviderRoutes(home)
	if err != nil {
		t.Fatalf("!!js should not break parsing: %v", err)
	}
	if len(routes) != 2 {
		t.Fatalf("routes = %#v", routes)
	}
}

func TestReadDSHProviderRoutesMissingProfile(t *testing.T) {
	if _, err := ReadDSHProviderRoutes(t.TempDir()); !errors.Is(err, ErrDSHConfigNotFound) {
		t.Fatalf("err = %v", err)
	}
}

func TestReadDSHCredentialsSkipsObjectValues(t *testing.T) {
	home := t.TempDir()
	writeDSHProfile(t, home, dshTestProfile, `version: 1
records:
  oauth/session:
    kind: oauth
refs:
  KKRICH_API_KEY: kk-secret
  COMPLEX:
    value: nope
`)
	values, err := ReadDSHCredentials(home)
	if err != nil {
		t.Fatal(err)
	}
	if values["KKRICH_API_KEY"] != "kk-secret" {
		t.Fatalf("values = %#v", values)
	}
	if _, ok := values["COMPLEX"]; ok {
		t.Fatal("object-shaped credentials must be skipped")
	}
}

func TestSyncDSHProvidersImportsAndRemoves(t *testing.T) {
	ctx := context.Background()
	home := t.TempDir()
	writeDSHProfile(t, home, dshTestProfile, dshTestCredentials)
	service := syncSettings(t, home)

	// 用户自建的两行：一行普通 ID，一行恰好 dsh- 开头但没有 source 标记。
	key := "user-key"
	if _, err := service.SaveCustomProvider(ctx, "", CustomProviderMutation{Definition: customDefinition(), APIKey: &key}); err != nil {
		t.Fatal(err)
	}
	lookalike := customDefinition()
	lookalike.ID = "dsh-lookalike"
	if _, err := service.SaveCustomProvider(ctx, "", CustomProviderMutation{Definition: lookalike, APIKey: &key}); err != nil {
		t.Fatal(err)
	}

	result, err := service.SyncDSHProviders(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if !result.Available {
		t.Fatal("profile exists, Available should be true")
	}
	if len(result.Added) != 2 || len(result.Removed) != 0 || len(result.Skipped) != 0 {
		t.Fatalf("result = %#v", result)
	}
	items, err := service.ListCustomProviders(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(items) != 4 {
		t.Fatalf("items = %d: %#v", len(items), items)
	}
	id := dshProviderID("kkrich")
	item := findCustomProvider(t, service, id)
	if !isDSHManagedProvider(item.Definition) {
		t.Fatalf("source marker missing: %#v", item.Definition.Extra)
	}
	if item.Definition.BaseURL != "https://api.kkrich.ltd/v1" || len(item.Definition.Models) != 1 {
		t.Fatalf("definition = %#v", item.Definition)
	}
	stored, _, err := service.apiKeys.Get(custom.KeyName(id))
	if err != nil || stored != "kk-secret" {
		t.Fatalf("credential = %q err = %v", stored, err)
	}
	if route := item.Definition.RouteID(item.Definition.Models[0]); !strings.HasPrefix(route, "custom-dsh-kkrich-") {
		t.Fatalf("route id = %q", route)
	}

	// 再跑一次必须无副作用：这是自动同步的前提。
	again, err := service.SyncDSHProviders(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(again.Added)+len(again.Updated)+len(again.Removed) != 0 {
		t.Fatalf("second sync should be a no-op: %#v", again)
	}

	// profile 里删掉 lk888、换成 tok：同步要移除 lk888 且不动任何用户行。
	updated := strings.ReplaceAll(dshTestProfile, "lk888", "tok")
	writeDSHProfile(t, home, updated, dshTestCredentials)
	result, err = service.SyncDSHProviders(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Removed) != 1 || result.Removed[0] != dshProviderID("lk888") {
		t.Fatalf("removed = %#v", result.Removed)
	}
	if len(result.Added) != 1 || result.Added[0] != dshProviderID("tok") {
		t.Fatalf("added = %#v", result.Added)
	}
	items, err = service.ListCustomProviders(ctx)
	if err != nil {
		t.Fatal(err)
	}
	ids := make([]string, 0, len(items))
	for _, provider := range items {
		ids = append(ids, provider.Definition.ID)
	}
	want := []string{"test", "dsh-lookalike", dshProviderID("kkrich"), dshProviderID("tok")}
	for _, id := range want {
		if !containsStringFold(ids, id) {
			t.Fatalf("missing %q in %v", id, ids)
		}
	}
	if containsStringFold(ids, dshProviderID("lk888")) {
		t.Fatalf("lk888 should be gone: %v", ids)
	}
}

func TestSyncDSHProvidersKeepsDisabledState(t *testing.T) {
	ctx := context.Background()
	home := t.TempDir()
	writeDSHProfile(t, home, dshTestProfile, dshTestCredentials)
	service := syncSettings(t, home)
	if _, err := service.SyncDSHProviders(ctx); err != nil {
		t.Fatal(err)
	}
	id := dshProviderID("kkrich")
	item := findCustomProvider(t, service, id)
	disabled := item.Definition
	disabled.Enabled = false
	if _, err := service.SaveCustomProvider(ctx, id, CustomProviderMutation{Definition: disabled, Revision: item.Revision}); err != nil {
		t.Fatal(err)
	}

	// 模型名变化会触发一次更新，但停用状态必须保留。
	renamed := strings.ReplaceAll(dshTestProfile, "name: deepseek-v4.1-flash", "name: deepseek-v4.1-flash-next")
	writeDSHProfile(t, home, renamed, dshTestCredentials)
	result, err := service.SyncDSHProviders(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Updated) == 0 {
		t.Fatalf("result = %#v", result)
	}
	updated := findCustomProvider(t, service, id)
	if updated.Definition.Enabled {
		t.Fatal("sync must not re-enable a provider the user disabled")
	}
	if updated.Definition.Models[0].Name != "deepseek-v4.1-flash-next" {
		t.Fatalf("model name = %q", updated.Definition.Models[0].Name)
	}
}

func TestSyncDSHProvidersSkipsMissingCredential(t *testing.T) {
	ctx := context.Background()
	home := t.TempDir()
	writeDSHProfile(t, home, dshTestProfile, "refs:\n  KKRICH_API_KEY: kk-secret\n")
	service := syncSettings(t, home)
	result, err := service.SyncDSHProviders(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Added) != 1 || result.Added[0] != dshProviderID("kkrich") {
		t.Fatalf("added = %#v", result.Added)
	}
	if len(result.Skipped) != 1 || !strings.Contains(result.Skipped[0], "LK888_API_KEY") {
		t.Fatalf("skipped = %#v", result.Skipped)
	}
}

func TestSyncDSHProvidersLeavesNonTextProviderAlone(t *testing.T) {
	ctx := context.Background()
	home := t.TempDir()
	writeDSHProfile(t, home, dshTestProfile, dshTestCredentials)
	service := syncSettings(t, home)

	// 同一个 baseURL 上用户还有一条视频供应商（真实数据里 lk888 就是这样）。
	// 它不归 DSH 的文本 route 管：既不能被认领改写，也不能跟着 route 一起删。
	video := customDefinition()
	video.ID = "lk888-video"
	video.Name = "lk888 视频"
	video.BaseURL = "https://api.lk888.ai/v1"
	video.Models = []custom.Model{{
		ID: "wan-2.2", Name: "wan-2.2", Kind: generation.KindVideo, Protocol: custom.Videos, Generation: true,
	}}
	key := "video-key"
	if _, err := service.SaveCustomProvider(ctx, "", CustomProviderMutation{Definition: video, APIKey: &key}); err != nil {
		t.Fatal(err)
	}

	result, err := service.SyncDSHProviders(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Adopted) != 0 {
		t.Fatalf("adopted = %#v", result.Adopted)
	}
	if !containsStringFold(result.Added, dshProviderID("lk888")) {
		t.Fatalf("added = %#v", result.Added)
	}
	untouched := findCustomProvider(t, service, "lk888-video")
	if isDSHManagedProvider(untouched.Definition) || untouched.Definition.Name != "lk888 视频" {
		t.Fatalf("video provider was rewritten: %#v", untouched.Definition)
	}
	if len(untouched.Definition.Models) != 1 || untouched.Definition.Models[0].Kind != generation.KindVideo {
		t.Fatalf("video models = %#v", untouched.Definition.Models)
	}
	if stored, _, err := service.apiKeys.Get(custom.KeyName("lk888-video")); err != nil || stored != "video-key" {
		t.Fatalf("credential = %q err = %v", stored, err)
	}

	// DSH 删掉 lk888，视频供应商必须还在。
	writeDSHProfile(t, home, dshSingleProviderProfile, dshTestCredentials)
	if _, err := service.SyncDSHProviders(ctx); err != nil {
		t.Fatal(err)
	}
	findCustomProvider(t, service, "lk888-video")
	items, err := service.ListCustomProviders(ctx)
	if err != nil {
		t.Fatal(err)
	}
	for _, provider := range items {
		if provider.Definition.ID == dshProviderID("lk888") {
			t.Fatalf("managed row should be gone: %#v", provider.Definition)
		}
	}
}

func TestSyncDSHProvidersDoesNotClobberUnmanagedSameID(t *testing.T) {
	ctx := context.Background()
	home := t.TempDir()
	writeDSHProfile(t, home, dshSingleProviderProfile, dshTestCredentials)
	service := syncSettings(t, home)

	// 用户手工建了一行恰好占着托管 ID，但它是视频供应商。
	occupant := customDefinition()
	occupant.ID = dshProviderID("kkrich")
	occupant.Name = "手建 kkrich 视频"
	occupant.BaseURL = "https://api.kkrich.ltd/v1"
	occupant.Models = []custom.Model{{
		ID: "kling", Name: "kling", Kind: generation.KindVideo, Protocol: custom.Videos, Generation: true,
	}}
	key := "user-key"
	if _, err := service.SaveCustomProvider(ctx, "", CustomProviderMutation{Definition: occupant, APIKey: &key}); err != nil {
		t.Fatal(err)
	}

	result, err := service.SyncDSHProviders(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Added)+len(result.Adopted)+len(result.Updated) != 0 {
		t.Fatalf("result = %#v", result)
	}
	if len(result.Skipped) != 1 || !strings.Contains(result.Skipped[0], dshProviderID("kkrich")) {
		t.Fatalf("skipped = %#v", result.Skipped)
	}
	kept := findCustomProvider(t, service, dshProviderID("kkrich"))
	if kept.Definition.Name != "手建 kkrich 视频" || kept.Definition.Models[0].Kind != generation.KindVideo {
		t.Fatalf("user row was rewritten: %#v", kept.Definition)
	}
}

func TestSyncDSHProvidersKeepsUserAddedModelsOnManagedRow(t *testing.T) {
	ctx := context.Background()
	home := t.TempDir()
	writeDSHProfile(t, home, dshTestProfile, dshTestCredentials)
	service := syncSettings(t, home)
	if _, err := service.SyncDSHProviders(ctx); err != nil {
		t.Fatal(err)
	}
	id := dshProviderID("kkrich")
	item := findCustomProvider(t, service, id)
	extended := item.Definition
	extended.Models = append(extended.Models, custom.Model{
		ID: "deepseek-v4.1-pro", Name: "deepseek-v4.1-pro", Kind: generation.KindText,
		Protocol: custom.Chat, Streaming: true, Tools: true,
	})
	if _, err := service.SaveCustomProvider(ctx, id, CustomProviderMutation{Definition: extended, Revision: item.Revision}); err != nil {
		t.Fatal(err)
	}

	// route 的地址变了会触发一次更新；用户自己加的模型必须还在。
	writeDSHProfile(t, home, dshSingleProviderProfile, dshTestCredentials)
	if _, err := service.SyncDSHProviders(ctx); err != nil {
		t.Fatal(err)
	}
	updated := findCustomProvider(t, service, id)
	if updated.Definition.BaseURL != "https://api.kkrich.ltd/v2" {
		t.Fatalf("baseURL = %q", updated.Definition.BaseURL)
	}
	ids := make([]string, 0, len(updated.Definition.Models))
	for _, model := range updated.Definition.Models {
		ids = append(ids, model.ID)
	}
	if !containsStringFold(ids, "deepseek-v4.1-pro") || !containsStringFold(ids, "deepseek-v4.1-flash") {
		t.Fatalf("models = %#v", ids)
	}
}

func TestSyncDSHProvidersAdoptsMatchingLocalProvider(t *testing.T) {
	ctx := context.Background()
	home := t.TempDir()
	writeDSHProfile(t, home, dshTestProfile, dshTestCredentials)
	service := syncSettings(t, home)

	// 同步功能之前用户自己建过这个中转：同一个 baseURL，不同 ID，
	// 模型正是 DSH 那条 route 也声明的那个。
	local := customDefinition()
	local.ID = "lk"
	local.Name = "lk888 手建"
	local.BaseURL = "https://api.lk888.ai/v1"
	local.Models = []custom.Model{{
		ID: "deepseek-v4.1-flash", Name: "deepseek-v4.1-flash", Kind: generation.KindText,
		Protocol: custom.Chat, Streaming: true, Tools: true,
	}}
	key := "local-key"
	if _, err := service.SaveCustomProvider(ctx, "", CustomProviderMutation{Definition: local, APIKey: &key}); err != nil {
		t.Fatal(err)
	}

	result, err := service.SyncDSHProviders(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Adopted) != 1 || result.Adopted[0] != "lk" {
		t.Fatalf("adopted = %#v", result.Adopted)
	}
	if containsStringFold(result.Added, dshProviderID("lk888")) {
		t.Fatalf("must not add a duplicate managed row: %#v", result.Added)
	}
	adopted := findCustomProvider(t, service, "lk")
	if !isDSHManagedProvider(adopted.Definition) {
		t.Fatalf("adopted row should be managed: %#v", adopted.Definition.Extra)
	}
	if dshManagedRoute(adopted.Definition) != "lk888" {
		t.Fatalf("route marker = %q", dshManagedRoute(adopted.Definition))
	}
	if adopted.Definition.Name != "DSH · lk888" || adopted.Definition.BaseURL != "https://api.lk888.ai/v1" {
		t.Fatalf("definition = %#v", adopted.Definition)
	}

	// 认领来的行同样跟 DSH 走：DSH 删掉 route，应用里这一条也消失。
	writeDSHProfile(t, home, dshSingleProviderProfile, dshTestCredentials)
	result, err = service.SyncDSHProviders(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if !containsStringFold(result.Removed, "lk") {
		t.Fatalf("removed = %#v", result.Removed)
	}
	items, err := service.ListCustomProviders(ctx)
	if err != nil {
		t.Fatal(err)
	}
	for _, provider := range items {
		if provider.Definition.ID == "lk" {
			t.Fatalf("adopted row survived its route: %#v", provider.Definition)
		}
	}
}

// TestSyncDSHProvidersAdoptsOverExistingManagedRow covers the ghost that started
// this: DSH sync had already created dsh-lk888, and the user later built the
// same relay by hand again. Only collecting dsh- rows leaves that manual row
// behind forever, so once DSH drops the route the app still lists a relay that
// no longer exists in DSH. The manual row must win and the duplicate must go.
func TestSyncDSHProvidersAdoptsOverExistingManagedRow(t *testing.T) {
	ctx := context.Background()
	home := t.TempDir()
	writeDSHProfile(t, home, dshSingleProviderProfile, dshTestCredentials)
	service := syncSettings(t, home)
	if _, err := service.SyncDSHProviders(ctx); err != nil {
		t.Fatal(err)
	}
	findCustomProvider(t, service, dshProviderID("kkrich"))

	// 用户照着同一个中转又手建了一条，模型正是 route 声明的那个。
	local := customDefinition()
	local.ID = "mykkrich"
	local.Name = "kkrich 手建"
	local.BaseURL = "https://api.kkrich.ltd/v2"
	local.Models = []custom.Model{{
		ID: "deepseek-v4.1-flash", Name: "deepseek-v4.1-flash", Kind: generation.KindText,
		Protocol: custom.Chat, Streaming: true, Tools: true,
	}}
	key := "local-key"
	if _, err := service.SaveCustomProvider(ctx, "", CustomProviderMutation{Definition: local, APIKey: &key}); err != nil {
		t.Fatal(err)
	}

	result, err := service.SyncDSHProviders(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if !containsStringFold(result.Adopted, "mykkrich") {
		t.Fatalf("adopted = %#v", result.Adopted)
	}
	if !containsStringFold(result.Removed, dshProviderID("kkrich")) {
		t.Fatalf("removed = %#v", result.Removed)
	}
	adopted := findCustomProvider(t, service, "mykkrich")
	if dshManagedRoute(adopted.Definition) != "kkrich" {
		t.Fatalf("route marker = %q", dshManagedRoute(adopted.Definition))
	}

	// 再同步一次是幂等的：不会来回认领。
	result, err = service.SyncDSHProviders(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Added)+len(result.Adopted)+len(result.Removed)+len(result.Updated) != 0 {
		t.Fatalf("second sync = %#v", result)
	}

	// DSH 删掉 route，用户那一行也跟着消失，不留幽灵。
	writeDSHProfile(t, home, dshTestProfileLk888Only, dshTestCredentials)
	if _, err := service.SyncDSHProviders(ctx); err != nil {
		t.Fatal(err)
	}
	items, err := service.ListCustomProviders(ctx)
	if err != nil {
		t.Fatal(err)
	}
	for _, provider := range items {
		if provider.Definition.ID == "mykkrich" || provider.Definition.ID == dshProviderID("kkrich") {
			t.Fatalf("stale row survived its route: %#v", provider.Definition)
		}
	}
}

// TestSyncDSHProvidersKeepsManagedRowWithUserModelsWhenAdopting: 改认领会把同步行
// 连用户自己加的模型一起删掉，这时宁可不动并报出来。
func TestSyncDSHProvidersKeepsManagedRowWithUserModelsOnAdopt(t *testing.T) {
	ctx := context.Background()
	home := t.TempDir()
	writeDSHProfile(t, home, dshSingleProviderProfile, dshTestCredentials)
	service := syncSettings(t, home)
	if _, err := service.SyncDSHProviders(ctx); err != nil {
		t.Fatal(err)
	}
	id := dshProviderID("kkrich")
	item := findCustomProvider(t, service, id)
	extended := item.Definition
	extended.Models = append(extended.Models, custom.Model{
		ID: "deepseek-v4.1-pro", Name: "deepseek-v4.1-pro", Kind: generation.KindText,
		Protocol: custom.Chat, Streaming: true, Tools: true,
	})
	if _, err := service.SaveCustomProvider(ctx, id, CustomProviderMutation{Definition: extended, Revision: item.Revision}); err != nil {
		t.Fatal(err)
	}

	local := customDefinition()
	local.ID = "mykkrich"
	local.Name = "kkrich 手建"
	local.BaseURL = "https://api.kkrich.ltd/v2"
	local.Models = []custom.Model{{
		ID: "deepseek-v4.1-flash", Name: "deepseek-v4.1-flash", Kind: generation.KindText,
		Protocol: custom.Chat, Streaming: true, Tools: true,
	}}
	key := "local-key"
	if _, err := service.SaveCustomProvider(ctx, "", CustomProviderMutation{Definition: local, APIKey: &key}); err != nil {
		t.Fatal(err)
	}

	result, err := service.SyncDSHProviders(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Adopted) != 0 || len(result.Removed) != 0 {
		t.Fatalf("result = %#v", result)
	}
	if len(result.Skipped) != 1 || !strings.Contains(result.Skipped[0], id) {
		t.Fatalf("skipped = %#v", result.Skipped)
	}
	managed := findCustomProvider(t, service, id)
	if len(managed.Definition.Models) != 2 {
		t.Fatalf("user model was dropped: %#v", managed.Definition.Models)
	}
	untouched := findCustomProvider(t, service, "mykkrich")
	if isDSHManagedProvider(untouched.Definition) {
		t.Fatalf("manual row must stay manual: %#v", untouched.Definition.Extra)
	}
}

func TestSyncDSHProvidersKeepsManagedRowWhenCredentialDisappears(t *testing.T) {
	ctx := context.Background()
	home := t.TempDir()
	writeDSHProfile(t, home, dshTestProfile, dshTestCredentials)
	service := syncSettings(t, home)
	if _, err := service.SyncDSHProviders(ctx); err != nil {
		t.Fatal(err)
	}

	// DSH 里 route 还在、只是暂时没有 key：不能把这行当「被删掉的 route」删掉。
	writeDSHProfile(t, home, dshTestProfile, "refs:\n  KKRICH_API_KEY: kk-secret\n")
	result, err := service.SyncDSHProviders(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Removed) != 0 {
		t.Fatalf("removed = %#v", result.Removed)
	}
	if !containsStringFold(result.Skipped, "LK888_API_KEY") && !strings.Contains(strings.Join(result.Skipped, " "), "LK888_API_KEY") {
		t.Fatalf("skipped = %#v", result.Skipped)
	}
	findCustomProvider(t, service, dshProviderID("lk888"))
}

func TestSyncDSHProvidersWithoutProfile(t *testing.T) {
	service := syncSettings(t, t.TempDir())
	result, err := service.SyncDSHProviders(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if result.Available {
		t.Fatalf("result = %#v", result)
	}
	if len(result.Added)+len(result.Updated)+len(result.Removed) != 0 {
		t.Fatalf("result = %#v", result)
	}
}

// TestSyncDSHProvidersAgainstInstalledApp runs the real reader against the
// developer's DSH home, but only ever writes to a throwaway database.
func TestSyncDSHProvidersAgainstInstalledApp(t *testing.T) {
	home := strings.TrimSpace(os.Getenv("DSH_HOME_DIR"))
	if home == "" {
		t.Skip("set DSH_HOME_DIR to a ~/.dsh directory to run against the installed DSH app")
	}
	service := syncSettings(t, home)
	result, err := service.SyncDSHProviders(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("available=%v added=%v updated=%v removed=%v skipped=%v", result.Available, result.Added, result.Updated, result.Removed, result.Skipped)
	if !result.Available {
		t.Fatal("no DSH profile found")
	}
	if len(result.Added) == 0 {
		t.Fatal("expected the configured DSH providers to be imported")
	}
}

func TestDSHProviderIDSanitizesRoutes(t *testing.T) {
	cases := map[string]string{
		"kkrich":           "dsh-kkrich",
		"cdn.kittyapi.xyz": "dsh-cdn-kittyapi-xyz",
		"YF.Token6688.Com": "dsh-yf-token6688-com",
		"-weird--route--":  "dsh-weird-route",
		"":                 "dsh-route",
	}
	for input, want := range cases {
		if got := dshProviderID(input); got != want {
			t.Fatalf("dshProviderID(%q) = %q, want %q", input, got, want)
		}
	}
	long := dshProviderID("a" + strings.Repeat("b", 80))
	if len(long) != 64 || !strings.HasPrefix(long, "dsh-a") {
		t.Fatalf("long id = %q (len %d)", long, len(long))
	}
}

func TestDSHDefinitionVisionTracksInput(t *testing.T) {
	route := DSHProviderRoute{
		Route: "x", DisplayName: "X", BaseURL: "https://example.invalid/v1", APIKeyEnv: "X_KEY",
		Models: []DSHProviderModel{
			{ID: "text-only", Input: []string{"text"}},
			{ID: "with-image", Input: []string{"text", "image"}, ContextWindow: 200000},
		},
	}
	definition, reason := dshDefinition(route, map[string]string{"X_KEY": "secret"})
	if reason != "" {
		t.Fatalf("reason = %q", reason)
	}
	if definition.Models[0].Vision || !definition.Models[1].Vision {
		t.Fatalf("vision = %v %v", definition.Models[0].Vision, definition.Models[1].Vision)
	}
	if definition.Models[1].Kind != generation.KindText || definition.Models[1].ContextWindow != 200000 {
		t.Fatalf("model = %#v", definition.Models[1])
	}
	if definition.Models[0].Protocol != custom.Chat {
		t.Fatalf("protocol = %q", definition.Models[0].Protocol)
	}
}
