package document

import (
	"os"
	"path/filepath"
)

// writeFileAtomic replaces path with data through a temporary file in the same
// directory.
//
// The background history writer reads the work directory while saves are in
// flight. A plain os.WriteFile truncates first, so a concurrent commit could
// record a half-written document; renaming leaves readers on either the old or
// the new content, never in between, and also survives a crash mid-write.
func writeFileAtomic(path string, data []byte, mode os.FileMode) error {
	dir := filepath.Dir(path)
	temp, err := os.CreateTemp(dir, "."+filepath.Base(path)+".*.tmp")
	if err != nil {
		return err
	}
	tempPath := temp.Name()
	defer os.Remove(tempPath)

	if _, err := temp.Write(data); err != nil {
		temp.Close()
		return err
	}
	if err := temp.Close(); err != nil {
		return err
	}
	if err := os.Chmod(tempPath, mode); err != nil {
		return err
	}
	return os.Rename(tempPath, path)
}
