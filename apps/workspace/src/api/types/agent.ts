// Hand-written frontend API contracts mirrored by the Go agent DTOs.

import type {
	AgentDocumentSelectionEvent,
	DocumentComment,
	DocumentTextRange,
	WorkspaceDocument,
} from "@/api/types/document-tools";

import type { ProjectBrief } from "@/domains/projects/api/projects";

export interface AgentDocumentToolApproval {
	id: string;
	projectId?: string;
	toolName: string;
	documentId?: string;
	title?: string;
	summary?: string;
	status: string;
	request: AgentDocumentToolApprovalRequest;
	decisionPayload?: Record<string, unknown>;
	createdAt: string;
	decidedAt?: string;
}

export interface AgentDocumentToolApprovalRequest {
	id?: string;
	name: string;
	documentId?: string;
	title?: string;
	summary?: string;
}

export interface AgentDocumentToolApprovalDecisionPayload {
	config?: AgentDocumentToolApprovalConfig;
}

export interface AgentDocumentToolApprovalConfig {
	prompt?: string;
	saveSourceMaterial?: boolean;
}

export interface AgentSelectionOption {
	id: string;
	label: string;
	imageUrl?: string;
	description?: string;
}

export interface AgentSelectionDecision {
	optionId?: string;
	customText?: string;
	cancelled?: boolean;
	values?: Record<string, unknown>;
}

export interface AgentSelection {
	id: string;
	projectId?: string;
	sessionId?: string;
	runId?: string;
	kind?: string;
	title: string;
	prompt?: string;
	options: AgentSelectionOption[];
	intent?: AgentGenerationPlanIntent;
	allowCustom: boolean;
	status: string;
	decision?: AgentSelectionDecision;
	createdAt: string;
	decidedAt?: string;
	expiresAt?: string;
}

export interface AgentSelectionDecisionRequest {
	optionId?: string;
	customText?: string;
	cancelled?: boolean;
	values?: Record<string, unknown>;
}

export interface AgentBackend {
	id: string;
	name: string;
	command: string;
	description?: string;
	guideUrl?: string;
	setupHint?: string;
	pathConfigurable?: boolean;
	isBuiltin?: boolean;
}

export interface AgentBackendsPayload {
	backends: AgentBackend[];
	activeId: string;
}

export interface AgentSessionRequest {
	projectId?: string;
	newSession?: boolean;
}

export interface AgentSessionResponse {
	sessionId: string;
}

export interface AgentSessionSummary {
	sessionId: string;
	projectId?: string;
	title?: string;
	lastStatus?: string;
	lastMessage?: string;
	updatedAt?: string;
	running: boolean;
	lifecycle?: "active" | "archived";
}

export interface AgentSessionsResponse {
	sessions: AgentSessionSummary[];
}

export interface AgentSessionStatus {
	sessionId: string;
	running: boolean;
	lastStatus?: string;
	lastMessage?: string;
	pendingPermissions?: AgentACPPermissionRequest[];
}

export interface AgentPermissionDecisionRequest {
	sessionId: string;
	requestId: string;
	optionId?: string;
	cancelled?: boolean;
}

export interface AgentDocumentContext {
	id: string;
	title: string;
	content: string;
	category?: string;
	parentId?: string;
	sortOrder?: number;
	version?: number;
}

export interface AgentChatStateResponse {
	projectId?: string;
	sessionId?: string;
	running?: boolean;
	messages: AgentChatMessageRecord[];
	activity: AgentChatActivityRecord[];
	pendingPermissions?: AgentACPPermissionRequest[];
	lastEventId?: string;
	updatedAt?: string;
}

export interface AgentChatAppendRequest {
	projectId?: string;
	messages: AgentChatMessageRecord[];
}

export interface AgentChatMessageRecord {
	id: string;
	itemId?: string;
	turnId?: string;
	role: string;
	content: string;
	kind?: string;
	phase?: "commentary" | "final_answer";
	title?: string;
	createdAt?: string;
	status?: string;
	metadata?: Record<string, unknown>;
}

export interface AgentChatActivityRecord {
	id: string;
	kind: string;
	label: string;
	detail: string;
	createdAt?: string;
}

