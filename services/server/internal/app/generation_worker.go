package app

import (
	"context"
	"log/slog"
	"time"
)

const (
	defaultGenerationWorkerInterval = 20 * time.Second
	defaultGenerationWorkerLimit    = 5
)

func (handler *apiHandler) startGenerationWorker(config Config) {
	startedAt := time.Now().UTC()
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
				// 暂停未提交项，提交中的项标记为结果未知。
				if !recovered {
					if err := handler.generation.RecoverInterruptedImageTasks(startedAt); err != nil {
						slog.Error("recovering interrupted image tasks failed", "error", err)
					} else {
						recovered = true
						handler.generation.RecoverGenerationBatches(startedAt)
					}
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
