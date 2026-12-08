import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

function read(path: string) {
  return readFileSync(resolve(process.cwd(), path), "utf8");
}

test("locks only the event type when attendance history requires lineage", () => {
  const sheet = read("components/features/schedule/EventSheet.tsx");
  const sections = read(
    "components/features/schedule/event-sheet/EventFormSections.tsx",
  );

  // The type chips honor the lineage lock; the title only follows the form lock.
  assert.match(sheet, /<EventTypeSection[\s\S]*?typeLocked=\{hasAttendanceHistoryLink\}/);
  assert.match(sheet, /<EventTitleField[\s\S]*?disabled=\{draftLocked\}/);
  const typeStart = sections.indexOf("export function EventTypeSection");
  const titleStart = sections.indexOf("export function EventTitleField");
  assert.notEqual(typeStart, -1);
  assert.notEqual(titleStart, -1);
  assert.match(sections.slice(typeStart, titleStart), /typeLocked && type !== value/);
  assert.doesNotMatch(
    sections.slice(titleStart, sections.indexOf("/* ----", titleStart)),
    /typeLocked/,
  );
  assert.match(sections, /data-tour="agenda-event-title"/);
  assert.match(sections, /data-tour="agenda-event-type"/);
});
