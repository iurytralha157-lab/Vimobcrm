import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

function readScheduleSource(path: string) {
  return readFileSync(resolve(process.cwd(), path), "utf8");
}

test("routes attendance appointment timing changes through explicit rescheduling", () => {
  const sheetSource = readScheduleSource(
    "components/features/schedule/EventSheet.tsx",
  );
  const sectionsSource = readScheduleSource(
    "components/features/schedule/event-sheet/EventFormSections.tsx",
  );

  assert.match(
    sheetSource,
    /preservesAppointmentTiming\s*=\s*isExisting\s*&&\s*requiresAttendanceOutcome/,
  );
  assert.match(
    sheetSource,
    /preserveAppointmentTiming:\s*preservesAppointmentTiming/,
  );
  // Timing stays locked unless "Remarcar" is chosen in "Como foi?".
  assert.match(
    sheetSource,
    /timingLocked\s*=\s*preservesAppointmentTiming\s*&&\s*!rescheduling/,
  );
  assert.match(sheetSource, /timingLocked=\{timingLocked\}/);
  assert.match(sheetSource, /rescheduleEvent\.mutateAsync\(/);
  assert.match(
    sectionsSource,
    /Para mudar o dia ou o horário, use “Remarcar” em “Como foi\?”/,
  );
  assert.match(sectionsSource, /value=\{reminderValue\}/);
  assert.match(sectionsSource, /Como foi\?/);
});

test("keeps calendar drag and resize away from attendance appointments", () => {
  const calendarSource = readScheduleSource(
    "components/features/schedule/CalendarView.tsx",
  );

  assert.match(calendarSource, /const isEventTimingEditable = useCallback/);
  assert.match(
    calendarSource,
    /!isAttendanceScheduleType\(event\.event_type\)/,
  );
  assert.match(
    calendarSource,
    /if \(!isEventTimingEditable\(scheduleEvent\)\) return/,
  );
  assert.doesNotMatch(calendarSource, /editable=\{isEventEditable\(event\)\}/);
});
