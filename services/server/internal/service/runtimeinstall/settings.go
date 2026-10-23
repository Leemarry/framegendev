// Package runtimeinstall owns the local runtime installation configuration:
// the install workspace and the download-source catalog used by runtime
// installers. It does not download or start runtimes itself.
package runtimeinstall

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
)

const (
	sourceSettingsSettingKey    = "runtime.source-settings.v3"
	workspaceSettingKey         = "runtime.workspace.path"
	sourceSettingsSchemaVersion = 3
)

// Runtime install configuration errors.
var (
	ErrStoreUnavailable      = errors.New("runtime settings store is unavailable")
	ErrInvalidSourceSettings = errors.New("runtime source settings are invalid")
	ErrSectionNotFound       = errors.New("runtime source section not found")
	ErrProfileNotFound       = errors.New("runtime source profile not found")
	ErrFieldInvalid          = errors.New("runtime source field is invalid")
	ErrWorkspaceLocked       = errors.New("runtime workspace cannot be changed while runtime services are active")
	ErrWorkspacePathInvalid  = errors.New("runtime workspace path is invalid")
)

// AppSettingStore persists non-secret app settings.
type AppSettingStore interface {
	GetAppSetting(key string) (string, bool, error)
	SetAppSetting(key string, value string) error
	ClearAppSetting(key string) error
}

// Activity describes runtime work that must block workspace changes.
type Activity struct {
	InstalledProjects int
	ActiveOperations  int
	ActiveDependents  int
}

// ActivityProvider reports whether runtime services currently use the workspace.
type ActivityProvider interface {
	RuntimeActivity(ctx context.Context) (Activity, error)
}

// SourceOption is one choice for a select field.
type SourceOption struct {
	Value string `json:"value"`
	Label string `json:"label"`
}

// SourceField describes one editable download-source value.
type SourceField struct {
	ID          string         `json:"id"`
	Label       string         `json:"label"`
	Type        string         `json:"type"`
	Required    bool           `json:"required,omitempty"`
	Placeholder string         `json:"placeholder,omitempty"`
	Options     []SourceOption `json:"options,omitempty"`
}

// SourceGroup groups related fields inside one section.
type SourceGroup struct {
	ID     string        `json:"id"`
	Label  string        `json:"label"`
	Fields []SourceField `json:"fields"`
}

// SourceSection is one installable runtime family (ComfyUI, HyperFrames, ...).
type SourceSection struct {
	ID            string                            `json:"id"`
	Label         string                            `json:"label"`
	Groups        []SourceGroup                     `json:"groups"`
	ProfileValues map[string]map[string]interface{} `json:"profileValues"`
}

// SourceProfile is one download-source profile (domestic mirror or official).
type SourceProfile struct {
	ID    string `json:"id"`
	Label string `json:"label"`
}

// SourceSettings is the versioned payload consumed by the settings panel.
type SourceSettings struct {
	SchemaVersion    int             `json:"schemaVersion"`
	ActiveProfile    string          `json:"activeProfile"`
	OfficialFallback bool            `json:"officialFallback"`
	Profiles         []SourceProfile `json:"profiles"`
	Sections         []SourceSection `json:"sections"`
}

// WorkspaceSettings describes the current install location and whether it can change.
type WorkspaceSettings struct {
	Path            string `json:"path"`
	Custom          bool   `json:"custom"`
	CanChange       bool   `json:"canChange"`
	BlockReason     string `json:"blockReason,omitempty"`
	BlockReasonCode string `json:"blockReasonCode,omitempty"`
}

// Service owns runtime install configuration reads and writes.
type Service struct {
	mu                   sync.Mutex
	store                AppSettingStore
	defaultWorkspacePath string
	activity             ActivityProvider
}

// NewService returns a runtime install settings service.
func NewService(store AppSettingStore, defaultWorkspacePath string) *Service {
	defaultWorkspacePath = strings.TrimSpace(defaultWorkspacePath)
	if defaultWorkspacePath == "" {
		defaultWorkspacePath = filepath.Join(".mediago-drama", "runtime")
	}
	if absolute, err := filepath.Abs(defaultWorkspacePath); err == nil {
		defaultWorkspacePath = absolute
	}
	return &Service{store: store, defaultWorkspacePath: filepath.Clean(defaultWorkspacePath)}
}

