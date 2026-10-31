package app

import (
	"context"
	"time"
)

const (
	defaultGenerationWorkerInterval = 20 * time.Second
	defaultGenerationWorkerLimit    = 5
)

func (handler *apiHandler) startGenerationWorker(config Config) {
	interval := config.GenerationWorkerInterval
	if interval <= 0 {
		interval = defaultGenerationWorkerInterval
	}
	limit := config.GenerationWorkerLimit
	if limit <= 0 {
		limit = defaultGenerationWorkerLimit
	}

	ctx := handler.shutdownContext()
	handler.workers.Add(1)
	go func() {
		defer handler.workers.Done()
		timer := time.NewTimer(2 * time.Second)
		defer timer.Stop()
		recovered := false

		for {
			select {
			case <-ctx.Done():
				return
			case <-timer.C:
				// 进程启动后的第一次 tick 负责接管被重启中断的异步批次：
				// queued 项重新排队，提交中的项标记为结果未知（S1）。
				if !recovered {
					recovered = true
					handler.generation.RecoverGenerationBatches(ctx)
				}
				handler.pollPendingGenerationTasks(ctx, limit)
				timer.Reset(interval)
			}
		}
	}()
}

func (handler *apiHandler) pollPendingGenerationTasks(ctx context.Context, limit int) {
	handler.generation.PollPendingGenerationTasks(ctx, limit)
}

func (handler *apiHandler) pollGenerationTask(ctx context.Context, task generationTaskRecord) {
	handler.generation.PollGenerationTask(ctx, task)
}
