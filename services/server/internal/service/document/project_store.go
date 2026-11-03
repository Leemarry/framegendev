package document

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	mediamcp "github.com/mediago-dev/mediago-drama/packages/mcp/pkg/mcp"
	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	"github.com/mediago-dev/mediago-drama/services/server/internal/platform/timestamp"
	"github.com/mediago-dev/mediago-drama/services/server/internal/repository"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/shared"
)

const persistedProjectCategory = "agent"

var (
	ErrProjectArchivedOperationConflict = errors.New("project is archived")
	ErrProjectTrashOperationConflict    = errors.New("project is in trash")
	ErrProjectNotInTrash                = errors.New("project is not in trash")
	ErrProjectNameRequired              = errors.New("project name is required")
	// ErrProjectFilesInUse reports that the project directory could not be moved
	// because a file inside it is still open, typically an agent session log.
	ErrProjectFilesInUse = errors.New("project files are in use")
)

func (store *Service) listProjects() (workspaceProjectsResponse, error) {
	return store.listProjectsByStatus(repository.ProjectStatusActive)
}

func (store *Service) listProjectsByStatus(status string) (workspaceProjectsResponse, error) {
	if store.initErr != nil {
		return workspaceProjectsResponse{}, store.initErr
	}

	store.mu.Lock()
	defer store.mu.Unlock()

	projects, err := store.loadProjectsUnlocked(status)
	if err != nil {
		return workspaceProjectsResponse{}, err
	}

	return workspaceProjectsResponse{
		WorkspaceDir: store.dir,
		DatabasePath: store.databasePath(),
		Projects:     projects,
	}, nil
}

// ListProjects returns workspace project metadata for HTTP handlers.
func (store *Service) ListProjects() (workspaceProjectsResponse, error) {
	return store.listProjects()
}

// ListProjectsByStatus returns workspace project metadata filtered by lifecycle status.
func (store *Service) ListProjectsByStatus(status string) (workspaceProjectsResponse, error) {
	return store.listProjectsByStatus(status)
}

// ListRegisteredProjectStorageRoots returns project paths without repairing project layouts.
func (store *Service) ListRegisteredProjectStorageRoots() ([]ProjectStorageRoot, error) {
	if store.initErr != nil {
		return nil, store.initErr
	}
	models, err := store.workspace.ListProjectsByStatus(repository.ProjectStatusAll)
	if err != nil {
		return nil, fmt.Errorf("reading registered project storage roots: %w", err)
	}
	projects := WorkspaceProjectRecordsFromModels(models)
	roots := make([]ProjectStorageRoot, 0, len(projects))
	for _, project := range projects {
		path := project.ProjectDir
		if project.Status == repository.ProjectStatusTrashed && strings.TrimSpace(project.TrashProjectDir) != "" {
			path = project.TrashProjectDir
		}
		roots = append(roots, ProjectStorageRoot{ID: project.ID, Path: path, Status: project.Status})
	}
	return roots, nil
}

func (store *Service) createProject(id string, request createWorkspaceProjectRequest) (workspaceProjectRecord, error) {
	if store.initErr != nil {
		return workspaceProjectRecord{}, store.initErr
	}

	store.mu.Lock()
	defer store.mu.Unlock()

	id = domain.CleanProjectID(id)
	if id == "" {
		id = fmt.Sprintf("project-%d", time.Now().UnixNano())
	}
	name := strings.TrimSpace(request.Name)
	projectDir := strings.TrimSpace(request.ProjectDir)
	if projectDir == "" {
		projectDir = defaultProjectDir(store.dir, id)
	} else {
		var err error
		projectDir, err = cleanExistingProjectDir(projectDir)
		if err != nil {
			return workspaceProjectRecord{}, err
		}
	}
	if name == "" {
		name = fallbackProjectNameFromDir(projectDir)
	}
	relativeDir := shared.DisplayProjectDir(store.dir, projectDir)
	now := timestamp.NowRFC3339Nano()
	project := workspaceProjectRecord{
		ID:            id,
		Name:          name,
		Description:   strings.TrimSpace(request.Description),
		ProjectDir:    projectDir,
		RelativeDir:   relativeDir,
		DocumentCount: 0,
		CreatedAt:     now,
		UpdatedAt:     now,
	}

	if err := store.ensureProjectLayout(project); err != nil {
		return workspaceProjectRecord{}, err
	}
	if err := store.insertProjectUnlocked(project); err != nil {
		return workspaceProjectRecord{}, err
	}

	initialState := workspaceStateRequest{
		Documents:    []mediamcp.WorkspaceDocument{},
		OperationLog: []documentOperationLogRecord{},
	}
	if _, err := store.saveUnlocked(id, initialState); err != nil {
		return workspaceProjectRecord{}, err
	}

	return project, nil
}