export interface AgentConversationRecord {
	runId: string;
	name?: string;
	prompt?: string;
	status: string;
	messages: AgentChatMessageRecord[];
	streamingMessageId?: string;
	children: string[];
	createdAt: string;
	updatedAt: string;
}

export interface AgentRuntimeConfigResponse {
	backendId?: string;
	model?: AgentRuntimeSelectConfig;
	reasoning?: AgentRuntimeSelectConfig;
	permission?: AgentRuntimeSelectConfig;
	speed?: AgentRuntimeSelectConfig;
}

export interface AgentRuntimeSelectConfig {
	configId?: string;
	name?: string;
	source?: string;
	currentValue?: string;
	options: AgentRuntimeSelectOption[];
}

export interface AgentRuntimeSelectOption {
	value: string;
	name: string;
	description?: string;
}

export interface AgentEvent {
	id: string;
	sequence?: number;
	sessionId: string;
	projectId?: string;
	turnId?: string;
	itemId?: string;
	phase?: "commentary" | "final_answer";
	type: string;
	message: string;
	createdAt: string;
	runId?: string;
	delta?: string;
	content?: string;
	acpSessionId?: string;
	acp?: AgentACPEvent;
	documentEdit?: AgentDocumentEditEvent;
	documentSelection?: AgentDocumentSelectionEvent;
	documentProposal?: AgentDocumentProposal;
	documents?: WorkspaceDocument[];
	projectBrief?: ProjectBrief;
	a2ui?: AgentA2UIPayload;
	form?: AgentFormPayload;
}

export interface AgentA2UIPayload {
	version?: string;
	surfaceId?: string;
	messages: unknown;
	intent?: AgentGenerationPlanIntent;
}

export interface AgentFormFieldOption {
	value: string;
	label: string;
	description?: string;
}

export interface AgentFormField {
	id: string;
	label: string;
	type:
		| "select"
		| "toggle"
		| "number"
		| "text"
		| "generation_settings"
		| "generation_params"
		| "images"
		| "prompt_optimization";
	// generation_settings renders the complete image or video form;
	// legacy generation_params keeps historical video cards readable.
	kind?: "image" | "video" | "audio";
	description?: string;
	options?: AgentFormFieldOption[];
	allowCustom?: boolean;
	default?: unknown;
	min?: number;
	max?: number;
	unit?: string;
	required?: boolean;
}

export type AgentGenerationPlanOperation = "create_single" | "create_batch";

export interface AgentGenerationPlanIntent {
	version: number;
	operation: AgentGenerationPlanOperation;
	conversationTitle?: string;
	items: AgentGenerationPlanIntentItem[];
}

export interface AgentGenerationPlanIntentItem {
	id: string;
	kind: "image" | "video";
	prompt: string;
	assetTitle?: string;
	capabilityId?: string;
	sessionId?: string;
	scopeId?: string;
	documentId?: string;
	sectionId?: string;
	documentContext?: AgentGenerationDocumentContext;
	resourceType?: string;
	referenceAssetIds?: string[];
	notificationTarget?: AgentGenerationNotificationTarget;
}

export interface AgentGenerationDocumentContext {
	projectId?: string;
	documentId?: string;
	sectionId?: string;
}

export interface AgentGenerationNotificationTarget {
	kind: string;
	projectId?: string;
	documentId?: string;
	documentTitle?: string;
	section: AgentGenerationNotificationSectionTarget;
}

export interface AgentGenerationNotificationSectionTarget {
	blockId: string;
	documentId: string;
	headingLevel: number;
	headingOccurrence: number;
	headingText: string;
	markdown: string;
	plainText: string;
	prompt: string;
}

export interface AgentFormPayload {
	selectionId: string;
	projectId?: string;
	title: string;
	prompt?: string;
	submitLabel?: string;
	fields: AgentFormField[];
	intent?: AgentGenerationPlanIntent;
}

export interface AgentACPEvent {
	kind: string;
	toolCallId?: string;
	toolKind?: string;
	title?: string;
	status?: string;
	locations?: AgentACPLocation[];
	rawInput?: unknown;
	rawOutput?: unknown;
	content?: AgentACPContentBlock[];
	thought?: string;
	plan?: AgentACPPlanEntry[];
	permissionRequest?: AgentACPPermissionRequest;
	runtimeAlert?: AgentACPRuntimeAlert;
}