// SetActivityProvider installs the runtime activity source used for workspace locking.
func (service *Service) SetActivityProvider(provider ActivityProvider) {
	service.mu.Lock()
	defer service.mu.Unlock()
	service.activity = provider
}

// DefaultWorkspacePath returns the built-in install location.
func (service *Service) DefaultWorkspacePath() string {
	if service == nil {
		return ""
	}
	return service.defaultWorkspacePath
}

// GetSourceSettings returns the persisted download-source catalog.
func (service *Service) GetSourceSettings(ctx context.Context) (SourceSettings, error) {
	_ = ctx
	service.mu.Lock()
	defer service.mu.Unlock()
	return service.loadSourceSettingsLocked()
}

// SaveSourceSection validates and stores one section/profile value set.
func (service *Service) SaveSourceSection(
	ctx context.Context,
	sectionID string,
	profileID string,
	values map[string]interface{},
) (SourceSection, error) {
	_ = ctx
	service.mu.Lock()
	defer service.mu.Unlock()

	settings, err := service.loadSourceSettingsLocked()
	if err != nil {
		return SourceSection{}, err
	}
	sectionIndex := -1
	for index := range settings.Sections {
		if settings.Sections[index].ID == strings.TrimSpace(sectionID) {
			sectionIndex = index
			break
		}
	}
	if sectionIndex < 0 {
		return SourceSection{}, ErrSectionNotFound
	}
	profileID = strings.TrimSpace(profileID)
	if !hasProfile(settings.Profiles, profileID) {
		return SourceSection{}, ErrProfileNotFound
	}
	if values == nil {
		values = map[string]interface{}{}
	}

	section := &settings.Sections[sectionIndex]
	knownFields := sectionFields(section)
	for fieldID := range values {
		if _, ok := knownFields[fieldID]; !ok {
			return SourceSection{}, fmt.Errorf("%w: unknown field %q", ErrFieldInvalid, fieldID)
		}
	}
	existing := section.ProfileValues[profileID]
	normalized := make(map[string]interface{}, len(knownFields))
	for fieldID, field := range knownFields {
		value, ok := values[fieldID]
		if !ok {
			value = existing[fieldID]
		}
		normalizedValue, err := normalizeFieldValue(field, value)
		if err != nil {
			return SourceSection{}, fmt.Errorf("%w: %s: %v", ErrFieldInvalid, fieldID, err)
		}
		normalized[fieldID] = normalizedValue
	}
	if section.ProfileValues == nil {
		section.ProfileValues = map[string]map[string]interface{}{}
	}
	section.ProfileValues[profileID] = normalized

	if err := service.saveSourceSettingsLocked(settings); err != nil {
		return SourceSection{}, err
	}
	return cloneSection(*section), nil
}

// SetActiveProfile switches the download-source profile.
func (service *Service) SetActiveProfile(ctx context.Context, profileID string) (SourceSettings, error) {
	_ = ctx
	service.mu.Lock()
	defer service.mu.Unlock()

	settings, err := service.loadSourceSettingsLocked()
	if err != nil {
		return SourceSettings{}, err
	}
	profileID = strings.TrimSpace(profileID)
	if !hasProfile(settings.Profiles, profileID) {
		return SourceSettings{}, ErrProfileNotFound
	}
	settings.ActiveProfile = profileID
	if err := service.saveSourceSettingsLocked(settings); err != nil {
		return SourceSettings{}, err
	}
	return cloneSourceSettings(settings), nil
}

// SetOfficialFallback enables or disables the official fallback.
func (service *Service) SetOfficialFallback(ctx context.Context, enabled bool) (SourceSettings, error) {
	_ = ctx
	service.mu.Lock()
	defer service.mu.Unlock()

	settings, err := service.loadSourceSettingsLocked()
	if err != nil {
		return SourceSettings{}, err
	}
	settings.OfficialFallback = enabled
	if err := service.saveSourceSettingsLocked(settings); err != nil {
		return SourceSettings{}, err
	}
	return cloneSourceSettings(settings), nil
}