// CreateProject creates a workspace project for HTTP handlers.
func (store *Service) CreateProject(id string, request createWorkspaceProjectRequest) (workspaceProjectRecord, error) {
	return store.createProject(id, request)
}

func (store *Service) updateProject(projectID string, request updateWorkspaceProjectRequest) (workspaceProjectRecord, bool, error) {
	if store.initErr != nil {
		return workspaceProjectRecord{}, false, store.initErr
	}

	store.mu.Lock()
	defer store.mu.Unlock()

	projectID = domain.CleanProjectID(projectID)
	if projectID == "" {
		return workspaceProjectRecord{}, false, fmt.Errorf("projectId is required")
	}
	name := strings.TrimSpace(request.Name)
	if name == "" {
		return workspaceProjectRecord{}, false, ErrProjectNameRequired
	}

	model, err := store.workspace.GetProject(projectID)
	if err != nil {
		if repository.IsRecordNotFound(err) {
			return workspaceProjectRecord{}, false, nil
		}
		return workspaceProjectRecord{}, false, fmt.Errorf("reading project %s: %w", projectID, err)
	}
	projects := WorkspaceProjectRecordsFromModels([]workspaceProjectModel{model})
	if len(projects) == 0 {
		return workspaceProjectRecord{}, false, nil
	}
	project := projects[0]
	if project.Status == repository.ProjectStatusTrashed {
		return workspaceProjectRecord{}, false, ErrProjectTrashOperationConflict
	}

	if project.Name != name {
		updated, err := store.workspace.UpdateProjectName(projectID, name, timestamp.NowRFC3339Nano())
		if err != nil {
			return workspaceProjectRecord{}, false, fmt.Errorf("renaming project %s: %w", projectID, err)
		}
		if !updated {
			return workspaceProjectRecord{}, false, nil
		}
		model, err = store.workspace.GetProject(projectID)
		if err != nil {
			return workspaceProjectRecord{}, false, fmt.Errorf("reading renamed project %s: %w", projectID, err)
		}
		projects = WorkspaceProjectRecordsFromModels([]workspaceProjectModel{model})
		if len(projects) == 0 {
			return workspaceProjectRecord{}, false, nil
		}
		project = projects[0]
	}

	if err := store.ensureProjectLayout(project); err != nil {
		return workspaceProjectRecord{}, false, err
	}
	return project, true, nil
}

// UpdateProject updates mutable workspace project metadata.
func (store *Service) UpdateProject(projectID string, request updateWorkspaceProjectRequest) (workspaceProjectRecord, bool, error) {
	return store.updateProject(projectID, request)
}

// releaseProjectAgentSessions stops the project's agent work and closes the
// per-session transcripts it keeps warm. The hook is optional; without it the
// move relies on nothing else holding the directory.
func (store *Service) releaseProjectAgentSessions(projectID string) {
	if store == nil || store.projectSessionReleaser == nil {
		return
	}
	projectID = domain.CleanProjectID(projectID)
	if projectID == "" {
		return
	}
	store.projectSessionReleaser(projectID)
}

