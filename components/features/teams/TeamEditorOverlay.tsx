"use client";

import { useSearchParams } from "next/navigation";

import TeamEditorScreen from "./TeamEditorScreen";

/**
 * Opens the team editor as a pop-up over Gestão › Equipes, without leaving the page:
 * `?tab=teams&team=new` creates (with `&from=<id>`, as a copy of that team) and
 * `?tab=teams&team=<id>` edits. Closing drops the parameters.
 */
export function TeamEditorOverlay() {
  const searchParams = useSearchParams();
  const team = searchParams.get("team");
  if (!team || searchParams.get("tab") !== "teams") return null;
  const from = searchParams.get("from") || undefined;
  return team === "new"
    ? <TeamEditorScreen key={`new:${from ?? ""}`} mode="create" duplicateFromId={from} embedded />
    : <TeamEditorScreen key={team} mode="edit" teamId={team} embedded />;
}
