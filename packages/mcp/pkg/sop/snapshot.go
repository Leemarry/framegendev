package sop

import (
	"crypto/sha256"
	"fmt"
	"io/fs"
	"os"
	"path"
	"sort"
)

// Snapshot captures task records for detecting changes during a run.
func Snapshot(root *os.Root) (map[string]string, error) {
	result := map[string]string{}
	dir, err := root.Open("SOP")
	if os.IsNotExist(err) {
		return result, nil
	}
	if err != nil {
		return nil, err
	}
	defer dir.Close()
	entries, err := dir.ReadDir(-1)
	if err != nil {
		return nil, err
	}
	for _, entry := range entries {
		if !entry.IsDir() || entry.Type()&fs.ModeSymlink != 0 {
			continue
		}
		name := path.Join("SOP", entry.Name())
		var fingerprint string
		for _, file := range []string{"spec.md", "tasks.md", "checklist.md"} {
			data, err := root.ReadFile(path.Join(name, file))
			if err != nil && !os.IsNotExist(err) {
				return nil, err
			}
			fingerprint += fmt.Sprintf("%s:%t:%x;", file, err == nil, sha256.Sum256(data))
		}
		result[name] = fingerprint
	}
	return result, nil
}

// Changed returns the sorted task directories changed between snapshots.
func Changed(before, after map[string]string) []string {
	changed := make([]string, 0)
	for name, hash := range after {
		if before[name] != hash {
			changed = append(changed, name)
		}
	}
	for name := range before {
		if _, ok := after[name]; !ok {
			changed = append(changed, name)
		}
	}
	sort.Strings(changed)
	return changed
}
