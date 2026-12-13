"use client";

import { useSearchParams } from "next/navigation";

import DistributionQueueEditorScreen from "./DistributionQueueEditorScreen";

/**
 * Opens the queue editor as a pop-up over Gestão › Distribuição, without leaving the page:
 * `?tab=distribution&queue=new` creates and `?tab=distribution&queue=<id>` edits.
 */
export function DistributionQueueEditorOverlay() {
  const searchParams = useSearchParams();
  const queue = searchParams.get("queue");
  if (!queue || searchParams.get("tab") !== "distribution") return null;
  return queue === "new"
    ? <DistributionQueueEditorScreen key="new" mode="create" embedded />
    : <DistributionQueueEditorScreen key={queue} mode="edit" queueId={queue} embedded />;
}