// moveProjectDirToTrashWithRetry gives a just-cancelled agent runtime time to
// let go. Cancelling a run terminates its ACP child asynchronously, so the
// handle on the session log can outlive the cancel call by a moment; the move
// itself is safe to repeat (it restores the source before returning an error).
func moveProjectDirToTrashWithRetry(
	workspaceDir string,
	projectDir string,
	projectID string,
	projectName string,
	now string,
) (string, error) {
	const attempts = 3
	delay := 150 * time.Millisecond
	var lastErr error
	for attempt := 0; attempt < attempts; attempt++ {
		moved, err := moveProjectDirToTrash(workspaceDir, projectDir, projectID, projectName, now)
		if err == nil {
			return moved, nil
		}
		lastErr = err
		if !errors.Is(err, ErrProjectFilesInUse) || attempt == attempts-1 {
			break
		}
		time.Sleep(delay)
		delay *= 2
	}
	return "", lastErr
}

func (store *Service) trashProject(projectID string) (workspaceProjectRecord, bool, error) {
	if store.initErr != nil {
		return workspaceProjectRecord{}, false, store.initErr
	}

	// Deleting a project cancels its agent work and releases the session files it
	// keeps open; otherwise the move fails on Windows with "files are in use".
	// This runs before the write lock because resolving the project directory
	// re-enters this service for reads.
	store.releaseProjectAgentSessions(projectID)

	store.mu.Lock()
	defer store.mu.Unlock()

	projectID = domain.CleanProjectID(projectID)
	if projectID == "" {
		return workspaceProjectRecord{}, false, fmt.Errorf("projectId is required")
	}

	model, err := store.workspace.GetProject(projectID)
	if err != nil {
		if repository.IsRecordNotFound(err) {
			return workspaceProjectRecord{}, false, nil
		}
		return workspaceProjectRecord{}, false, fmt.Errorf("reading project %s: %w", projectID, err)
	}
	projects := WorkspaceProjectRecordsFromModels([]workspaceProjectModel{model})
	if len(projects) == 0 {
		return workspaceProjectRecord{}, false, nil
	}
	project := projects[0]
	if project.Status == repository.ProjectStatusTrashed {
		return workspaceProjectRecord{}, false, nil
	}

	now := timestamp.NowRFC3339Nano()
	// Resolve only a non-empty storage path: ResolveWorkspaceDir maps an empty
	// path to the workspace root, which must never be treated as a project dir.
	originalDir := ""
	if strings.TrimSpace(project.ProjectDir) != "" {
		originalDir = shared.ResolveWorkspaceDir(project.ProjectDir)
	}

	// The project directory may have been moved or deleted outside the app. In that case
	// there are no files to relocate, so trash the record directly instead of failing.
	trashDir := ""
	if projectDirExists(originalDir) {
		movedDir, err := moveProjectDirToTrashWithRetry(store.dir, originalDir, project.ID, project.Name, now)
		if err != nil {
			return workspaceProjectRecord{}, false, fmt.Errorf("moving project %s to trash: %w", projectID, err)
		}
		trashDir = movedDir
	}

	var trashed bool
	if trashDir == "" {
		trashed, err = store.workspace.TrashMissingProject(projectID, originalDir, now)
	} else {
		trashed, err = store.workspace.TrashProject(
			projectID,
			originalDir,
			trashDir,
			shared.DisplayProjectDir(store.dir, trashDir),
			now,
		)
	}
	if err != nil {
		if trashDir != "" {
			if rollbackErr := moveDirectory(trashDir, originalDir); rollbackErr != nil {
				return workspaceProjectRecord{}, false, fmt.Errorf("trashing project %s failed after moving files: %w; rollback failed: %v", projectID, err, rollbackErr)
			}
		}
		return workspaceProjectRecord{}, false, fmt.Errorf("trashing project %s: %w", projectID, err)
	}
	if !trashed {
		if trashDir != "" {
			if rollbackErr := moveDirectory(trashDir, originalDir); rollbackErr != nil {
				return workspaceProjectRecord{}, false, fmt.Errorf("project %s was not trashed; rollback failed: %w", projectID, rollbackErr)
			}
		}
		return workspaceProjectRecord{}, false, nil
	}
	model, err = store.workspace.GetProject(projectID)
	if err != nil {
		return workspaceProjectRecord{}, false, fmt.Errorf("reading trashed project %s: %w", projectID, err)
	}
	projects = WorkspaceProjectRecordsFromModels([]workspaceProjectModel{model})
	if len(projects) == 0 {
		return workspaceProjectRecord{}, false, nil
	}

	return projects[0], true, nil
}

