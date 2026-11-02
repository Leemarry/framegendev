// Command dsh-acp exposes the DeepSeek Harness headless CLI as an ACP agent.
//
// It is spawned by the MediaGo Drama server the same way codex-acp is, and
// translates ACP session/prompt requests into `dsh --profile headless --json`
// runs. See docs/dev/dsh-agent-backend.md.
//
// Configuration comes from MEDIAGO_DSH_* variables, deliberately different from
// DSH's own DSH_* variables: this process often runs inside a DSH session, and
// inheriting DSH_PROFILE would otherwise pick up the parent harness's profile.
package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"strings"

	acp "github.com/coder/acp-go-sdk"

	"github.com/mediago-dev/mediago-drama/services/server/internal/service/dshacp"
)

const (
	cliEnv     = "MEDIAGO_DSH_CLI"
	profileEnv = "MEDIAGO_DSH_PROFILE"
	homeEnv    = "MEDIAGO_DSH_HOME"
	debugEnv   = "MEDIAGO_DSH_DEBUG"
)

func main() {
	runner := &dshacp.CLIRunner{
		Command: dshCommand(),
		Profile: strings.TrimSpace(os.Getenv(profileEnv)),
		Home:    strings.TrimSpace(os.Getenv(homeEnv)),
		Stderr:  diagnosticWriter(),
	}
	if len(os.Args) == 2 && os.Args[1] == "--diagnose" {
		report := dshacp.Diagnose(context.Background(), runner.Command, runner.Profile, runner.Home)
		if err := json.NewEncoder(os.Stdout).Encode(report); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	}
	if runner.Command == "" {
		fmt.Fprintf(os.Stderr, "dsh-acp: %s is empty and no dsh launcher was found on PATH\n", cliEnv)
		os.Exit(1)
	}

	agent := dshacp.NewAgent(runner)
	connection := acp.NewAgentSideConnection(agent, os.Stdout, os.Stdin)
	agent.SetAgentConnection(connection)
	<-connection.Done()
}

// diagnosticWriter keeps routine runs quiet. The product renders anything the
// adapter writes to stderr as a red「运行日志」card at the top of the reply, so
// adapter diagnostics are opt-in via MEDIAGO_DSH_DEBUG instead of always on.
func diagnosticWriter() io.Writer {
	if strings.TrimSpace(os.Getenv(debugEnv)) != "" {
		return os.Stderr
	}
	return io.Discard
}

// dshCommand resolves the DSH launcher, preferring the configured path over PATH.
func dshCommand() string {
	return dshacp.DiscoverLauncher(strings.TrimSpace(os.Getenv(cliEnv)))
}
