package documents

import "testing"

const storyboardOptimizeSampleSegment = `## 镜02 4s｜风铃响·她进门

景别：中景
视角：平视
运镜：固定
时长：4秒
动作：她推门进来，停在门槛上。
台词：无台词
场景：老宅堂屋
空间锚点：门在画左，八仙桌在画右
在场角色：她
画外声音：风铃
空间起点：她=门外
道具起点：无
衔接：连续
空间终点：她=门槛内
道具终点：无
画幅：9:16
光线：午后侧光
参考用途：角色参考`

func TestStoryboardFieldValue(t *testing.T) {
	t.Run("standard field", func(t *testing.T) {
		value, ok := StoryboardFieldValue(storyboardOptimizeSampleSegment, "衔接")
		if !ok || value != "连续" {
			t.Fatalf("value = %q, ok = %v", value, ok)
		}
	})

	t.Run("bullet and indent", func(t *testing.T) {
		segment := "  - 动作：她回头。\n\t* 衔接：换场（门口）"
		if value, ok := StoryboardFieldValue(segment, "动作"); !ok || value != "她回头。" {
			t.Fatalf("action = %q, ok = %v", value, ok)
		}
		if value, ok := StoryboardFieldValue(segment, "衔接"); !ok || value != "换场（门口）" {
			t.Fatalf("continuity = %q, ok = %v", value, ok)
		}
	})

	t.Run("prose colon is not a field", func(t *testing.T) {
		if value, ok := StoryboardFieldValue("她说：进来吧。", "衔接"); ok {
			t.Fatalf("value = %q, want not found", value)
		}
	})

	t.Run("extra fields stay readable", func(t *testing.T) {
		segment := "景别：中景\n时长：4秒\n画内：2人；顾晚=画中偏右\n机位：柜台内侧｜主体：顾晚\n演法：句尾压重\n动作：她进门。"
		if value, ok := StoryboardFieldValue(segment, "动作"); !ok || value != "她进门。" {
			t.Fatalf("action = %q, ok = %v", value, ok)
		}
		if value, ok := StoryboardFieldValue(segment, "时长"); !ok || value != "4秒" {
			t.Fatalf("duration = %q, ok = %v", value, ok)
		}
	})
}

func TestIsStoryboardSegmentTitle(t *testing.T) {
	tests := []struct {
		title string
		want  bool
	}{
		{title: "镜02 4s｜风铃响·她进门", want: true},
		{title: "## 镜02 4s｜风铃响·她进门", want: true},
		{title: "段01 8s｜檐雨·上弦", want: true},
		{title: "总览", want: false},
		{title: "镜02 4s 没有分隔符", want: false},
		{title: "备注：镜02 4s｜风铃响·她进门", want: false},
	}
	for _, test := range tests {
		if got := IsStoryboardSegmentTitle(test.title); got != test.want {
			t.Fatalf("IsStoryboardSegmentTitle(%q) = %v, want %v", test.title, got, test.want)
		}
	}
}