func (store *Service) archiveProject(projectID string) (workspaceProjectRecord, bool, error) {
	if store.initErr != nil {
		return workspaceProjectRecord{}, false, store.initErr
	}
	store.mu.Lock()
	defer store.mu.Unlock()

	projectID = domain.CleanProjectID(projectID)
	if projectID == "" {
		return workspaceProjectRecord{}, false, fmt.Errorf("projectId is required")
	}
	model, err := store.workspace.GetProject(projectID)
	if err != nil {
		if repository.IsRecordNotFound(err) {
			return workspaceProjectRecord{}, false, nil
		}
		return workspaceProjectRecord{}, false, fmt.Errorf("reading project %s: %w", projectID, err)
	}
	project := WorkspaceProjectRecordsFromModels([]workspaceProjectModel{model})[0]
	if project.Status == repository.ProjectStatusTrashed {
		return workspaceProjectRecord{}, false, ErrProjectTrashOperationConflict
	}
	archived, err := store.workspace.ArchiveProject(projectID, timestamp.NowRFC3339Nano())
	if err != nil {
		return workspaceProjectRecord{}, false, err
	}
	if !archived {
		return workspaceProjectRecord{}, false, nil
	}
	model, err = store.workspace.GetProject(projectID)
	if err != nil {
		return workspaceProjectRecord{}, false, fmt.Errorf("reading archived project %s: %w", projectID, err)
	}
	projects := WorkspaceProjectRecordsFromModels([]workspaceProjectModel{model})
	if len(projects) == 0 {
		return workspaceProjectRecord{}, false, nil
	}
	return projects[0], true, nil
}

func (store *Service) restoreProject(projectID string) (workspaceProjectRecord, bool, error) {
	if store.initErr != nil {
		return workspaceProjectRecord{}, false, store.initErr
	}
	store.mu.Lock()
	defer store.mu.Unlock()

	projectID = domain.CleanProjectID(projectID)
	if projectID == "" {
		return workspaceProjectRecord{}, false, fmt.Errorf("projectId is required")
	}
	model, err := store.workspace.GetProject(projectID)
	if err != nil {
		if repository.IsRecordNotFound(err) {
			return workspaceProjectRecord{}, false, nil
		}
		return workspaceProjectRecord{}, false, fmt.Errorf("reading project %s: %w", projectID, err)
	}
	project := WorkspaceProjectRecordsFromModels([]workspaceProjectModel{model})[0]
	if project.Status == repository.ProjectStatusActive {
		return workspaceProjectRecord{}, false, nil
	}

	now := timestamp.NowRFC3339Nano()
	projectDir := project.ProjectDir
	restoredFromTrash := false
	if project.Status == repository.ProjectStatusTrashed {
		originalDir := strings.TrimSpace(project.OriginalProjectDir)
		if originalDir == "" {
			originalDir = defaultProjectDir(store.dir, project.ID)
		}
		if projectDirExists(project.TrashProjectDir) {
			restoredDir, err := restoreProjectDirFromTrash(project.TrashProjectDir, originalDir, now)
			if err != nil {
				return workspaceProjectRecord{}, false, fmt.Errorf("restoring project %s from trash: %w", projectID, err)
			}
			projectDir = restoredDir
			restoredFromTrash = true
		} else {
			// The project was trashed without files (its directory was already gone), so
			// there is nothing to move back — restore the record pointing at its original dir.
			projectDir = originalDir
		}
	}
	restored, err := store.workspace.RestoreProject(
		projectID,
		projectDir,
		shared.DisplayProjectDir(store.dir, projectDir),
		now,
	)
	if err != nil {
		if restoredFromTrash {
			_ = moveDirectory(projectDir, project.TrashProjectDir)
		}
		return workspaceProjectRecord{}, false, fmt.Errorf("restoring project %s: %w", projectID, err)
	}
	if !restored {
		return workspaceProjectRecord{}, false, nil
	}
	model, err = store.workspace.GetProject(projectID)
	if err != nil {
		return workspaceProjectRecord{}, false, fmt.Errorf("reading restored project %s: %w", projectID, err)
	}
	projects := WorkspaceProjectRecordsFromModels([]workspaceProjectModel{model})
	if len(projects) == 0 {
		return workspaceProjectRecord{}, false, nil
	}
	return projects[0], true, nil
}

