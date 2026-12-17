package teams

import (
	"errors"
	"testing"
)

// Deleting a team is only blocked by a queue that is still switched on, and the
// block must keep matching the older ErrTeamInUse checks.
func TestTeamInActiveQueueErrorNamesQueueAndWrapsInUse(t *testing.T) {
	var err error = &TeamInActiveQueueError{Queues: "EQUIPE PRONTOS"}
	if !errors.Is(err, ErrTeamInUse) {
		t.Fatal("active queue block must still be ErrTeamInUse")
	}
	var inUse *TeamInActiveQueueError
	if !errors.As(err, &inUse) || inUse.Queues != "EQUIPE PRONTOS" {
		t.Fatalf("queue name lost: %v", err)
	}
}
