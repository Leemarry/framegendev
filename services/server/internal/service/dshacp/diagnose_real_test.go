package dshacp_test

import (
	"context"
	"os"
	"strings"
	"testing"

	"github.com/mediago-dev/mediago-drama/services/server/internal/service/dshacp"
)

// TestDiagnoseAgainstInstalledHarness runs the real self-check. It needs a real
// launcher and credential store, so it is opt-in through DSH_CLI.
func TestDiagnoseAgainstInstalledHarness(t *testing.T) {
	dshCLI := strings.TrimSpace(os.Getenv("DSH_CLI"))
	if dshCLI == "" {
		t.Skip("set DSH_CLI to an installed dsh launcher to run the self-check against the real harness")
	}
	report := dshacp.Diagnose(context.Background(), dshCLI, "headless", "")
	if report.State != dshacp.CheckOK {
		t.Fatalf("state = %q, summary = %q, checks = %+v", report.State, report.Summary, report.Checks)
	}
	for _, check := range report.Checks {
		t.Logf("%s: %s (%s)", check.Name, check.Status, check.Detail)
	}
}
