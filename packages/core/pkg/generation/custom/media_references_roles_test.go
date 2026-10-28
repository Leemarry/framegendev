package custom

import (
	"strings"
	"testing"

	"github.com/mediago-dev/mediago-drama/packages/core/pkg/generation"
)

// referenceRoleAt 的语义：声明了角色词表就按上传顺序取词表，没声明只能编号。
func TestReferenceRoleAt(t *testing.T) {
	cases := []struct {
		name     string
		declared []string
		index    int
		want     string
	}{
		{name: "声明词表按顺序取", declared: []string{"角色A", "角色B"}, index: 1, want: "角色B"},
		{name: "没声明词表退回序号", declared: nil, index: 0, want: "image_1"},
		{name: "超出词表退回序号", declared: []string{"角色A"}, index: 2, want: "image_3"},
		{name: "空词条退回序号", declared: []string{"", "角色B"}, index: 0, want: "image_1"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			m := Model{Capabilities: &Capabilities{Params: CapabilityParams{ReferenceRoles: tc.declared}}}
			if got := referenceRoleAt(m, tc.index); got != tc.want {
				t.Fatalf("referenceRoleAt(%v, %d) = %q, want %q", tc.declared, tc.index, got, tc.want)
			}
		})
	}
}

// 带角色的参考字段必须配角色词表，否则「哪张图是哪个角色」只能靠猜。
func TestAsyncMediaProblemRequiresReferenceRoles(t *testing.T) {
	model := func(roles []string) Model {
		return Model{
			ID:           "relay-video",
			Name:         "中转视频",
			Kind:         generation.KindVideo,
			Generation:   true,
			Protocol:     Videos,
			SubmitPath:   "/v1/submit",
			PollPath:     "/v1/poll/{id}",
			Wire:         &Wire{ImageWithRolesField: "image_with_roles"},
			Capabilities: &Capabilities{Params: CapabilityParams{ReferenceRoles: roles}},
		}
	}
	if problem := asyncMediaProblem(model(nil)); !strings.Contains(problem, "referenceRoles") {
		t.Fatalf("缺少 referenceRoles 应被拒绝，实际返回 %q", problem)
	}
	if problem := asyncMediaProblem(model([]string{"角色A", "角色B"})); strings.Contains(problem, "referenceRoles") {
		t.Fatalf("声明了 referenceRoles 不应报该错，实际返回 %q", problem)
	}
}
