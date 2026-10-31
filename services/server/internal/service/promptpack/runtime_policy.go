package promptpack

import (
	"context"
	"encoding/json"
	"fmt"
	instructionpack "github.com/mediago-dev/mediago-drama/packages/instructions/pkg/pack"
	"github.com/mediago-dev/mediago-drama/services/server/internal/domain"
	"github.com/mediago-dev/mediago-drama/services/server/internal/repository"
	"sort"
	"strings"
)

// RuntimePolicy declares skill precedence and qualified dependencies, never membership authorization.
type RuntimePolicy struct {
	Priority       int               `json:"priority,omitempty"`
	DependsOn      []string          `json:"dependsOn,omitempty"`
	Overrides      map[string]string `json:"overrides,omitempty"`
	DisabledSkills []string          `json:"disabledSkills,omitempty"`
}

func runtimePolicyFromJSON(raw string) RuntimePolicy {
	var policy RuntimePolicy
	_ = json.Unmarshal([]byte(raw), &policy)
	return policy
}

// ImportedSkillEntry reports whether a write replaced an entry in the same package namespace.
type ImportedSkillEntry struct {
	Entry   Entry
	Updated bool
}

// ImportSkillEntries validates and writes one ZIP package atomically in its own namespace.
func (store *Service) ImportSkillEntries(ctx context.Context, pack Pack, entries []Entry) ([]ImportedSkillEntry, error) {
	if err := store.ensureSeeded(ctx); err != nil {
		return nil, err
	}
	if pack.ID == DefaultPackID || !localPackIDPattern.MatchString(pack.ID) || len(entries) == 0 {
		return nil, fmt.Errorf("%w: invalid or reserved package id %q", ErrInvalidPack, pack.ID)
	}
	if pack.Runtime.Priority < 0 || pack.Runtime.Priority > 1000 {
		return nil, fmt.Errorf("%w: priority must be 0..1000", ErrInvalidPack)
	}
	raw, err := json.Marshal(pack.Runtime)
	if err != nil {
		return nil, err
	}
	output := make([]ImportedSkillEntry, 0, len(entries))
	err = store.repo.WithTransaction(ctx, func(tx *repository.PackRepository) error {
		model, getErr := tx.GetPack(pack.ID)
		if getErr != nil && !repository.IsRecordNotFound(getErr) {
			return getErr
		}
		if getErr == nil && normalizePackSource(model.Source, model.ID) == packSourceImported {
			return fmt.Errorf("%w: signed imported package cannot be replaced by a local ZIP", ErrPackConflict)
		}
		if repository.IsRecordNotFound(getErr) {
			model = domain.PackModel{ID: pack.ID, Source: packSourceLocal, Enabled: true}
		}
		model.Name = nonEmpty(pack.Name, pack.ID)
		model.Version = nonEmpty(pack.Version, "1.0.0")
		model.RuntimePolicy = string(raw)
		if err := tx.UpsertPack(model); err != nil {
			return err
		}
		if !model.Enabled {
			if err := tx.SetPackEnabled(model.ID, false); err != nil {
				return err
			}
		}
		seen := map[string]bool{}
		for _, entry := range entries {
			if entry.Kind != instructionpack.KindSkill || seen[entry.Slug] {
				return fmt.Errorf("%w: duplicate or non-skill entry %s", ErrInvalidPack, entry.Slug)
			}
			seen[entry.Slug] = true
			if err := validateEntrySlug(entry.Kind, entry.Slug); err != nil {
				return err
			}
			if err := validateEntryForWrite(entry); err != nil {
				return err
			}
			entry.PackID = pack.ID
			entry.ID = instructionpack.EntryID(pack.ID, entry.Kind, entry.Slug)
			entry.Source = entrySourcePack
			_, lookupErr := tx.GetEntryByPackKindSlug(pack.ID, string(entry.Kind), entry.Slug)
			if lookupErr != nil && !repository.IsRecordNotFound(lookupErr) {
				return lookupErr
			}
			if err := tx.UpsertEntry(entryModelFromEntry(entry)); err != nil {
				return err
			}
			output = append(output, ImportedSkillEntry{Entry: entry, Updated: lookupErr == nil})
		}
		return validateSkillRuntime(tx)
	})
	if err != nil {
		return nil, err
	}
	return output, nil
}