// ResetSourceSettings restores the built-in download-source catalog.
func (service *Service) ResetSourceSettings(ctx context.Context) (SourceSettings, error) {
	_ = ctx
	service.mu.Lock()
	defer service.mu.Unlock()

	if service.store == nil {
		return SourceSettings{}, ErrStoreUnavailable
	}
	if err := service.store.ClearAppSetting(sourceSettingsSettingKey); err != nil {
		return SourceSettings{}, fmt.Errorf("clearing runtime source settings: %w", err)
	}
	return defaultSourceSettings(), nil
}

// GetWorkspace returns the active install location and its change availability.
func (service *Service) GetWorkspace(ctx context.Context) (WorkspaceSettings, error) {
	service.mu.Lock()
	defer service.mu.Unlock()
	return service.workspaceSettingsLocked(ctx)
}

// SetWorkspace stores a custom install location after validating it.
func (service *Service) SetWorkspace(ctx context.Context, path string) (WorkspaceSettings, error) {
	service.mu.Lock()
	defer service.mu.Unlock()

	current, err := service.workspaceSettingsLocked(ctx)
	if err != nil {
		return WorkspaceSettings{}, err
	}
	if !current.CanChange {
		return WorkspaceSettings{}, fmt.Errorf("%w: %s", ErrWorkspaceLocked, current.BlockReason)
	}
	absolute, err := normalizeWorkspacePath(path)
	if err != nil {
		return WorkspaceSettings{}, err
	}
	if service.store == nil {
		return WorkspaceSettings{}, ErrStoreUnavailable
	}
	if absolute == service.defaultWorkspacePath {
		if err := service.store.ClearAppSetting(workspaceSettingKey); err != nil {
			return WorkspaceSettings{}, fmt.Errorf("clearing runtime workspace setting: %w", err)
		}
	} else if err := service.store.SetAppSetting(workspaceSettingKey, absolute); err != nil {
		return WorkspaceSettings{}, fmt.Errorf("saving runtime workspace setting: %w", err)
	}
	return service.workspaceSettingsLocked(ctx)
}

// ResetWorkspace restores the default install location.
func (service *Service) ResetWorkspace(ctx context.Context) (WorkspaceSettings, error) {
	service.mu.Lock()
	defer service.mu.Unlock()

	current, err := service.workspaceSettingsLocked(ctx)
	if err != nil {
		return WorkspaceSettings{}, err
	}
	if !current.CanChange {
		return WorkspaceSettings{}, fmt.Errorf("%w: %s", ErrWorkspaceLocked, current.BlockReason)
	}
	if service.store == nil {
		return WorkspaceSettings{}, ErrStoreUnavailable
	}
	if err := service.store.ClearAppSetting(workspaceSettingKey); err != nil {
		return WorkspaceSettings{}, fmt.Errorf("resetting runtime workspace setting: %w", err)
	}
	return service.workspaceSettingsLocked(ctx)
}

func (service *Service) workspaceSettingsLocked(ctx context.Context) (WorkspaceSettings, error) {
	if service.store == nil {
		return WorkspaceSettings{}, ErrStoreUnavailable
	}
	path := service.defaultWorkspacePath
	custom := false
	saved, ok, err := service.store.GetAppSetting(workspaceSettingKey)
	if err != nil {
		return WorkspaceSettings{}, fmt.Errorf("reading runtime workspace setting: %w", err)
	}
	if ok && strings.TrimSpace(saved) != "" {
		path = filepath.Clean(strings.TrimSpace(saved))
		custom = path != service.defaultWorkspacePath
	}
	settings := WorkspaceSettings{Path: path, Custom: custom, CanChange: true}
	if service.activity == nil {
		return settings, nil
	}
	activity, err := service.activity.RuntimeActivity(ctx)
	if err != nil {
		return WorkspaceSettings{}, fmt.Errorf("reading runtime activity: %w", err)
	}
	switch {
	case activity.ActiveOperations > 0:
		settings.CanChange = false
		settings.BlockReasonCode = "runtime_operation_active"
		settings.BlockReason = "安装位置正在使用中，状态会自动刷新。"
	case activity.ActiveDependents > 0:
		settings.CanChange = false
		settings.BlockReasonCode = "runtime_dependents_active"
		settings.BlockReason = "生成或登录任务正在使用安装位置，状态会自动刷新。"
	case activity.InstalledProjects > 0:
		settings.CanChange = false
		settings.BlockReasonCode = "runtime_projects_installed"
		settings.BlockReason = "已有本地生成服务，请先卸载后再更改安装位置"
	}
	return settings, nil
}

