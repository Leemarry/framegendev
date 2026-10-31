package generation

import (
	"strings"
	"testing"
)

func TestPromptOptimizationUserPromptOmitsAbsentInstructions(t *testing.T) {
	tests := []struct {
		name            string
		request         *GenerationPromptOptimizationRequest
		previousContext string
		wantParts       []string
		wantAbsent      []string
		wantSequence    []string
	}{
		{
			name:       "reference only keeps the original message",
			request:    &GenerationPromptOptimizationRequest{ReferencePrompt: "电影感优化"},
			wantParts:  []string{"优化 prompt：\n电影感优化\n\n用户的输入：\n原始提示词"},
			wantAbsent: []string{"额外要求："},
		},
		{
			name: "extra instructions land between reference and input",
			request: &GenerationPromptOptimizationRequest{
				ReferencePrompt: "电影感优化",
				Instructions:    "保持灰蓝色调",
			},
			wantParts: []string{
				"优化 prompt：\n电影感优化\n\n额外要求：\n保持灰蓝色调\n\n用户的输入：\n原始提示词",
			},
			wantSequence: []string{"优化 prompt：", "额外要求：", "用户的输入："},
		},
		{
			name:       "blank instructions are treated as absent",
			request:    &GenerationPromptOptimizationRequest{ReferencePrompt: "电影感优化", Instructions: "   "},
			wantParts:  []string{"优化 prompt：\n电影感优化\n\n用户的输入："},
			wantAbsent: []string{"额外要求："},
		},
		{
			name:    "previous shot context lands before the input",
			request: &GenerationPromptOptimizationRequest{ReferencePrompt: "电影感优化"},
			previousContext: buildPreviousShotContext(
				"镜01 4s｜雨",
				"## 镜01 4s｜雨\n时长：4秒\n动作：原动作",
				"## 镜01 4s｜雨\n时长：4秒\n动作：新动作",
			),
			wantParts: []string{
				"优化 prompt：\n电影感优化\n\n上一段剧情参考（上一个镜头的历史内容，仅用于衔接）：\n【上一段剧情】\n",
				"【优化前原文】\n## 镜01 4s｜雨\n时长：4秒\n",
				"【已保存的优化后提示词（参考）】\n## 镜01 4s｜雨\n时长：4秒\n动作：新动作\n",
				"\n\n用户的输入：\n原始提示词",
			},
			wantSequence: []string{"优化 prompt：", "上一段剧情参考", "【上一段剧情】", "【优化前原文】", "【已保存的优化后提示词", "用户的输入："},
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			prompt := promptOptimizationUserPrompt(test.request, "原始提示词", test.previousContext)
			for _, part := range test.wantParts {
				if !strings.Contains(prompt, part) {
					t.Fatalf("prompt = %q, want it to contain %q", prompt, part)
				}
			}
			for _, part := range test.wantAbsent {
				if strings.Contains(prompt, part) {
					t.Fatalf("prompt = %q, want it to omit %q", prompt, part)
				}
			}
			last := -1
			for _, part := range test.wantSequence {
				index := strings.Index(prompt, part)
				if index <= last {
					t.Fatalf("prompt = %q, want %q after the previous section", prompt, part)
				}
				last = index
			}
		})
	}
}
