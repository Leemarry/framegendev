package codexapp

import "strings"

// SelectionOverride converts model/reasoning selectors to native overrides.
// Service tiers deliberately do not use this helper: "default" is a real tier.
func SelectionOverride(value string) string {
	value = strings.TrimSpace(value)
	if value == "default" || value == "local-default" {
		return ""
	}
	return value
}
