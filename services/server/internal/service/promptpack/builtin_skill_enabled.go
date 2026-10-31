package promptpack

import (
	"context"
	"encoding/json"
	"fmt"
	"sort"
	"strings"

	instructionpack "github.com/mediago-dev/mediago-drama/packages/instructions/pkg/pack"
	"github.com/mediago-dev/mediago-drama/services/server/internal/repository"
)

// SetBuiltinSkillEnabled changes only the availability of one default skill.
// It preserves the original entry and all unrelated runtime policy properties.
func (store *Service) SetBuiltinSkillEnabled(ctx context.Context, slug string, enabled bool) (Pack, error) {
	if err := store.ensureSeeded(ctx); err != nil {
		return Pack{}, err
	}
	slug = strings.TrimSpace(slug)
	if err := validateEntrySlug(instructionpack.KindSkill, slug); err != nil {
		return Pack{}, err
	}
	err := store.repo.WithTransaction(ctx, func(tx *repository.PackRepository) error {
		model, err := tx.GetPack(DefaultPackID)
		if err != nil {
			return err
		}
		if _, err := tx.GetEntryByPackKindSlug(DefaultPackID, string(instructionpack.KindSkill), slug); err != nil {
			if repository.IsRecordNotFound(err) {
				return fmt.Errorf("%w: builtin/skill/%s", ErrEntryNotFound, slug)
			}
			return err
		}
		var policy map[string]json.RawMessage
		if err := json.Unmarshal([]byte(model.RuntimePolicy), &policy); err != nil || policy == nil {
			return fmt.Errorf("%w: invalid builtin runtime policy", ErrInvalidPack)
		}
		var disabled []string
		if raw := policy["disabledSkills"]; len(raw) != 0 {
			if err := json.Unmarshal(raw, &disabled); err != nil {
				return fmt.Errorf("%w: invalid disabledSkills", ErrInvalidPack)
			}
		}
		values := make(map[string]bool, len(disabled)+1)
		for _, name := range disabled {
			values[name] = true
		}
		if enabled {
			delete(values, slug)
		} else {
			values[slug] = true
		}
		disabled = disabled[:0]
		for name := range values {
			disabled = append(disabled, name)
		}
		sort.Strings(disabled)
		if len(disabled) == 0 {
			delete(policy, "disabledSkills")
		} else {
			value, err := json.Marshal(disabled)
			if err != nil {
				return err
			}
			policy["disabledSkills"] = value
		}
		raw, err := json.Marshal(policy)
		if err != nil {
			return err
		}
		if err := tx.SetPackRuntimePolicy(DefaultPackID, string(raw)); err != nil {
			return err
		}
		return validateSkillRuntime(tx)
	})
	if err != nil {
		return Pack{}, err
	}
	return store.GetPack(ctx, DefaultPackID)
}
