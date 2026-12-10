import type { ReactNode } from "react";

import type { SiteExtraSocialKey } from "@/lib/site/site-extras";

/** Stroke drawings (24×24 viewBox) of the networks added after the first four; the shells wrap them in their own svg. */
export const EXTRA_SOCIAL_ICONS: Record<SiteExtraSocialKey, ReactNode> = {
  tiktok: <path d="M14 4v10.5a3.5 3.5 0 1 1-3.5-3.5M14 4c.4 2.3 2 4 4.5 4.3" />,
  x: <path d="M4 4l16 16M20 4 4 20" />,
  threads: <><circle cx="12" cy="12" r="3.2" /><path d="M15.2 9v4.2a2.3 2.3 0 0 0 4.3 1A8 8 0 1 0 16 19" /></>,
  pinterest: <><circle cx="12" cy="12" r="9" /><path d="M11 17V8h2a2.5 2.5 0 0 1 0 5h-2" /></>,
  telegram: <path d="M21 4 3 11l6 2.2M21 4l-3.5 15L9 13.2M21 4 9 13.2V19l3.2-3.6" />,
};