func (service *Service) loadSourceSettingsLocked() (SourceSettings, error) {
	if service.store == nil {
		return SourceSettings{}, ErrStoreUnavailable
	}
	raw, ok, err := service.store.GetAppSetting(sourceSettingsSettingKey)
	if err != nil {
		return SourceSettings{}, fmt.Errorf("reading runtime source settings: %w", err)
	}
	if !ok || strings.TrimSpace(raw) == "" {
		return defaultSourceSettings(), nil
	}
	var settings SourceSettings
	if err := json.Unmarshal([]byte(raw), &settings); err != nil {
		return SourceSettings{}, fmt.Errorf("%w: %v", ErrInvalidSourceSettings, err)
	}
	if err := validateSourceSettings(settings); err != nil {
		return SourceSettings{}, err
	}
	return cloneSourceSettings(settings), nil
}

func (service *Service) saveSourceSettingsLocked(settings SourceSettings) error {
	if service.store == nil {
		return ErrStoreUnavailable
	}
	if err := validateSourceSettings(settings); err != nil {
		return err
	}
	payload, err := json.Marshal(settings)
	if err != nil {
		return fmt.Errorf("encoding runtime source settings: %w", err)
	}
	if err := service.store.SetAppSetting(sourceSettingsSettingKey, string(payload)); err != nil {
		return fmt.Errorf("saving runtime source settings: %w", err)
	}
	return nil
}

func validateSourceSettings(settings SourceSettings) error {
	if settings.SchemaVersion != sourceSettingsSchemaVersion {
		return fmt.Errorf("%w: schema version %d is not supported", ErrInvalidSourceSettings, settings.SchemaVersion)
	}
	if len(settings.Profiles) == 0 {
		return fmt.Errorf("%w: profiles are empty", ErrInvalidSourceSettings)
	}
	if !hasProfile(settings.Profiles, settings.ActiveProfile) {
		return fmt.Errorf("%w: active profile %q is unknown", ErrInvalidSourceSettings, settings.ActiveProfile)
	}
	if len(settings.Sections) == 0 {
		return fmt.Errorf("%w: sections are empty", ErrInvalidSourceSettings)
	}
	seenSections := map[string]struct{}{}
	for _, section := range settings.Sections {
		if strings.TrimSpace(section.ID) == "" {
			return fmt.Errorf("%w: section id is empty", ErrInvalidSourceSettings)
		}
		if _, exists := seenSections[section.ID]; exists {
			return fmt.Errorf("%w: duplicate section %q", ErrInvalidSourceSettings, section.ID)
		}
		seenSections[section.ID] = struct{}{}
		fields := sectionFields(&section)
		if len(fields) == 0 {
			return fmt.Errorf("%w: section %q has no fields", ErrInvalidSourceSettings, section.ID)
		}
		for _, profile := range settings.Profiles {
			values, ok := section.ProfileValues[profile.ID]
			if !ok {
				return fmt.Errorf("%w: section %q is missing profile %q", ErrInvalidSourceSettings, section.ID, profile.ID)
			}
			for fieldID, field := range fields {
				value, ok := values[fieldID]
				if !ok {
					return fmt.Errorf("%w: section %q profile %q is missing field %q", ErrInvalidSourceSettings, section.ID, profile.ID, fieldID)
				}
				if _, err := normalizeFieldValue(field, value); err != nil {
					return fmt.Errorf("%w: section %q profile %q field %q: %v", ErrInvalidSourceSettings, section.ID, profile.ID, fieldID, err)
				}
			}
		}
	}
	return nil
}

