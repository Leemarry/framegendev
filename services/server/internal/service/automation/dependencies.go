package automation

import (
	"fmt"
	"strings"
)

func validateDependencies(target Target) error {
	entities := map[string]Entity{}
	for _, e := range target.Entities {
		if e.DocumentID != target.Catalog[e.Category] {
			return fmt.Errorf("entity %s document does not match catalog", e.SectionID)
		}
		entities[e.SectionID] = e
	}
	visiting := map[string]bool{}
	visited := map[string]bool{}
	var visit func(string) error
	visit = func(id string) error {
		if visiting[id] {
			return fmt.Errorf("reference cycle at %s", id)
		}
		if visited[id] {
			return nil
		}
		e, ok := entities[id]
		if !ok {
			return fmt.Errorf("missing reference entity %s", id)
		}
		visiting[id] = true
		for _, dep := range e.ReferenceSectionIDs {
			if err := visit(dep); err != nil {
				return err
			}
		}
		visiting[id] = false
		visited[id] = true
		return nil
	}
	for id := range entities {
		if err := visit(id); err != nil {
			return err
		}
	}
	seen := map[string]bool{}
	for _, shot := range target.Shots {
		if !strings.HasPrefix(shot.SectionID, "section_") || shot.DocumentID == "" || seen[shot.SectionID] {
			return fmt.Errorf("invalid or duplicate shot anchor %s", shot.SectionID)
		}
		seen[shot.SectionID] = true
		for _, id := range shot.ReferenceSectionIDs {
			if _, ok := entities[id]; !ok {
				return fmt.Errorf("shot %s references missing entity %s", shot.SectionID, id)
			}
		}
	}
	return nil
}
func dependenciesReady(run Run, ids []string) bool {
	done := succeededItems(run, StageGenerateImages)
	for _, id := range ids {
		if !done[id] {
			return false
		}
	}
	return true
}
