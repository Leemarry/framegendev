package mcp

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	docs "github.com/mediago-dev/mediago-drama/packages/mcp/pkg/documents"
	mediamcp "github.com/mediago-dev/mediago-drama/packages/mcp/pkg/mcp"
	"github.com/mediago-dev/mediago-drama/packages/mcp/pkg/sop"
	"github.com/mediago-dev/mediago-drama/services/server/internal/service/shared"
)

// CheckDocument validates a document against the project-wide structure rules.
// It reads the stored document when Content is empty, otherwise it checks the
// supplied markdown directly so an agent can self-check before writing.
func (adapter *Adapter) CheckDocument(ctx context.Context, projectID string, input mediamcp.CheckDocumentInput) (mediamcp.CheckDocumentOutput, error) {
	_ = ctx

	category := strings.TrimSpace(input.Category)
	if category == "" {
		category = "storyboard"
	}
	if category == "sop" {
		server, err := adapter.documentServerForProject(projectID)
		if err != nil {
			return mediamcp.CheckDocumentOutput{}, err
		}
		if strings.TrimSpace(projectID) == "" {
			return mediamcp.CheckDocumentOutput{}, fmt.Errorf("check_document: SOP 需要项目")
		}
		projectDir, err := server.store.StateService().Documents.ProjectDir(projectID)
		if err != nil {
			return mediamcp.CheckDocumentOutput{}, err
		}
		root, err := os.OpenRoot(filepath.Join(shared.ResolveWorkspaceDir(projectDir), "work"))
		if err != nil {
			return mediamcp.CheckDocumentOutput{}, err
		}
		defer root.Close()
		var issues []checkIssue
		for _, issue := range sop.Validate(root, input.SOPDir) {
			issues = append(issues, checkIssue{Severity: "error", Code: issue.Code, Message: issue.Message})
		}
		return buildCheckDocumentOutput("", category, issues), nil
	}

	documentID := strings.TrimSpace(input.DocumentID)
	content := input.Content
	if strings.TrimSpace(content) == "" {
		if documentID == "" {
			return mediamcp.CheckDocumentOutput{}, fmt.Errorf("check_document: documentId or content is required")
		}
		document, err := adapter.getWorkspaceDocument(projectID, documentID)
		if err != nil {
			return mediamcp.CheckDocumentOutput{}, err
		}
		content = document.Content
	}

	switch category {
	case "storyboard":
		return buildCheckDocumentOutput(documentID, category, storyboardIssues(content)), nil
	case "progress":
		references, err := adapter.progressDocuments(projectID)
		if err != nil {
			return mediamcp.CheckDocumentOutput{}, err
		}
		return buildCheckDocumentOutput(documentID, category, progressIssues(content, references)), nil
	default:
		return mediamcp.CheckDocumentOutput{}, fmt.Errorf("check_document: unsupported category %q（支持 storyboard、progress）", category)
	}
}

// progressDocuments lists the project documents a production ledger must account for.
func (adapter *Adapter) progressDocuments(projectID string) ([]docs.ProgressDocumentRef, error) {
	server, err := adapter.documentServerForProject(projectID)
	if err != nil {
		return nil, err
	}
	response, err := server.store.ListWorkspaceDocuments(projectID)
	if err != nil {
		return nil, fmt.Errorf("check_document: 读取项目文档失败: %w", err)
	}
	references := make([]docs.ProgressDocumentRef, 0, len(response.Documents))
	for _, document := range response.Documents {
		references = append(references, docs.ProgressDocumentRef{Title: document.Title, Category: document.Category})
	}
	return references, nil
}

// checkIssue is the shared shape the package validators produce.
type checkIssue struct {
	Severity string
	Code     string
	Message  string
	Line     int
	Shot     string
}

func storyboardIssues(content string) []checkIssue {
	issues := docs.ValidateStoryboardDocument(content, docs.DefaultStoryboardValidateOptions())
	converted := make([]checkIssue, 0, len(issues))
	for _, issue := range issues {
		converted = append(converted, checkIssue{
			Severity: issue.Severity,
			Code:     issue.Code,
			Message:  issue.Message,
			Line:     issue.Line,
			Shot:     issue.Shot,
		})
	}
	return converted
}

func progressIssues(content string, references []docs.ProgressDocumentRef) []checkIssue {
	issues := docs.ValidateProgressDocument(content, docs.ProgressValidateOptions{Documents: references})
	converted := make([]checkIssue, 0, len(issues))
	for _, issue := range issues {
		converted = append(converted, checkIssue{
			Severity: issue.Severity,
			Code:     issue.Code,
			Message:  issue.Message,
			Line:     issue.Line,
			Shot:     issue.Row,
		})
	}
	return converted
}

func buildCheckDocumentOutput(documentID string, category string, issues []checkIssue) mediamcp.CheckDocumentOutput {
	output := mediamcp.CheckDocumentOutput{
		OK:         true,
		DocumentID: documentID,
		Category:   category,
		Issues:     make([]mediamcp.DocumentIssue, 0, len(issues)),
	}
	for _, issue := range issues {
		output.Issues = append(output.Issues, mediamcp.DocumentIssue{
			Severity: issue.Severity,
			Code:     issue.Code,
			Message:  issue.Message,
			Line:     issue.Line,
			Shot:     issue.Shot,
		})
		if issue.Severity == "error" {
			output.ErrorCount++
			output.OK = false
		} else {
			output.WarningCount++
		}
	}
	return output
}