func normalizeWorkspacePath(value string) (string, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return "", fmt.Errorf("%w: path is empty", ErrWorkspacePathInvalid)
	}
	absolute, err := filepath.Abs(value)
	if err != nil {
		return "", fmt.Errorf("%w: %v", ErrWorkspacePathInvalid, err)
	}
	absolute = filepath.Clean(absolute)
	if info, err := os.Stat(absolute); err == nil {
		if !info.IsDir() {
			return "", fmt.Errorf("%w: %s is not a directory", ErrWorkspacePathInvalid, absolute)
		}
	} else if !os.IsNotExist(err) {
		return "", fmt.Errorf("%w: %v", ErrWorkspacePathInvalid, err)
	}
	if err := os.MkdirAll(absolute, 0o755); err != nil {
		return "", fmt.Errorf("%w: creating %s: %v", ErrWorkspacePathInvalid, absolute, err)
	}
	probe, err := os.CreateTemp(absolute, ".mediago-write-test-*")
	if err != nil {
		return "", fmt.Errorf("%w: %s is not writable: %v", ErrWorkspacePathInvalid, absolute, err)
	}
	probeName := probe.Name()
	if err := probe.Close(); err != nil {
		return "", fmt.Errorf("%w: %s is not writable: %v", ErrWorkspacePathInvalid, absolute, err)
	}
	if err := os.Remove(probeName); err != nil {
		return "", fmt.Errorf("%w: cleaning write probe: %v", ErrWorkspacePathInvalid, err)
	}
	return absolute, nil
}

func sectionFields(section *SourceSection) map[string]SourceField {
	fields := map[string]SourceField{}
	for _, group := range section.Groups {
		for _, field := range group.Fields {
			fields[field.ID] = field
		}
	}
	return fields
}

func hasProfile(profiles []SourceProfile, profileID string) bool {
	profileID = strings.TrimSpace(profileID)
	for _, profile := range profiles {
		if profile.ID == profileID {
			return true
		}
	}
	return false
}

func normalizeFieldValue(field SourceField, value interface{}) (interface{}, error) {
	switch field.Type {
	case "url-list":
		values, err := stringSlice(value)
		if err != nil {
			return nil, err
		}
		if field.Required && len(values) == 0 {
			return nil, errors.New("at least one address is required")
		}
		return values, nil
	case "text", "readonly":
		text, ok := value.(string)
		if !ok {
			return nil, errors.New("value must be a string")
		}
		text = strings.TrimSpace(text)
		if field.Required && text == "" {
			return nil, errors.New("value is required")
		}
		return text, nil
	case "select":
		text, ok := value.(string)
		if !ok {
			return nil, errors.New("value must be a string")
		}
		for _, option := range field.Options {
			if option.Value == text {
				return text, nil
			}
		}
		return nil, fmt.Errorf("unknown option %q", text)
	case "switch":
		enabled, ok := value.(bool)
		if !ok {
			return nil, errors.New("value must be a boolean")
		}
		return enabled, nil
	default:
		return nil, fmt.Errorf("unsupported field type %q", field.Type)
	}
}

func stringSlice(value interface{}) ([]string, error) {
	switch typed := value.(type) {
	case nil:
		return []string{}, nil
	case []string:
		return compactStrings(typed), nil
	case []interface{}:
		values := make([]string, 0, len(typed))
		for _, item := range typed {
			text, ok := item.(string)
			if !ok {
				return nil, errors.New("address entries must be strings")
			}
			values = append(values, text)
		}
		return compactStrings(values), nil
	default:
		return nil, errors.New("value must be a list of addresses")
	}
}

func compactStrings(values []string) []string {
	compacted := make([]string, 0, len(values))
	for _, value := range values {
		if value = strings.TrimSpace(value); value != "" {
			compacted = append(compacted, value)
		}
	}
	return compacted
}

func cloneSourceSettings(settings SourceSettings) SourceSettings {
	cloned := SourceSettings{
		SchemaVersion:    settings.SchemaVersion,
		ActiveProfile:    settings.ActiveProfile,
		OfficialFallback: settings.OfficialFallback,
		Profiles:         append([]SourceProfile(nil), settings.Profiles...),
		Sections:         make([]SourceSection, 0, len(settings.Sections)),
	}
	for _, section := range settings.Sections {
		cloned.Sections = append(cloned.Sections, cloneSection(section))
	}
	return cloned
}

