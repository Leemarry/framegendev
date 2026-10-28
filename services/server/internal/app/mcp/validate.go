package mcp

import (
	"context"
	"fmt"
	"strings"

	docs "github.com/mediago-dev/mediago-drama/packages/mcp/pkg/documents"
	mediamcp "github.com/mediago-dev/mediago-drama/packages/mcp/pkg/mcp"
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
	if category != "storyboard" {
		return mediamcp.CheckDocumentOutput{}, fmt.Errorf("check_document: unsupported category %q", category)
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

	issues := docs.ValidateStoryboardDocument(content, docs.DefaultStoryboardValidateOptions())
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
	return output, nil
}
