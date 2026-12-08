package app

import (
	"context"
	"time"
)

// HTTP drains for at most ten seconds before App.Close. Swarm allows 140s.
const workerDrainBudget = 120 * time.Second

type workerExit struct {
	name string
	done <-chan struct{}
}

func awaitWorkerDrain(ctx context.Context, workers []workerExit) []string {
	var pending []string
	for _, worker := range workers {
		if worker.done == nil {
			continue
		}
		select {
		case <-worker.done:
			continue
		default:
		}
		select {
		case <-worker.done:
		case <-ctx.Done():
			select {
			case <-worker.done:
			default:
				pending = append(pending, worker.name)
			}
		}
	}
	return pending
}
