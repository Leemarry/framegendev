package documents

import "testing"

func storyboardDoc(shots string) string {
	return "# EP001 分镜\n\n" + shots
}

func codesOf(issues []StoryboardIssue) map[string]int {
	counts := make(map[string]int, len(issues))
	for _, issue := range issues {
		counts[issue.Code]++
	}
	return counts
}

func TestValidateStoryboardDocumentAcceptsOneShotPerH2(t *testing.T) {
	content := storyboardDoc(`## 镜01 8s｜操场·散场

景别：全景
视角：平视
运镜：固定
时长：8秒
动作：人群散开，积水反光。
台词：无台词
@[学校操场](mention://doc-scenes/section_playground)
`)

	issues := ValidateStoryboardDocument(content, DefaultStoryboardValidateOptions())
	for _, issue := range issues {
		if issue.Severity == "error" {
			t.Fatalf("unexpected error: %+v", issue)
		}
	}
}

func TestValidateStoryboardDocumentAcceptsBulletStyleFields(t *testing.T) {
	content := storyboardDoc(`## 段01 8s｜丹房·取血

- 景别：近景
- 视角：微俯
- 运镜：固定
- 时长：8秒
- 动作：
  镜头1（0–8秒，近景 微俯）她跪在丹炉前。
- 台词：见逐镜对白
@[丹房](mention://doc-scenes/section_alchemy_room)
`)

	issues := ValidateStoryboardDocument(content, DefaultStoryboardValidateOptions())
	for _, issue := range issues {
		if issue.Severity == "error" {
			t.Fatalf("bullet-style fields must validate like plain fields, got: %+v", issue)
		}
	}
}

func TestValidateStoryboardDocumentRejectsH3(t *testing.T) {
	content := storyboardDoc(`## 镜01 8s｜操场·散场

### 分镜
景别：全景
视角：平视
运镜：固定
时长：8秒
动作：人群散开。
台词：无台词
@[学校操场](mention://doc-scenes/section_playground)
`)

	codes := codesOf(ValidateStoryboardDocument(content, DefaultStoryboardValidateOptions()))
	if codes["storyboard.h3"] != 1 {
		t.Fatalf("h3 = %d, want 1 (codes %v)", codes["storyboard.h3"], codes)
	}
}

func TestValidateStoryboardDocumentRejectsTableRow(t *testing.T) {
	content := storyboardDoc(`## 镜01 8s｜操场·散场

景别：全景
视角：平视
运镜：固定
时长：8秒
动作：人群散开。
台词：无台词
@[学校操场](mention://doc-scenes/section_playground)

| 镜号 | 时长 |
| --- | --- |
| 01 | 8s |
`)

	codes := codesOf(ValidateStoryboardDocument(content, DefaultStoryboardValidateOptions()))
	if codes["storyboard.table"] != 3 {
		t.Fatalf("table = %d, want 3 (codes %v)", codes["storyboard.table"], codes)
	}
}

func TestValidateStoryboardDocumentReportsMissingFieldsAndMention(t *testing.T) {
	content := storyboardDoc(`## 镜01 8s｜操场·散场

景别：全景
时长：8秒
`)

	codes := codesOf(ValidateStoryboardDocument(content, DefaultStoryboardValidateOptions()))
	if codes["storyboard.no_mention"] != 1 {
		t.Fatalf("no_mention = %d, want 1 (codes %v)", codes["storyboard.no_mention"], codes)
	}
	for _, issue := range ValidateStoryboardDocument(content, DefaultStoryboardValidateOptions()) {
		if issue.Code == "storyboard.no_mention" && issue.Severity != "warning" {
			t.Fatalf("missing mention must not force a reference: %+v", issue)
		}
	}
	// 视角 / 运镜 / 动作 / 台词 are missing.
	if codes["storyboard.missing_field"] != 4 {
		t.Fatalf("missing_field = %d, want 4 (codes %v)", codes["storyboard.missing_field"], codes)
	}
}

func TestValidateStoryboardDocumentWithoutReferencesOnlyWarns(t *testing.T) {
	content := storyboardDoc(`## 段01 8s｜天空·云

景别：全景
视角：平视
运镜：固定
时长：8秒
动作：云层缓慢移动。
台词：无台词
`)
	issues := ValidateStoryboardDocument(content, DefaultStoryboardValidateOptions())
	seen := false
	for _, issue := range issues {
		if issue.Severity == "error" {
			t.Fatalf("unexpected error: %+v", issue)
		}
		if issue.Code == "storyboard.no_mention" && issue.Severity == "warning" {
			seen = true
		}
	}
	if !seen {
		t.Fatal("missing reference review warning")
	}
}

func TestValidateStoryboardDocumentEnforcesDurationCaps(t *testing.T) {
	content := storyboardDoc(`## 镜01 31s｜长镜

景别：全景
视角：平视
运镜：固定
时长：31秒
动作：一路走来。
台词：无台词
@[学校操场](mention://doc-scenes/section_playground)
`)

	codes := codesOf(ValidateStoryboardDocument(content, DefaultStoryboardValidateOptions()))
	if codes["storyboard.too_long"] != 1 {
		t.Fatalf("too_long = %d, want 1 (codes %v)", codes["storyboard.too_long"], codes)
	}
}

func TestValidateStoryboardDocumentFlagsDurationMismatch(t *testing.T) {
	content := storyboardDoc(`## 镜01 8s｜操场·散场

景别：全景
视角：平视
运镜：固定
时长：12秒
动作：人群散开。
台词：无台词
@[学校操场](mention://doc-scenes/section_playground)
`)

	codes := codesOf(ValidateStoryboardDocument(content, DefaultStoryboardValidateOptions()))
	if codes["storyboard.duration_mismatch"] != 1 {
		t.Fatalf("duration_mismatch = %d, want 1 (codes %v)", codes["storyboard.duration_mismatch"], codes)
	}
}

func TestValidateStoryboardDocumentRejectsMetaHeading(t *testing.T) {
	content := "# 第 1 集 分镜\n\n## 分镜总览\n\n| 镜头数 | 46 |\n| --- | --- |\n\n## 镜01 8s｜操场·散场\n\n景别：全景\n视角：平视\n运镜：固定\n时长：8秒\n动作：人群散开。\n台词：无台词\n@[学校操场](mention://doc-scenes/section_playground)\n"

	issues := ValidateStoryboardDocument(content, DefaultStoryboardValidateOptions())
	found := false
	for _, issue := range issues {
		if issue.Code == "storyboard.non_shot_heading" && issue.Shot == "分镜总览" {
			found = true
		}
	}
	if !found {
		t.Fatalf("want storyboard.non_shot_heading for 分镜总览, got %v", issues)
	}
}

func TestValidateStoryboardDocumentWithoutHeadingsFails(t *testing.T) {
	codes := codesOf(ValidateStoryboardDocument("镜01 8s｜操场\n景别：全景\n", DefaultStoryboardValidateOptions()))
	if codes["storyboard.no_shots"] != 1 {
		t.Fatalf("no_shots = %d, want 1 (codes %v)", codes["storyboard.no_shots"], codes)
	}
}