func validateSkillRuntime(repo *repository.PackRepository) error {
	packs, err := repo.ListPacks()
	if err != nil {
		return err
	}
	models, err := repo.ListEnabledEntries(string(instructionpack.KindSkill))
	if err != nil {
		return err
	}
	_, err = resolveSkillModels(models, packs, true)
	return err
}

type skillCandidate struct {
	entry    Entry
	priority int
}

func resolveSkillModels(models []domain.PackEntryModel, packs []domain.PackModel, strict bool) ([]Entry, error) {
	policies := map[string]RuntimePolicy{}
	enabled := map[string]bool{}
	byPack := map[string]map[string]Entry{}
	for _, p := range packs {
		var policy RuntimePolicy
		if strings.TrimSpace(p.RuntimePolicy) != "" {
			if err := json.Unmarshal([]byte(p.RuntimePolicy), &policy); err != nil {
				return nil, fmt.Errorf("%w: invalid runtime policy in %s", ErrInvalidPack, p.ID)
			}
		}
		policies[p.ID] = policy
		enabled[p.ID] = p.Enabled
	}
	for _, m := range models {
		e := entryFromModel(m)
		if e.Linked {
			continue
		}
		if byPack[e.PackID] == nil {
			byPack[e.PackID] = map[string]Entry{}
		}
		byPack[e.PackID][e.Slug] = e
	}
	candidates := map[string][]skillCandidate{}
	for packID, own := range byPack {
		if !enabled[packID] {
			continue
		}
		policy := policies[packID]
		disabled := make(map[string]bool, len(policy.DisabledSkills))
		if packID == DefaultPackID {
			for _, slug := range policy.DisabledSkills {
				disabled[slug] = true
			}
		}
		for _, dependency := range policy.DependsOn {
			id, slug, ok := strings.Cut(dependency, "/")
			if id == "builtin" {
				id = DefaultPackID
			}
			if !ok || !enabled[id] || byPack[id][slug].Slug == "" || entryIsHidden(byPack[id][slug]) {
				return nil, fmt.Errorf("%w: %s requires %s", ErrPackConflict, packID, dependency)
			}
		}
		add := func(e Entry) {
			if disabled[e.Slug] {
				return
			}
			priority := policy.Priority
			if packID == DefaultPackID {
				// Builtin is the fallback; every enabled external pack ranks above it.
				priority = 0
			} else if priority == 0 {
				priority = 100
			}
			priority = priority*10 + sourcePriority(e.Source)
			candidates[e.Slug] = append(candidates[e.Slug], skillCandidate{e, priority})
		}
		for _, e := range own {
			add(e)
		}
		for capability, target := range policy.Overrides {
			if err := validateEntrySlug(instructionpack.KindSkill, capability); err != nil {
				return nil, err
			}
			e, ok := own[target]
			if !ok {
				return nil, fmt.Errorf("%w: %s override %s target %s missing", ErrInvalidPack, packID, capability, target)
			}
			if capability == target {
				continue
			}
			if _, exists := own[capability]; exists {
				return nil, fmt.Errorf("%w: %s declares both %s and alias", ErrPackConflict, packID, capability)
			}
			e.Slug = capability
			e.Name = capability
			add(e)
		}
	}
	result := make([]Entry, 0, len(candidates))
	for slug, items := range candidates {
		sort.Slice(items, func(i, j int) bool {
			if items[i].priority != items[j].priority {
				return items[i].priority > items[j].priority
			}
			return items[i].entry.PackID < items[j].entry.PackID
		})
		best := items[0]
		for _, item := range items[1:] {
			if item.priority > best.priority {
				best = item
				continue
			}
			if item.priority == best.priority && item.entry.PackID != best.entry.PackID {
				if strict {
					return nil, fmt.Errorf("%w: capability %s has equal priority in %s and %s; disable one or assign distinct priorities", ErrPackConflict, slug, best.entry.PackID, item.entry.PackID)
				}
				if item.entry.PackID < best.entry.PackID {
					best = item
				}
			}
		}
		if !entryIsHidden(best.entry) {
			result = append(result, best.entry)
		}
	}
	return result, nil
}