export interface AgentACPRuntimeAlert {
	severity?: string;
	title: string;
	message: string;
	reason?: string;
	detail?: string;
}

export interface AgentACPPermissionRequest {
	requestId: string;
	toolCall?: AgentACPToolCallSummary;
	options: AgentACPPermissionOption[];
	createdAt?: string;
}

export interface AgentACPToolCallSummary {
	id?: string;
	title?: string;
	kind?: string;
	status?: string;
}

export interface AgentACPPermissionOption {
	optionId: string;
	kind: string;
	name: string;
}

export interface AgentACPContentBlock {
	type: string;
	text?: string;
	path?: string;
	oldText?: string;
	newText?: string;
	exitCode?: number;
	terminalId?: string;
}

export interface AgentACPLocation {
	path: string;
	line?: number;
}

export interface AgentACPPlanEntry {
	content: string;
	status: string;
	priority?: string;
}

export interface AgentDocumentEditEvent {
	documentId: string;
	streamId?: string;
	title?: string;
	parentId?: string;
	sortOrder?: number;
	mode?: string;
	delta?: string;
	content?: string;
	anchorText?: string;
	blockId?: string;
	op?: string;
	range?: DocumentTextRange;
	summary?: string;
	status?: string;
	updatedAt?: string;
	runId?: string;
	agentTag?: string;
}

export interface AgentDocumentProposal {
	documentId: string;
	title?: string;
	content?: string;
	summary?: string;
}

export interface AgentReference {
	kind: string;
	documentId: string;
	assetId?: string;
	assetKind?: string;
	blockId?: string;
	mimeType?: string;
	title: string;
	category?: string;
	url?: string;
}

export interface AgentMessageRequest {
	sessionId: string;
	projectId?: string;
	prompt: string;
	displayPrompt?: string;
	displayMetadata?: Record<string, unknown>;
	anchorText?: string;
	commentId?: string;
	comments?: DocumentComment[];
	document?: AgentDocumentContext;
	documents?: AgentDocumentContext[];
	references?: AgentReference[];
	selectionText?: string;
	model?: AgentACPConfigSelection;
	reasoning?: AgentACPConfigSelection;
	permission?: AgentACPConfigSelection;
	speed?: AgentACPConfigSelection;
}

export interface AgentFinalResponse {
	message: string;
	proposedDocument: AgentDocumentProposal;
	a2ui?: AgentA2UIPayload;
	form?: AgentFormPayload;
}

export interface AgentMessageResponse {
	accepted: boolean;
}

export interface AgentACPConfigSelection {
	configId?: string;
	source?: string;
	value?: string;
}

/**
 * 等待人工处理的事项类型。
 *
 * 四种都是「agent 停下来等人」，但后果不同：`generation_plan` 点了才花钱，
 * 另外三种不点就跑不下去。`selection` 是所有非生成确认的 agent 表单
 * （`kind: form` 及领域自定义 kind）的统一归类——kind 是开放集合，逐条枚举
 * 会漏掉没记住的那个。
 */
export type AgentAttentionKind =
	| "generation_plan"
	| "selection"
	| "permission_request"
	| "document_tool_approval";

/**
 * 跨项目待确认事项。
 *
 * 与服务端 `internal/service/attention` 的 `Item` 一一对应；`id` 已带类型前缀
 * （如 `generation_plan:xxx`），可直接当列表 key 用。
 */
export interface AgentAttentionItem {
	id: string;
	kind: AgentAttentionKind;
	projectId: string;
	projectName: string;
	title: string;
	detail?: string;
	sessionId?: string;
	requestId?: string;
	itemCount: number;
	createdAt: string;
	/** 该事项所属会话的落库运行状态，如 `paused`、`running`。 */
	sessionState?: string;
	/**
	 * 那次运行已经结束了（重启、失败、取消）。
	 *
	 * 条目还在，但点了也没有会话接单，所以界面必须说明「需要重新发起」，
	 * 而不是让用户以为点一下就能继续。
	 */
	sessionEnded?: boolean;
}
