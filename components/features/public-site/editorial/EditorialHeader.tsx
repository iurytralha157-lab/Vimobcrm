"use client";

/* eslint-disable @next/next/no-img-element */

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

import { HeartGlyph } from "./editorial-ui";

export type EditorialNavItem = {
  href: string;
  label: string;
  match?: { path: string; finalidade?: string };
  external?: boolean;
  newTab?: boolean;
};

export function EditorialHeader({
  brand,
  city,
  contactHref,
  favoritesHref,
  glassFromStart = false,
  homeHref,
  logoHeight,
  logoUrl,
  logoWidth,
  navItems,
}: Readonly<{
  brand: string;
  city?: string | null;
  contactHref: string;
  favoritesHref: string;
  glassFromStart?: boolean;
  homeHref: string;
  logoHeight: number;
  logoUrl?: string;
  logoWidth: number;
  navItems: EditorialNavItem[];
}>) {
  const pathname = usePathname() || "";
  const searchParams = useSearchParams();
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const finalidade = (searchParams?.get("finalidade") || "").toLowerCase();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const isActive = (item: EditorialNavItem) => {
    if (!item.match) return false;
    if (!pathname.endsWith(item.match.path)) return false;
    if (item.match.finalidade === undefined) return true;
    return item.match.finalidade === finalidade;
  };

  const renderLink = (item: EditorialNavItem, className?: string) => {
    const active = isActive(item);
    const cls = [className, active ? "is-on" : ""].filter(Boolean).join(" ") || undefined;
    if (item.external) {
      return (
        <a key={item.href + item.label} className={cls} href={item.href} rel={item.newTab ? "noopener noreferrer" : undefined} target={item.newTab ? "_blank" : undefined}>
          {item.label}
        </a>
      );
    }
    return (
      <Link key={item.href + item.label} className={cls} href={item.href} aria-current={active ? "page" : undefined} onClick={() => setMenuOpen(false)}>
        {item.label}
      </Link>
    );
  };

  return (
    <header className={`ed-hdr${scrolled || glassFromStart || menuOpen ? " is-glass" : ""}`}>
      <div className="ed-wrap ed-hdr-in">
        <Link href={homeHref} aria-label={`${brand}, página inicial`} style={{ display: "flex", flexDirection: "column", lineHeight: 1, minWidth: 0 }}>
          {logoUrl ? (
            <img src={logoUrl} alt={brand} width={logoWidth} height={logoHeight} style={{ height: 44, width: "auto", maxWidth: 190, objectFit: "contain" }} decoding="async" fetchPriority="high" />
          ) : (
            <>
              <span className="ed-serif" style={{ fontSize: 30 }}>{brand}</span>
              {city ? <span className="ed-mono" style={{ fontSize: 9, opacity: 0.7, marginTop: 5 }}>{city}</span> : null}
            </>
          )}
        </Link>

        <nav className="ed-nav ed-hide-md" aria-label="Menu principal">
          {navItems.map((item) => renderLink(item))}
        </nav>

        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <Link className="ed-icon-btn" href={favoritesHref} aria-label="Favoritos">
            <HeartGlyph />
          </Link>
          <Link className="ed-btn ed-btn-ac ed-hide-md" href={contactHref} style={{ height: 44, fontSize: 13 }}>
            Falar com corretor <span className="ed-arr">→</span>
          </Link>
          <button
            type="button"
            className="ed-icon-btn ed-show-md"
            aria-expanded={menuOpen}
            aria-label={menuOpen ? "Fechar menu" : "Abrir menu"}
            onClick={() => setMenuOpen((value) => !value)}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              {menuOpen ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
            </svg>
          </button>
        </div>
      </div>

      {menuOpen ? (
        <nav className="ed-menu-panel ed-show-md" aria-label="Menu principal">
          {navItems.map((item) => renderLink(item))}
          <Link className="ed-btn ed-btn-ac" href={contactHref} style={{ marginTop: 6 }} onClick={() => setMenuOpen(false)}>
            Falar com corretor
          </Link>
        </nav>
      ) : null}
    </header>
  );
}
