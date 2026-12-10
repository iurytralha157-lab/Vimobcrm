"use client";

/* eslint-disable @next/next/no-img-element */

import { useState } from "react";

import { cn } from "@/lib/utils";
import { EDITORIAL_COLORS, SERIF } from "./SiteEditorSections";
import { LBL, SS, Seg } from "./site-editor-ui";
import type { SiteFormData } from "./site-editor-types";

const HEX = /^#(?:[\da-f]{3}|[\da-f]{6})$/i;
const color = (value: string, fallback: string) => (HEX.test(value || "") ? value : fallback);

/** "Prévia ao vivo" column, drawn exactly as the prototype's aside. Presentation only. */
export function SiteEditorPreview({ form, heroImage }: Readonly<{ form: SiteFormData; heroImage: string | null }>) {
  const [device, setDevice] = useState<"desk" | "mob">("desk");
  const ed = form.site_theme === "editorial";
  const dark = form.site_theme === "dark";
  const mob = device === "mob";
  const primary = color(form.primary_color, EDITORIAL_COLORS.accent);
  const secondary = color(form.secondary_color, EDITORIAL_COLORS.ink);
  const paper = color(form.background_color, ed ? EDITORIAL_COLORS.paper : "#FFFFFF");
  const ink = ed ? secondary : dark ? "#111" : secondary;
  const text = dark ? "#fff" : ed ? secondary : "#1A1A1A";
  const card = ed ? "#ffffff" : dark ? "#1c1c1c" : "#f3f4f6";
  const muted = dark ? "#444" : "#d9d9d9";
  const titleText = form.hero_title.trim();
  const name = form.site_title.trim() || "Sua imobiliária";
  const cards = (mob ? ["center"] : ["left center", "right center", "center bottom"]).map((pos, index) => ({ pos, price: ["R$ 1.890.000", "R$ 4.300.000", "R$ 3.200 /mês"][index] }));

  // Only shown while it fits beside the panel (menu 200 + panel 520 + preview 320 + two 20px gaps); it never drops below.
  return (
    <aside className="hidden min-w-0 max-w-[380px] flex-[1_1_320px] flex-col gap-[10px] @[1080px]:flex" aria-label="Prévia ao vivo">
      <div className="flex items-center justify-between gap-2">
        <span className={LBL}>Prévia ao vivo</span>
        <Seg label="Tamanho da prévia" width={170} value={device} options={[["desk", "Computador"], ["mob", "Celular"]]} onChange={setDevice} />
      </div>
      <div className="flex justify-center rounded-[8px] bg-[#f4f5f6] p-3 dark:bg-white/[.04]">
        <div className="overflow-hidden rounded-[6px] transition-[width] duration-[250ms]" style={{ width: mob ? 170 : "100%", background: paper }}>
          <div className="relative overflow-hidden" style={{ height: mob ? 210 : 170, background: ink }}>
            {heroImage ? <img src={heroImage} alt="" className="absolute inset-0 h-full w-full object-cover opacity-75" /> : null}
            <div className="absolute inset-0" style={{ background: "linear-gradient(180deg, rgba(0,0,0,.35), rgba(0,0,0,.05) 40%, rgba(0,0,0,.6))" }} />
            <div className="absolute left-[10px] right-[10px] top-2 flex items-center justify-between text-white">
              <span className={cn("truncate text-[12px]", ed && SERIF)}>{name}</span>
              <span className="flex h-3 shrink-0 items-center rounded-[3px] px-[6px] text-[6px] text-white" style={{ background: primary }}>Falar com corretor</span>
            </div>
            <div className="absolute bottom-[10px] left-[10px] right-[10px] flex flex-col gap-[6px] text-white">
              <span className={cn("leading-[1.05]", ed && SERIF)} style={{ fontSize: ed ? (mob ? 17 : 20) : (mob ? 14 : 16) }}>
                {titleText || <>Encontre o imóvel dos seus <em style={{ color: primary }}>sonhos</em>, com exclusividade.</>}
              </span>
              <span className="flex gap-[3px] rounded-[4px] p-1" style={{ background: ed ? paper : "#ffffff" }}>
                <span className="h-[10px] flex-1 rounded-[2px] bg-[rgba(15,23,42,.08)]" />
                <span className="h-[10px] flex-1 rounded-[2px] bg-[rgba(15,23,42,.08)]" />
                <span className="h-[10px] w-[22px] rounded-[2px]" style={{ background: ink }} />
              </span>
            </div>
          </div>
          <div className="flex flex-col gap-[6px] p-[10px]">
            <span className={cn("text-[12px]", ed && SERIF)} style={{ color: text }}>Imóveis de <em style={{ color: primary }}>destaque</em></span>
            <div className="grid gap-[5px]" style={{ gridTemplateColumns: `repeat(${mob ? 1 : 3}, minmax(0, 1fr))` }}>
              {cards.map((item) => (
                <div key={item.pos} className="overflow-hidden rounded-[4px]" style={{ background: card }}>
                  <div className="relative h-[34px] bg-[#c9bfae]">
                    {heroImage ? <img src={heroImage} alt="" className="block h-full w-full object-cover" style={{ objectPosition: item.pos }} /> : null}
                    <span className="absolute left-[3px] top-[3px] flex h-[7px] items-center rounded-[2px] px-[3px] text-[4px] text-white" style={{ background: primary }}>Destaque</span>
                  </div>
                  <div className="flex flex-col gap-[2px] p-1">
                    <span className="h-[3px] w-4/5 rounded-[2px]" style={{ background: muted }} />
                    <span className="text-[7px]" style={{ color: text }}>{item.price}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="h-[22px]" style={{ background: ink }} />
        </div>
      </div>
      <p className={SS}>A prévia muda na hora com modelo, cores, nome e título da capa. Os imóveis são de exemplo.</p>
    </aside>
  );
}