func cloneSection(section SourceSection) SourceSection {
	cloned := SourceSection{
		ID:            section.ID,
		Label:         section.Label,
		Groups:        make([]SourceGroup, 0, len(section.Groups)),
		ProfileValues: make(map[string]map[string]interface{}, len(section.ProfileValues)),
	}
	for _, group := range section.Groups {
		clonedGroup := SourceGroup{
			ID:     group.ID,
			Label:  group.Label,
			Fields: append([]SourceField(nil), group.Fields...),
		}
		cloned.Groups = append(cloned.Groups, clonedGroup)
	}
	for profileID, values := range section.ProfileValues {
		clonedValues := make(map[string]interface{}, len(values))
		for fieldID, value := range values {
			switch typed := value.(type) {
			case []string:
				clonedValues[fieldID] = append([]string(nil), typed...)
			case []interface{}:
				clonedValues[fieldID] = stringSliceOrValue(typed)
			default:
				clonedValues[fieldID] = value
			}
		}
		cloned.ProfileValues[profileID] = clonedValues
	}
	return cloned
}

func stringSliceOrValue(values []interface{}) interface{} {
	converted := make([]string, 0, len(values))
	for _, value := range values {
		text, ok := value.(string)
		if !ok {
			return values
		}
		converted = append(converted, text)
	}
	return converted
}

