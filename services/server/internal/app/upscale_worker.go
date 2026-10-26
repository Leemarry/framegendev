package app

import (
	"time"
)

const (
	defaultUpscaleWorkerInterval = 10 * time.Second
	defaultUpscaleWorkerLimit    = 5
)

// startUpscaleWorker 让超分任务不再依赖前端轮询。
//
// 原来任务只在前端调 Get 时推进：用户刷新或关掉页面就没人推，
// 微服务算完的图不会下载入库，画布节点一直停在「生成中」。
// 这里按固定周期把未完成任务推进一轮，前端在不在都能收敛到终态。
func (handler *apiHandler) startUpscaleWorker() {
	if handler.upscale == nil {
		return
	}
	ctx := handler.shutdownContext()
	handler.workers.Add(1)
	go func() {
		defer handler.workers.Done()
		timer := time.NewTimer(5 * time.Second)
		defer timer.Stop()

		for {
			select {
			case <-ctx.Done():
				return
			case <-timer.C:
				handler.upscale.ResumeUnfinished(ctx, defaultUpscaleWorkerLimit)
				timer.Reset(defaultUpscaleWorkerInterval)
			}
		}
	}()
}
