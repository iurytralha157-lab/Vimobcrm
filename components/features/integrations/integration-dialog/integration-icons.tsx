import { Svg } from "@/components/shared/settings-ui/settings-ui";

/** Header and section icons of the integration pop-ups (inline strokes at 1.6, like the settings standard). */
export const INTEGRATION_ICONS = {
  chart: <Svg size={17}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></Svg>,
  search: <Svg size={17}><path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-4.3-4.3" /></Svg>,
  tag: <Svg size={17}><path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9zM7.5 7.5h.01" /></Svg>,
  calendar: <Svg size={17}><path d="M4 6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v14H4zM4 10h16M8 3v4M16 3v4" /></Svg>,
  webhook: <Svg size={17}><path d="M9 17a4 4 0 1 1-3.5-6M12 7a4 4 0 1 1 6.9 2.8M15 17h5M18.5 13.5l-3.5 3.5M9 17l3-10M15 17a4 4 0 0 0 4 4" /></Svg>,
  code: <Svg size={17}><path d="M8 8l-5 4 5 4M16 8l5 4-5 4M14 4l-4 16" /></Svg>,
  sparkle: <Svg size={17}><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z" /></Svg>,
  inbox: <Svg><path d="M3 13h5l1 3h6l1-3h5M5 5h14l2 8v6H3v-6z" /></Svg>,
  send: <Svg><path d="M21 3L10 14M21 3l-7 18-4-7-7-4z" /></Svg>,
  list: <Svg><path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" /></Svg>,
  reply: <Svg><path d="M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3" /></Svg>,
  shield: <Svg><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" /></Svg>,
  book: <Svg><path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 19V5M8 7h7" /></Svg>,
  plug: <Svg><path d="M9 7V3M15 7V3M7 7h10v4a5 5 0 0 1-10 0zM12 16v5" /></Svg>,
  check: <Svg><path d="M5 12l5 5 9-10" /></Svg>,
} as const;