func defaultSourceSettings() SourceSettings {
	profiles := []SourceProfile{
		{ID: "cn", Label: "国内镜像"},
		{ID: "official", Label: "官方源"},
	}
	sections := []SourceSection{
		newSection("comfyui", "ComfyUI", []SourceGroup{
			{ID: "source", Label: "源码", Fields: []SourceField{
				urlListField("repositoryUrls", "ComfyUI 源码地址", true),
			}},
			{ID: "python", Label: "Python 环境", Fields: []SourceField{
				urlListField("pythonDownloadUrls", "Python 下载地址", false),
				urlListField("uvDownloadUrls", "uv 下载地址", false),
				urlListField("pythonIndexUrls", "Python 包索引", false),
				urlListField("gitInstallerDownloadUrls", "Git 安装器下载地址", false),
				urlListField("gitPackageDownloadUrls", "Git 软件包下载地址", false),
				urlListField("miseDownloadUrls", "mise 下载地址", false),
				urlListField("miseGithubProxyUrls", "mise 工具下载代理", false),
			}},
		}, map[string]map[string]interface{}{
			"cn": {
				"repositoryUrls":           []string{"https://github.com/comfyanonymous/ComfyUI.git"},
				"pythonDownloadUrls":       []string{"https://github.com/astral-sh/python-build-standalone/releases/download"},
				"uvDownloadUrls":           []string{"https://github.com/astral-sh/uv/releases/download"},
				"pythonIndexUrls":          []string{"https://pypi.tuna.tsinghua.edu.cn/simple"},
				"gitInstallerDownloadUrls": []string{"https://github.com/git-for-windows/git/releases/download"},
				"gitPackageDownloadUrls":   []string{"https://github.com/git-for-windows/git/releases/download"},
				"miseDownloadUrls":         []string{"https://github.com/jdx/mise/releases/download"},
				"miseGithubProxyUrls":      []string{"https://ghfast.top/https://github.com"},
			},
			"official": {
				"repositoryUrls":           []string{"https://github.com/comfyanonymous/ComfyUI.git"},
				"pythonDownloadUrls":       []string{"https://github.com/astral-sh/python-build-standalone/releases/download"},
				"uvDownloadUrls":           []string{"https://github.com/astral-sh/uv/releases/download"},
				"pythonIndexUrls":          []string{"https://pypi.org/simple"},
				"gitInstallerDownloadUrls": []string{"https://github.com/git-for-windows/git/releases/download"},
				"gitPackageDownloadUrls":   []string{"https://github.com/git-for-windows/git/releases/download"},
				"miseDownloadUrls":         []string{"https://github.com/jdx/mise/releases/download"},
				"miseGithubProxyUrls":      []string{},
			},
		}),
		newSection("hyperframes", "HyperFrames", []SourceGroup{
			{ID: "node", Label: "Node.js 环境", Fields: []SourceField{
				urlListField("nodeDownloadUrls", "Node.js 下载地址", false),
				urlListField("npmRegistryUrls", "npm Registry", false),
			}},
			{ID: "media", Label: "媒体环境", Fields: []SourceField{
				urlListField("ffmpegChannelUrls", "FFmpeg Conda Channel", false),
				urlListField("chromiumDownloadUrls", "Chromium 下载地址", false),
			}},
		}, map[string]map[string]interface{}{
			"cn": {
				"nodeDownloadUrls":     []string{"https://npmmirror.com/mirrors/node"},
				"npmRegistryUrls":      []string{"https://registry.npmmirror.com"},
				"ffmpegChannelUrls":    []string{"https://mirrors.tuna.tsinghua.edu.cn/anaconda/cloud/conda-forge"},
				"chromiumDownloadUrls": []string{"https://registry.npmmirror.com/-/binary/chromium-browser-snapshots"},
			},
			"official": {
				"nodeDownloadUrls":     []string{"https://nodejs.org/dist"},
				"npmRegistryUrls":      []string{"https://registry.npmjs.org"},
				"ffmpegChannelUrls":    []string{"https://conda.anaconda.org/conda-forge"},
				"chromiumDownloadUrls": []string{"https://storage.googleapis.com/chromium-browser-snapshots"},
			},
		}),
		newSection("playwright-mcp", "Playwright MCP", []SourceGroup{
			{ID: "node", Label: "Node.js 环境", Fields: []SourceField{
				urlListField("nodeDownloadUrls", "Node.js 下载地址", false),
				urlListField("npmRegistryUrls", "npm Registry", false),
			}},
			{ID: "browser", Label: "浏览器环境", Fields: []SourceField{
				urlListField("chromiumDownloadUrls", "Chromium 下载地址", false),
			}},
		}, map[string]map[string]interface{}{
			"cn": {
				"nodeDownloadUrls":     []string{"https://npmmirror.com/mirrors/node"},
				"npmRegistryUrls":      []string{"https://registry.npmmirror.com"},
				"chromiumDownloadUrls": []string{"https://registry.npmmirror.com/-/binary/chromium-browser-snapshots"},
			},
			"official": {
				"nodeDownloadUrls":     []string{"https://nodejs.org/dist"},
				"npmRegistryUrls":      []string{"https://registry.npmjs.org"},
				"chromiumDownloadUrls": []string{"https://storage.googleapis.com/chromium-browser-snapshots"},
			},
		}),
		newSection("runtime", "Runtime", []SourceGroup{
			{ID: "runtime", Label: "Runtime 引擎", Fields: []SourceField{
				urlListField("processComposeDownloadUrls", "process-compose 下载地址", false),
			}},
		}, map[string]map[string]interface{}{
			"cn": {
				"processComposeDownloadUrls": []string{"https://github.com/F1bonacc1/process-compose/releases/download"},
			},
			"official": {
				"processComposeDownloadUrls": []string{"https://github.com/F1bonacc1/process-compose/releases/download"},
			},
		}),
	}
	return SourceSettings{
		SchemaVersion:    sourceSettingsSchemaVersion,
		ActiveProfile:    "cn",
		OfficialFallback: true,
		Profiles:         profiles,
		Sections:         sections,
	}
}

func newSection(id string, label string, groups []SourceGroup, profileValues map[string]map[string]interface{}) SourceSection {
	section := SourceSection{
		ID:            id,
		Label:         label,
		Groups:        groups,
		ProfileValues: profileValues,
	}
	fields := sectionFields(&section)
	for profileID, values := range section.ProfileValues {
		for fieldID, field := range fields {
			if _, ok := values[fieldID]; !ok {
				values[fieldID] = zeroFieldValue(field)
			}
		}
		section.ProfileValues[profileID] = values
	}
	return section
}

func zeroFieldValue(field SourceField) interface{} {
	switch field.Type {
	case "url-list":
		return []string{}
	case "switch":
		return false
	default:
		return ""
	}
}

func urlListField(id string, label string, required bool) SourceField {
	return SourceField{
		ID:          id,
		Label:       label,
		Type:        "url-list",
		Required:    required,
		Placeholder: "https://",
	}
}
