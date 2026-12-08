// As fontes do modelo Editorial ficam aqui (fora das pastas de domínio) porque duas áreas usam:
// o site público e a prévia da tela Configurações › Site no CRM.
import localFont from "next/font/local";

const editorialSerif = localFont({
  src: [
    { path: "../../components/features/public-site/editorial/fonts/instrument-serif-latin.woff2", weight: "400", style: "normal" },
    { path: "../../components/features/public-site/editorial/fonts/instrument-serif-italic-latin.woff2", weight: "400", style: "italic" },
  ],
  variable: "--ed-serif",
  display: "swap",
  adjustFontFallback: "Times New Roman",
});

const editorialSans = localFont({
  src: "../../components/features/public-site/editorial/fonts/inter-latin.woff2",
  variable: "--ed-sans",
  weight: "300 500",
  display: "swap",
  preload: false,
});

const editorialMono = localFont({
  src: "../../components/features/public-site/editorial/fonts/jetbrains-mono-latin.woff2",
  variable: "--ed-mono",
  weight: "400",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
});

export const editorialFontClassName = `${editorialSerif.variable} ${editorialSans.variable} ${editorialMono.variable}`;

/** Only the serif, for CRM screens that preview the Editorial look. */
export const editorialSerifVariableClassName = editorialSerif.variable;
