package generation

import (
	"testing"
	"time"
)

// 软超时必须「标记但不丢弃」：10 分钟后状态变 timeout（界面停止转圈），
// 任务仍在轮询队列里；只有 90 分钟硬超时才真正停止查询。
func TestBackgroundVideoGenerationExpired(t *testing.T) {
	now := time.Date(2026, 10, 24, 12, 0, 0, 0, time.UTC)
	cases := []struct {
		name string
		age  time.Duration
		soft bool
		hard bool
	}{
		{"刚提交", 2 * time.Minute, false, false},
		{"实测 7 分钟仍在跑", 7 * time.Minute, false, false},
		{"刚到 10 分钟", 10 * time.Minute, true, false},
		{"15 分钟才出片", 15 * time.Minute, true, false},
		{"接近硬超时", 89 * time.Minute, true, false},
		{"超过硬超时", 90 * time.Minute, true, true},
	}

	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			task := GenerationTaskRecord{CreatedAt: now.Add(-test.age).Format(time.RFC3339Nano)}
			soft, hard := backgroundVideoGenerationExpired(task, now)
			if soft != test.soft || hard != test.hard {
				t.Fatalf("age=%v 期望 soft=%v hard=%v，实际 soft=%v hard=%v", test.age, test.soft, test.hard, soft, hard)
			}
		})
	}
}

// 时间戳读不出来时不能误判超时，否则一条脏数据就会让任务被提前判死。
func TestBackgroundVideoGenerationExpiredIgnoresBrokenTimestamp(t *testing.T) {
	soft, hard := backgroundVideoGenerationExpired(GenerationTaskRecord{CreatedAt: "not-a-time"}, time.Now())
	if soft || hard {
		t.Fatalf("时间戳非法时不应判超时，实际 soft=%v hard=%v", soft, hard)
	}
}
