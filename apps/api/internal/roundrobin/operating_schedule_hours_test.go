package roundrobin

import (
	"errors"
	"strings"
	"testing"
)

func weekOfHours(active func(day int) map[string]any) map[string]any {
	days := make([]any, 0, 7)
	for day := 0; day < 7; day++ {
		days = append(days, active(day))
	}
	return map[string]any{"version": 1, "timezone": "America/Sao_Paulo", "days": days}
}

func businessDay(day int) map[string]any {
	if day == 0 {
		return map[string]any{"day_of_week": day, "is_active": false, "is_all_day": false, "start_time": nil, "end_time": nil}
	}
	return map[string]any{"day_of_week": day, "is_active": true, "is_all_day": false, "start_time": "08:00", "end_time": "18:00"}
}

func TestQueueHoursAreValidatedLikeTheCalendarButChangeNothingElse(t *testing.T) {
	settings, err := normalizeOperatingSchedule(map[string]any{"ignore_availability": true, "distribution_hours": weekOfHours(businessDay)})
	if err != nil {
		t.Fatal(err)
	}
	if _, managed := settings["operating_schedule"]; managed {
		t.Fatal("queue hours never turn the queue into a calendar queue")
	}
	if settings["ignore_availability"] != true {
		t.Fatal("queue hours leave the other queue settings alone")
	}
	hours, ok := settings["distribution_hours"].(weeklySchedule)
	if !ok || len(hours.Days) != 7 || hours.Timezone != "America/Sao_Paulo" {
		t.Fatalf("hours=%#v", settings["distribution_hours"])
	}
}

func TestQueueHoursCanBeRemovedAndAreNeverMixedWithTheCalendar(t *testing.T) {
	settings, err := normalizeOperatingSchedule(map[string]any{"distribution_hours": nil})
	if err != nil {
		t.Fatal(err)
	}
	if _, kept := settings["distribution_hours"]; kept {
		t.Fatal("null removes the hours")
	}
	_, err = normalizeOperatingSchedule(map[string]any{
		"operating_schedule": weekOfHours(businessDay), "distribution_hours": weekOfHours(businessDay),
	})
	if !errors.Is(err, ErrInvalidInput) || !strings.Contains(err.Error(), "cannot be combined") {
		t.Fatalf("err=%v", err)
	}
}

func TestQueueHoursRejectIncompleteOrAlwaysClosedWeeks(t *testing.T) {
	closed := func(day int) map[string]any {
		return map[string]any{"day_of_week": day, "is_active": false, "is_all_day": false, "start_time": nil, "end_time": nil}
	}
	cases := map[string]any{
		"always closed": weekOfHours(closed),
		"missing zone":  map[string]any{"version": 1, "timezone": "", "days": weekOfHours(businessDay)["days"]},
		"unknown zone":  map[string]any{"version": 1, "timezone": "Mars/Olympus", "days": weekOfHours(businessDay)["days"]},
		"six days":      map[string]any{"version": 1, "timezone": "America/Sao_Paulo", "days": weekOfHours(businessDay)["days"].([]any)[:6]},
		"same start, end": weekOfHours(func(day int) map[string]any {
			return map[string]any{"day_of_week": day, "is_active": true, "is_all_day": false, "start_time": "09:00", "end_time": "09:00"}
		}),
		"not an object": "08:00-18:00",
	}
	for name, hours := range cases {
		if _, err := normalizeOperatingSchedule(map[string]any{"distribution_hours": hours}); !errors.Is(err, ErrInvalidInput) || !strings.Contains(err.Error(), "distribution_hours") {
			t.Fatalf("%s: err=%v", name, err)
		}
	}
}