func (store *Service) permanentlyDeleteProject(projectID string) (workspaceProjectRecord, bool, error) {
	if store.initErr != nil {
		return workspaceProjectRecord{}, false, store.initErr
	}
	// The trashed directory is removed below; release anything that still holds
	// its session files open (a run restarted while the project sat in the trash).
	store.releaseProjectAgentSessions(projectID)

	store.mu.Lock()
	defer store.mu.Unlock()

	projectID = domain.CleanProjectID(projectID)
	if projectID == "" {
		return workspaceProjectRecord{}, false, fmt.Errorf("projectId is required")
	}
	model, err := store.workspace.GetProject(projectID)
	if err != nil {
		if repository.IsRecordNotFound(err) {
			return workspaceProjectRecord{}, false, nil
		}
		return workspaceProjectRecord{}, false, fmt.Errorf("reading project %s: %w", projectID, err)
	}
	projects := WorkspaceProjectRecordsFromModels([]workspaceProjectModel{model})
	if len(projects) == 0 {
		return workspaceProjectRecord{}, false, nil
	}
	project := projects[0]
	if project.Status != repository.ProjectStatusTrashed {
		return workspaceProjectRecord{}, false, ErrProjectNotInTrash
	}
	if strings.TrimSpace(project.TrashProjectDir) != "" {
		trashDir := shared.ResolveWorkspaceDir(project.TrashProjectDir)
		trashRoot := projectTrashRoot(store.dir)
		if trashDir == trashRoot || !isPathWithin(trashDir, trashRoot) {
			return workspaceProjectRecord{}, false, fmt.Errorf("refusing to delete trashed project directory outside the trash root: %s", trashDir)
		}
		if err := os.RemoveAll(trashDir); err != nil {
			return workspaceProjectRecord{}, false, fmt.Errorf("removing trashed project directory %s: %w", trashDir, err)
		}
	}
	deleted, err := store.workspace.PermanentlyDeleteProject(projectID)
	if err != nil {
		return workspaceProjectRecord{}, false, fmt.Errorf("permanently deleting project %s: %w", projectID, err)
	}
	if !deleted {
		return workspaceProjectRecord{}, false, nil
	}
	return project, true, nil
}

// ArchiveProject archives a workspace project without moving its files.
func (store *Service) ArchiveProject(projectID string) (workspaceProjectRecord, bool, error) {
	return store.archiveProject(projectID)
}

// DeleteProject moves a workspace project to the app trash.
func (store *Service) DeleteProject(projectID string) (workspaceProjectRecord, bool, error) {
	return store.trashProject(projectID)
}

// RestoreProject restores an archived or trashed project.
func (store *Service) RestoreProject(projectID string) (workspaceProjectRecord, bool, error) {
	return store.restoreProject(projectID)
}

// PermanentlyDeleteProject deletes a trashed project and its project-scoped records.
func (store *Service) PermanentlyDeleteProject(projectID string) (workspaceProjectRecord, bool, error) {
	return store.permanentlyDeleteProject(projectID)
}

func (store *Service) LoadProjectBrief(projectID string) (ProjectBrief, error) {
	if store.initErr != nil {
		return ProjectBrief{}, store.initErr
	}

	store.mu.RLock()
	defer store.mu.RUnlock()

	return store.loadProjectBriefUnlocked(projectID)
}

