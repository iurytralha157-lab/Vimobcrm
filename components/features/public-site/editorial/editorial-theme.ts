import type { CSSProperties } from "react";

import type { PublicSiteConfig } from "@/lib/api/public-site-server";
import { getThemeTokens } from "../public-site-utils";

/** Valor de `site_theme` que liga o modelo Editorial. */
export const EDITORIAL_SITE_THEME = "editorial";

export const EDITORIAL_DEFAULT_COLORS = Object.freeze({
  accent: "#E8772E",
  ink: "#121417",
  paper: "#F3F0EA",
});

const HEX_COLOR_PATTERN = /^#(?:[\da-f]{3}|[\da-f]{6})$/i;

export function isEditorialSite(site: Pick<PublicSiteConfig, "site_theme">) {
  return (site.site_theme || "").trim().toLowerCase() === EDITORIAL_SITE_THEME;
}

/**
 * Cores do modelo Editorial a partir da configuração do site:
 * - principal (primary_color) → destaque laranja dos botões e itálicos
 * - secundária (secondary_color) → o "preto" das faixas escuras, cabeçalho e textos
 * - fundo (background_color) → o fundo claro das páginas
 * Cores que deixariam o texto ilegível caem para o padrão do modelo.
 */
export function getEditorialColors(site: PublicSiteConfig) {
  const accent = pickColor(site.primary_color, EDITORIAL_DEFAULT_COLORS.accent);
  const inkCandidate = pickColor(site.secondary_color, EDITORIAL_DEFAULT_COLORS.ink);
  const paperCandidate = pickColor(site.background_color, EDITORIAL_DEFAULT_COLORS.paper);
  const ink = luminance(inkCandidate) <= 0.2 ? inkCandidate : EDITORIAL_DEFAULT_COLORS.ink;
  const paper = luminance(paperCandidate) >= 0.7 ? paperCandidate : EDITORIAL_DEFAULT_COLORS.paper;
  const accentForeground = contrast(accent, ink) >= contrast(accent, "#ffffff") ? ink : "#ffffff";

  return { accent, accentForeground, ink, paper };
}

/** Variáveis CSS do modelo + as variáveis --site-* usadas pelos componentes reaproveitados (formulário, favoritos, cookies). */
export function getEditorialStyle(site: PublicSiteConfig): CSSProperties {
  const colors = getEditorialColors(site);
  const tokens = getThemeTokens({
    ...site,
    site_theme: "light",
    background_color: colors.paper,
    card_color: "#ffffff",
    text_color: colors.ink,
    primary_color: colors.accent,
    secondary_color: colors.ink,
  });

  return {
    "--ed-ac": colors.accent,
    "--ed-ac-fg": colors.accentForeground,
    "--ed-ink": colors.ink,
    "--ed-paper": colors.paper,
    "--site-bg": colors.paper,
    "--site-fg": colors.ink,
    "--site-card": "#ffffff",
    "--site-card-fg": colors.ink,
    "--site-primary": colors.accent,
    "--site-primary-fg": colors.accentForeground,
    "--site-secondary": colors.ink,
    "--site-secondary-fg": colors.paper,
    "--site-accent": colors.accent,
    "--site-header": colors.ink,
    "--site-header-hover": "rgb(255 255 255 / 0.1)",
    "--site-header-fg": colors.paper,
    "--site-inverse": tokens.inverse,
    "--site-inverse-fg": tokens.inverseForeground,
    "--site-inverse-hover": tokens.inverseHover,
    "--site-modal-overlay": tokens.modalOverlay,
    "--site-on-dark": tokens.onDark,
    "--site-on-dark-muted": tokens.onDarkMuted,
    "--site-on-dark-soft": tokens.onDarkSoft,
    "--site-on-dark-soft-hover": tokens.onDarkSoftHover,
    "--site-overlay": tokens.overlay,
    "--site-overlay-soft": tokens.overlaySoft,
    "--site-overlay-strong": tokens.overlayStrong,
    "--site-whatsapp": tokens.whatsapp,
    "--site-whatsapp-fg": tokens.whatsappForeground,
  } as CSSProperties;
}

function pickColor(value: string | null | undefined, fallback: string) {
  const normalized = value?.trim();
  if (!normalized || !HEX_COLOR_PATTERN.test(normalized)) return fallback;
  if (normalized.length === 4) {
    return `#${normalized.slice(1).split("").map((c) => c + c).join("")}`.toLowerCase();
  }
  return normalized.toLowerCase();
}

function luminance(hex: string) {
  const value = pickColor(hex, "#000000").slice(1);
  const [r, g, b] = [0, 2, 4].map((offset) => {
    const channel = Number.parseInt(value.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(left: string, right: string) {
  const a = luminance(left);
  const b = luminance(right);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
