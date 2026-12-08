/** Dashboard-only density; the shared shell and sidebar keep their dimensions. */
export const DASHBOARD_LAYOUT = {
  desktopBreakpointPx: 1024,
  desktopFirstRow: "grid h-[calc(100dvh-9rem)] min-h-[540px] shrink-0 grid-cols-12 gap-3 min-[1441px]:min-h-[620px] max-[1440px]:max-h-[600px] [@media(max-height:800px)]:min-h-[540px] [@media(max-height:800px)]:max-h-[600px]",
  mobileEvolution: "h-[clamp(280px,45dvh,360px)]",
  mobileFunnel: "h-[clamp(280px,42dvh,360px)]",
  mobileSources: "h-[clamp(320px,48dvh,390px)]",
} as const;

export const DASHBOARD_TOOLTIP_SURFACE =
  "max-w-[min(280px,calc(100vw-32px))] rounded-[8px] bg-[var(--app-surface-solid)] px-3 py-2 text-[11px] font-light leading-4 text-[var(--app-text-primary)] shadow-md dark:shadow-md";

// Darken the theme accent for small labels and actions with white text.
export const DASHBOARD_CONTRAST = {
  accent: "bg-[color-mix(in_srgb,var(--primary)_76%,black)] text-primary-foreground",
  accentHover: "hover:bg-[color-mix(in_srgb,var(--primary)_66%,black)]",
  accentText: "text-[color-mix(in_srgb,var(--primary)_72%,black)] dark:text-[color-mix(in_srgb,var(--primary)_86%,white)]",
  dialogAccent: "bg-vimob-accent text-primary-foreground",
  dialogAccentHover: "hover:bg-vimob-accent/90",
} as const;