func (store *Service) SaveProjectBrief(projectID string, brief ProjectBrief, mask ProjectBriefUpdateMask) (ProjectBrief, error) {
	if store.initErr != nil {
		return ProjectBrief{}, store.initErr
	}

	store.mu.Lock()
	defer store.mu.Unlock()

	projectID = domain.CleanProjectID(projectID)
	if projectID == "" {
		return ProjectBrief{}, fmt.Errorf("projectId is required")
	}
	if err := store.ensureProjectRecordUnlocked(projectID); err != nil {
		return ProjectBrief{}, err
	}

	current, err := store.loadProjectBriefUnlocked(projectID)
	if err != nil {
		return ProjectBrief{}, err
	}
	if mask.Empty() {
		return current, nil
	}

	next := current.Apply(brief, mask)
	now := NowProjectBriefTimestamp()
	next.UpdatedAt = now
	briefJSON, err := EncodeProjectBriefJSON(next)
	if err != nil {
		return ProjectBrief{}, err
	}

	if err := store.workspace.UpdateProjectBrief(projectID, briefJSON, now); err != nil {
		return ProjectBrief{}, fmt.Errorf("saving project brief for %s: %w", projectID, err)
	}
	return next, nil
}

// SaveProjectBriefPatchInput applies an MCP project brief patch to the workspace store.
func (store *Service) SaveProjectBriefPatchInput(projectID string, input mediamcp.ProjectBriefPatchInput) (ProjectBriefMutationResult, error) {
	update, mask := ProjectBriefPatchToUpdate(ProjectBriefPatch{
		Medium:     input.Medium,
		Genre:      input.Genre,
		Pacing:     input.Pacing,
		Audience:   input.Audience,
		Tone:       input.Tone,
		References: input.References,
		Notes:      input.Notes,
	})
	brief, err := store.SaveProjectBrief(projectID, update, mask)
	if err != nil {
		return ProjectBriefMutationResult{}, err
	}
	return ProjectBriefMutationResult{Brief: brief, Changed: !mask.Empty()}, nil
}

func (store *Service) loadProjectBriefUnlocked(projectID string) (ProjectBrief, error) {
	projectID = domain.CleanProjectID(projectID)
	if projectID == "" {
		return ProjectBrief{}, nil
	}

	model, err := store.workspace.GetProject(projectID)
	if err != nil {
		if repository.IsRecordNotFound(err) {
			return ProjectBrief{}, nil
		}
		return ProjectBrief{}, fmt.Errorf("reading project brief for %s: %w", projectID, err)
	}
	if model.BriefJSON == nil {
		return ProjectBrief{}, nil
	}
	return DecodeProjectBriefJSON(projectID, *model.BriefJSON)
}

func (store *Service) loadProjectsUnlocked(status string) ([]workspaceProjectRecord, error) {
	status = repository.NormalizeProjectStatus(status)
	models, err := store.workspace.ListProjectsByStatus(status)
	if err != nil {
		return nil, fmt.Errorf("reading projects: %w", err)
	}

	projects := WorkspaceProjectRecordsFromModels(models)
	if len(projects) == 0 {
		return []workspaceProjectRecord{}, nil
	}

	for index := range projects {
		// Listing stays read-only. Creating layout files belongs to create/open;
		// doing it here made GET /projects fail with 500 whenever a project
		// directory was read-only or lived on a drive that is not mounted.
		if projects[index].Status != repository.ProjectStatusTrashed {
			projects[index].ProjectDir = shared.ResolveProjectDir(store.dir, projects[index].ProjectDir, projects[index].RelativeDir)
		}
		count, err := store.countProjectDocumentsUnlocked(projects[index].ID)
		if err != nil && projects[index].Status != repository.ProjectStatusTrashed {
			return nil, err
		}
		if err == nil {
			projects[index].DocumentCount = count
		}
		projects[index].Cover = store.projectCoverUnlocked(projects[index])
	}

	return NormalizeProjectRecords(projects), nil
}

