"use client";

/* eslint-disable @next/next/no-img-element */

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";

import { WhatsAppGlyph } from "./editorial-ui";

export type EditorialSpotlightItem = {
  id: string;
  href: string;
  code: string;
  type: string;
  neighborhood: string;
  title: string;
  location: string;
  price: string;
  pricePrefix: string;
  priceSuffix: string;
  extra: string;
  purpose: string;
  image: string;
  photos: number;
  stats: Array<{ label: string; value: string }>;
};

const INTERVAL = 6000;

export function EditorialSpotlight({
  contactHref,
  items,
}: Readonly<{
  contactHref: string;
  items: EditorialSpotlightItem[];
}>) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const timer = useRef<number | null>(null);
  const total = items.length;

  const go = useCallback((next: number) => setIndex(((next % total) + total) % total), [total]);

  useEffect(() => {
    if (total < 2 || paused) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return;
    timer.current = window.setTimeout(() => go(index + 1), INTERVAL);
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [go, index, paused, total]);

  if (total === 0) return null;
  const item = items[index];

  return (
    <div onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      <div className="ed-rv" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 24, flexWrap: "wrap", marginBottom: 40 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <span className="ed-mono" style={{ color: "var(--ed-ac)" }}>Selecionados pela equipe</span>
          <h2 className="ed-serif ed-h2" style={{ margin: 0, fontSize: 48, lineHeight: 1 }}>Imóveis de <em>destaque</em>.</h2>
        </div>
        {total > 1 ? (
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="ed-icon-btn" onClick={() => go(index - 1)} aria-label="Destaque anterior">←</button>
            <button type="button" className="ed-icon-btn" onClick={() => go(index + 1)} aria-label="Próximo destaque">→</button>
          </div>
        ) : null}
      </div>

      <div key={item.id} className="ed-split" style={{ display: "grid", gridTemplateColumns: "1.35fr 1fr", gap: 48, alignItems: "center" }} aria-live="polite">
        <Link href={item.href} className="ed-ph ed-swap-img" style={{ display: "block", aspectRatio: "16 / 11" }} aria-label={`Ver ${item.title}`}>
          {item.image ? <img src={item.image} alt="" loading="lazy" decoding="async" /> : <span className="ed-ph-empty ed-mono">Sem foto</span>}
          <span style={{ position: "absolute", left: 16, top: 16, zIndex: 2, display: "flex", gap: 6 }}>
            <span className="ed-tag ed-tag-ac">Destaque</span>
            <span className="ed-tag">{item.purpose}</span>
          </span>
          {item.photos > 1 ? <span className="ed-mono" style={{ position: "absolute", right: 16, bottom: 14, zIndex: 2, color: "#fff" }}>{item.photos} fotos</span> : null}
        </Link>
        <div className="ed-swap" style={{ display: "flex", flexDirection: "column", gap: 22, minWidth: 0 }}>
          <span className="ed-mono ed-muted-d ed-t1">{[item.code, item.type, item.neighborhood].filter(Boolean).join(" · ")}</span>
          <h3 className="ed-serif ed-spotlight-title">{item.title}</h3>
          {item.location ? <span className="ed-muted-d" style={{ fontSize: 14 }}>{item.location}</span> : null}
          {item.stats.length > 0 ? (
            <div style={{ display: "grid", gridTemplateColumns: `repeat(${item.stats.length}, minmax(0, 1fr))`, borderTop: "1px solid var(--ed-line-d)", borderBottom: "1px solid var(--ed-line-d)" }}>
              {item.stats.map((stat) => (
                <div key={stat.label} style={{ padding: "16px 0" }}>
                  <div className="ed-serif" style={{ fontSize: 30, lineHeight: 1 }}>{stat.value}</div>
                  <div className="ed-mono ed-muted-d" style={{ marginTop: 6, fontSize: 10 }}>{stat.label}</div>
                </div>
              ))}
            </div>
          ) : null}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 16 }}>
            <div>
              <span className="ed-mono ed-muted-d">{item.pricePrefix || "Valor"}</span>
              <div className="ed-serif" style={{ fontSize: 42, lineHeight: 1.05, whiteSpace: "nowrap" }}>
                {item.price}
                {item.priceSuffix ? <span className="ed-muted-d" style={{ fontSize: 16 }}> {item.priceSuffix}</span> : null}
              </div>
            </div>
            {item.extra ? <span className="ed-muted-d" style={{ fontSize: 13, whiteSpace: "nowrap", paddingBottom: 6 }}>{item.extra}</span> : null}
          </div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <Link className="ed-btn ed-btn-ac" href={item.href}>Conhecer o imóvel <span className="ed-arr">→</span></Link>
            <Link className="ed-btn ed-btn-wa" href={contactHref}><WhatsAppGlyph /> Falar com corretor</Link>
          </div>
        </div>
      </div>

      {total > 1 ? (
        <div style={{ display: "flex", gap: 10, marginTop: 36, alignItems: "center" }}>
          {items.map((entry, position) => (
            <button
              key={entry.id}
              type="button"
              className={`ed-bar${position === index ? (paused ? " is-done" : " is-on") : position < index ? " is-done" : ""}`}
              onClick={() => go(position)}
              aria-label={`Ir para o destaque ${position + 1}`}
              aria-current={position === index ? "true" : undefined}
            >
              <i />
            </button>
          ))}
          <span className="ed-mono ed-muted-d" style={{ marginLeft: 10 }}>
            {String(index + 1).padStart(2, "0")} / {String(total).padStart(2, "0")}
          </span>
        </div>
      ) : null}
    </div>
  );
}
