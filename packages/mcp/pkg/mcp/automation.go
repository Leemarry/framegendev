package mcp

// This file declares the automation run tools exposed to agents. The chain
// itself lives in services/server/internal/service/automation; these types are
// the wire shape only, so an agent can start a run, watch it, and retry the
// failed items without opening the workspace.

// AutomationEntity is one catalog entity the run must produce media for.
type AutomationEntity struct {
	ReferenceSectionIDs []string `json:"referenceSectionIds,omitempty" jsonschema:"该实体出图前必须完成的参考实体 section ID；同人跨年龄必须指向身份基准。"`
	// Category must be character, scene or prop.
	Category string `json:"category" jsonschema:"实体分类：character / scene / prop。"`
	// DocumentID is the catalog document that receives this entity.
	DocumentID string `json:"documentId" jsonschema:"实体所属的册文档 ID。"`
	// SectionID is the stable anchor id; it must already exist in the document.
	SectionID string `json:"sectionId" jsonschema:"实体在册文档里的 section 锚点 ID，必须已存在，不允许猜。"`
	Title     string `json:"title" jsonschema:"实体名称。"`
	Prompt    string `json:"prompt" jsonschema:"该实体的出图/出片提示词。"`
}

// AutomationShot is one storyboard group.
type AutomationShot struct {
	DocumentID string `json:"documentId" jsonschema:"分镜文档 ID。"`
	SectionID  string `json:"sectionId" jsonschema:"分镜组在文档里的 section 锚点 ID。"`
	ShotNumber int    `json:"shotNumber" jsonschema:"镜号，从 1 开始，必须连续。"`
	Title      string `json:"title" jsonschema:"分镜组标题。"`
	Prompt     string `json:"prompt" jsonschema:"该组的视频提示词。"`
	// ReferenceSectionIDs lists the catalog sections this shot references.
	ReferenceSectionIDs []string `json:"referenceSectionIds,omitempty" jsonschema:"该组分镜引用的实体 section 锚点 ID 列表。"`
}

// AutomationMediaSettings is the confirmed generation route for one run.
type AutomationMediaSettings struct {
	RouteID   string         `json:"routeId" jsonschema:"已确认的生成路线 ID。"`
	Provider  string         `json:"provider,omitempty" jsonschema:"提供方标识。"`
	ModelID   string         `json:"modelId,omitempty" jsonschema:"模型 ID。"`
	Model     string         `json:"model,omitempty" jsonschema:"模型名。"`
	FamilyID  string         `json:"familyId,omitempty" jsonschema:"模型族 ID。"`
	VersionID string         `json:"versionId,omitempty" jsonschema:"模型版本 ID。"`
	Params    map[string]any `json:"params,omitempty" jsonschema:"已确认的生成参数。"`
}

// RunAutomationInput starts one production chain run.
type RunAutomationInput struct {
	ProjectID string `json:"projectId,omitempty" jsonschema:"目标项目 ID；留空使用当前项目。"`
	// ScreenplayDocumentID is the screenplay document the chain reads.
	ScreenplayDocumentID string `json:"screenplayDocumentId" jsonschema:"剧本文档 ID。"`
	// Catalog maps category to the catalog document that receives entities.
	Catalog  map[string]string       `json:"catalog" jsonschema:"分类到册文档 ID 的映射，至少包含 character/scene/prop 中被用到的分类。"`
	Entities []AutomationEntity      `json:"entities" jsonschema:"本次要产出媒体的实体清单。"`
	Shots    []AutomationShot        `json:"shots,omitempty" jsonschema:"分镜组清单；只跑前两个阶段时可留空。"`
	Media    AutomationMediaSettings `json:"media" jsonschema:"已确认的生成设置，routeId 必填。"`
	// MaxMediaSubmissions caps provider submissions for this run (cost guard).
	MaxMediaSubmissions int `json:"maxMediaSubmissions,omitempty" jsonschema:"本次运行最多提交多少次媒体生成，默认 50。"`
}

// AutomationRunInput reads one run by id.
type AutomationRunInput struct {
	RunID string `json:"runId" jsonschema:"运行 ID，由 run_automation 返回。"`
}

// AutomationRetryInput retries the failed items of one run.
type AutomationRetryInput struct {
	RunID string `json:"runId" jsonschema:"运行 ID，由 run_automation 返回。"`
}

// AutomationItemOutput is one step inside a stage.
type AutomationItemOutput struct {
	Title    string   `json:"title"`
	Status   string   `json:"status"`
	Attempts int      `json:"attempts,omitempty"`
	AssetIDs []string `json:"assetIds,omitempty"`
	Error    string   `json:"error,omitempty"`
}

// AutomationStageOutput summarises one stage.
type AutomationStageOutput struct {
	Stage     string                 `json:"stage"`
	Succeeded int                    `json:"succeeded"`
	Failed    int                    `json:"failed"`
	Running   int                    `json:"running"`
	Items     []AutomationItemOutput `json:"items,omitempty"`
}

// AutomationRunOutput is the agent-facing view of a run. It carries ids and
// statuses only, never document content.
type AutomationRunOutput struct {
	RunID       string                  `json:"runId"`
	ProjectID   string                  `json:"projectId"`
	Status      string                  `json:"status"`
	Submissions int                     `json:"submissions"`
	Stages      []AutomationStageOutput `json:"stages"`
	Error       string                  `json:"error,omitempty"`
}

// AutomationTools contains the automation tool definitions.
var AutomationTools = struct {
	Run   ToolDefinition
	Get   ToolDefinition
	Retry ToolDefinition
}{
	Run: ToolDefinition{
		Name:  "run_automation",
		Title: "启动自动化流水线",
		Description: "按目标启动一次「抽取实体 → 生成分镜文本 → 按引用依赖出图 → 出片」流水线，立即返回 runId。" +
			"实体的 section 锚点必须已存在，服务会拒绝猜测的锚点；媒体生成需要已确认的 routeId。" +
			"启动后不要原地轮询，回合结束，后续用 get_automation_run 查看进度。",
	},
	Get: ToolDefinition{
		Name:        "get_automation_run",
		Title:       "查看自动化运行",
		Description: "按 runId 读取运行状态、每个阶段的成功/失败数，以及失败项的错误原因。只读。",
		ReadOnly:    true,
	},
	Retry: ToolDefinition{
		Name:        "retry_automation_run",
		Title:       "重试失败的流水线项",
		Description: "只重跑指定 runId 中失败的条目，已成功的条目不会重复提交，避免重复消耗生成额度。",
	},
}