// countProjectDocumentsUnlocked reports how many documents a project holds
// without loading their bodies.
//
// The project list used to call loadLocalMarkdownWorkspaceUnlocked for every
// project, which read and parsed every markdown file just to produce one
// integer: 65 MB and ~16s for a 300-document project on a cold start. Only the
// overview document needs to be excluded, so each file is inspected by its
// frontmatter head instead of being read end to end.
func (store *Service) countProjectDocumentsUnlocked(projectID string) (int, error) {
	projectID = domain.CleanProjectID(projectID)
	if projectID == "" {
		return 0, nil
	}
	docsDir := store.documentsDir(projectID)
	if docsDir == "" {
		return 0, nil
	}
	if info, err := os.Stat(docsDir); err != nil || !info.IsDir() {
		// A project whose work directory is gone simply has no documents; listing
		// must not recreate it (that write is what turned a moved workspace into
		// a 500 for the whole list).
		return 0, nil
	}
	assetDocumentPaths, err := store.projectAssetDocumentRelativePaths(projectID, docsDir)
	if err != nil {
		return 0, err
	}

	count := 0
	walkErr := filepath.WalkDir(docsDir, func(path string, entry os.DirEntry, err error) error {
		if err != nil {
			if os.IsNotExist(err) {
				return nil
			}
			return fmt.Errorf("counting project documents: %w", err)
		}
		if path != docsDir && shouldIgnoreWorkEntry(entry.Name()) {
			if entry.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if entry.IsDir() || !isLocalDocumentFile(entry.Name()) {
			return nil
		}
		relative, err := filepath.Rel(docsDir, path)
		if err != nil {
			return fmt.Errorf("relativizing project document: %w", err)
		}
		relative = normalizeLocalMarkdownPath(relative)
		if assetDocumentPaths[strings.ToLower(relative)] {
			return nil
		}
		if !localMarkdownDeclaresOverviewID(path) {
			count++
		}
		return nil
	})
	if walkErr != nil {
		return 0, walkErr
	}
	return count, nil
}

func (store *Service) insertProjectUnlocked(project workspaceProjectRecord) error {
	projects := NormalizeProjectRecords([]workspaceProjectRecord{project})
	if len(projects) == 0 {
		return nil
	}
	project = projects[0]
	if err := store.ensureProjectLayout(project); err != nil {
		return err
	}
	model := workspaceProjectModel{
		ID:          project.ID,
		Name:        project.Name,
		Category:    persistedProjectCategory,
		Status:      repository.ProjectStatusActive,
		Description: project.Description,
		ProjectDir:  project.ProjectDir,
		RelativeDir: project.RelativeDir,
		CreatedAt:   domain.TimeFromString(project.CreatedAt),
		UpdatedAt:   domain.TimeFromString(project.UpdatedAt),
	}
	if err := store.workspace.UpsertProject(model); err != nil {
		return fmt.Errorf("saving project %s: %w", project.ID, err)
	}

	return nil
}

func (store *Service) ensureProjectRecordUnlocked(projectID string) error {
	projectID = domain.CleanProjectID(projectID)
	if projectID == "" {
		return nil
	}

	exists, err := store.workspace.ProjectExists(projectID)
	if err != nil {
		return fmt.Errorf("checking project %s: %w", projectID, err)
	}
	if exists {
		return nil
	}
	return fmt.Errorf("project %s is not registered; create it with projectDir first", projectID)
}

func cleanExistingProjectDir(projectDir string) (string, error) {
	projectDir = shared.ResolveWorkspaceDir(projectDir)
	info, err := os.Stat(projectDir)
	if err != nil {
		return "", fmt.Errorf("projectDir must be an existing directory: %w", err)
	}
	if !info.IsDir() {
		return "", fmt.Errorf("projectDir must be a directory")
	}
	return projectDir, nil
}

func defaultProjectDir(workspaceDir string, projectID string) string {
	projectID = domain.CleanProjectID(projectID)
	if projectID == "" {
		projectID = fmt.Sprintf("project-%d", time.Now().UnixNano())
	}
	return shared.WorkspacePathsFor(workspaceDir).AgentDir(projectID)
}

func fallbackProjectNameFromDir(projectDir string) string {
	if strings.TrimSpace(projectDir) == "" {
		return "未命名项目"
	}
	name := strings.TrimSpace(filepath.Base(projectDir))
	if name == "." || name == string(filepath.Separator) || name == "" {
		return "未命名项目"
	}
	return name
}
