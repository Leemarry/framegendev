// Command automation-run executes the document-to-media chain for one project:
// screenplay-derived entities → reference images → storyboard → video clips.
//
// It is the runnable form of the automation pipeline. The same chain is also
// reachable from an agent turn (the agent loads the document-automation skill
// and calls the generation tools), but this command exists so a run can be
// started, watched and retried without a chat session or a browser tab.
//
// Usage:
//
//	automation-run -spec run.json -settings media.json            # real run
//	automation-run -spec run.json -settings media.json -dry-run   # plan only
package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/mediago-dev/mediago-drama/services/server/internal/service/automation"
)

// specFile is the run document: who to draw, from which screenplay, into which
// books, and which shots to produce.
type specFile struct {
	automation.Target
	Media automation.MediaSettings `json:"media"`
}

func main() {
	baseURL := flag.String("base-url", "http://127.0.0.1:8090", "MediaGo Drama server base URL")
	specPath := flag.String("spec", "", "path to the run spec JSON (required unless -dry-run with -sample)")
	settingsPath := flag.String("settings", "", "path to the media settings JSON; overrides the spec's media block")
	dryRun := flag.Bool("dry-run", false, "validate and print the chain without writing documents or submitting media")
	budget := flag.Int("max-media", 50, "maximum media items this run may submit; 0 means unlimited")
	timeout := flag.Duration("timeout", 30*time.Minute, "overall run timeout")
	useSample := flag.Bool("sample", false, "use the built-in two-entity sample spec")
	flag.Parse()

	spec, err := loadSpec(*specPath, *useSample, *settingsPath)
	if err != nil {
		fmt.Fprintf(os.Stderr, "load spec: %v\n", err)
		os.Exit(1)
	}

	if err := spec.Validate(); err != nil {
		fmt.Fprintf(os.Stderr, "chain blocked: %v\n", err)
		os.Exit(1)
	}
	printPlan(spec.Target)

	if *dryRun {
		fmt.Println("dry-run: 未写入文档、未提交任何生成请求")
		return
	}
	if spec.Media.RouteID == "" {
		fmt.Fprintln(os.Stderr, "chain blocked: media settings require routeId (pass -settings or spec.media)")
		os.Exit(1)
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	ctx, cancel := context.WithTimeout(ctx, *timeout)
	defer cancel()

	executor := automation.NewHTTPExecutor(*baseURL, spec.Media)
	engine := automation.NewEngine(executor, automation.Policy{
		MaxAttempts:         1,
		MaxMediaSubmissions: *budget,
	})

	run, err := engine.Start(ctx, runID(spec.ProjectID), spec.Target)
	if err != nil {
		fmt.Fprintf(os.Stderr, "run failed: %v\n", err)
	}
	printRun(run)
	if run.Status != automation.RunSucceeded {
		os.Exit(1)
	}
}

func loadSpec(path string, useSample bool, settingsPath string) (specFile, error) {
	var spec specFile
	switch {
	case useSample:
		if err := json.Unmarshal([]byte(sampleSpec), &spec); err != nil {
			return spec, err
		}
	case path == "":
		return spec, fmt.Errorf("-spec is required (or pass -sample)")
	default:
		raw, err := os.ReadFile(path)
		if err != nil {
			return spec, err
		}
		if err := json.Unmarshal(raw, &spec); err != nil {
			return spec, err
		}
	}
	if settingsPath == "" {
		return spec, nil
	}
	raw, err := os.ReadFile(settingsPath)
	if err != nil {
		return spec, err
	}
	return spec, json.Unmarshal(raw, &spec.Media)
}

func runID(projectID string) string {
	return fmt.Sprintf("run-%s-%d", projectID, time.Now().Unix())
}

func printPlan(target automation.Target) {
	fmt.Printf("project=%s screenplay=%s\n", target.ProjectID, target.Screenplay)
	for index, stage := range automation.PipelineStages {
		fmt.Printf("%d. %s — 装载 %s\n", index+1, stage, automation.StageSkill[stage])
		switch stage {
		case automation.StageExtractEntities:
			for _, entity := range target.Entities {
				fmt.Printf("   %s → %s/%s\n", entity.Title, target.Catalog[entity.Category], entity.SectionID)
			}
		case automation.StageGenerateImages:
			fmt.Printf("   %d 个实体待出图\n", len(target.Entities))
		case automation.StageBuildStoryboard:
			fmt.Printf("   %d 组镜头待写入\n", len(target.Shots))
		case automation.StageGenerateVideos:
			for _, shot := range target.Shots {
				fmt.Printf("   %s 依赖 %d 个参考素材\n", shot.Title, len(shot.ReferenceSectionIDs))
			}
		}
	}
}

func printRun(run automation.Run) {
	fmt.Printf("run %s: %s\n", run.ID, run.Status)
	fmt.Printf("环节：%s\n", run.Summary())
	for _, step := range run.Steps {
		line := fmt.Sprintf("  %s/%s %s", step.Stage, step.ItemID, step.Status)
		if len(step.AssetIDs) > 0 {
			line += fmt.Sprintf(" → %d 个产出", len(step.AssetIDs))
		}
		if step.Error != "" {
			line += " | " + step.Error
		}
		fmt.Println(line)
	}
	if failed := run.RetryableSteps(); len(failed) > 0 {
		fmt.Printf("可重跑 %d 项（重跑只提交这些项）：\n", len(failed))
		for _, step := range failed {
			fmt.Printf("  %s/%s\n", step.Stage, step.ItemID)
		}
	}
}

// sampleSpec is the smallest spec that still exercises every stage: one
// character, one prop, one shot group, one book per catalog category.
const sampleSpec = `{
  "projectId": "demo-project",
  "screenplayDocumentId": "doc-screenplay",
  "catalog": { "character": "doc-characters", "prop": "doc-props" },
  "entities": [
    { "category": "character", "documentId": "doc-characters", "sectionId": "section_qingli", "title": "青璃", "prompt": "少女，一身青衣，手持短刃，站稳面向镜头" },
    { "category": "prop", "documentId": "doc-props", "sectionId": "section_pouch", "title": "钱袋", "prompt": "栗褐色软皮钱袋，收口绳结，边缘磨损" }
  ],
  "shots": [
    { "documentId": "doc-storyboard", "sectionId": "section_shot_01", "shotNumber": 1, "title": "第 01 组", "prompt": "雨夜，青璃推开木门，手中钱袋一晃", "referenceSectionIds": ["section_qingli", "section_pouch"] }
  ],
  "media": { "familyId": "image-default", "versionId": "v1", "routeId": "", "provider": "", "modelId": "", "model": "", "params": {} }
}`
