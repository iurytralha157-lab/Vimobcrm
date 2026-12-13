"use client";

import type { ComponentProps } from "react";
import { Clock3, History, IdCard, ListChecks, Users, type LucideIcon } from "lucide-react";

import { EditorDialogShell, EditorDialogWorkspace } from "@/components/shared/forms/EditorDialogWorkspace";

import { TEAM_ICON_BLOCK } from "./team-editor-ui";

/* The team editor uses the shared management pop-up (format of the new lead form). */
const STEP_ICONS: Record<string, LucideIcon> = {
  identity: IdCard,
  members: Users,
  schedule: Clock3,
  review: ListChecks,
  history: History,
};

const TEAM_LEADING = (
  <span className={`${TEAM_ICON_BLOCK} h-[34px] w-[34px]`}>
    <Users className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
  </span>
);

/** Loading, error and no-access states, in the same pop-up. */
export function TeamEditorDialogShell(props: Omit<ComponentProps<typeof EditorDialogShell>, "subtitle" | "leading">) {
  return <EditorDialogShell {...props} subtitle="Gestão › Equipes" leading={TEAM_LEADING} />;
}

export function TeamEditorWorkspace({ steps, ...props }: ComponentProps<typeof EditorDialogWorkspace>) {
  return <EditorDialogWorkspace {...props} steps={steps.map((step) => ({ ...step, icon: step.icon ?? STEP_ICONS[step.id] }))} />;
}
