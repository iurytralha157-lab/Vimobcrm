"use client";

/* eslint-disable @next/next/no-img-element */

import { useEffect, useRef, useState, type KeyboardEvent } from "react";

export function EditorialGallery({
  hasTour,
  hasVideo,
  images,
  title,
}: Readonly<{
  hasTour?: boolean;
  hasVideo?: boolean;
  images: string[];
  title: string;
}>) {
  const [index, setIndex] = useState(0);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const total = images.length;
  const open = lightboxIndex !== null;
  const activePhoto = lightboxIndex ?? index;

  function go(next: number) {
    const position = (next + total) % total;
    if (open) setLightboxIndex(position);
    else setIndex(position);
  }

  function closeGallery() {
    setIndex(activePhoto);
    setLightboxIndex(null);
  }

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    const trigger = triggerRef.current;
    document.body.style.overflow = "hidden";
    requestAnimationFrame(() => dialogRef.current?.focus());
    return () => {
      document.body.style.overflow = previous;
      trigger?.focus();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const active = stripRef.current?.querySelector<HTMLElement>(`[data-index="${activePhoto}"]`);
    active?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [activePhoto, open]);

  const onDialogKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") { event.preventDefault(); closeGallery(); }
    if (event.key === "ArrowRight") { event.preventDefault(); go(activePhoto + 1); }
    if (event.key === "ArrowLeft") { event.preventDefault(); go(activePhoto - 1); }
  };

  if (total === 0) {
    return (
      <div className="ed-ph" style={{ height: 420 }}>
        <span className="ed-ph-empty ed-mono">Fotos em breve</span>
      </div>
    );
  }

  const side = [1, 2, 3, 4].map((offset) => (index + offset) % total).filter((position, i, list) => total > 1 && list.indexOf(position) === i && position !== index);

  return (
    <>
      <div className={`ed-gallery-grid${side.length ? " has-thumbs" : ""}`}>
        <div className="ed-gallery-cover">
          <button ref={triggerRef} type="button" className="ed-ph" onClick={() => setLightboxIndex(index)} aria-label={`Abrir galeria com ${total} fotos`} style={{ position: "absolute", inset: 0, width: "100%", border: 0, padding: 0, cursor: "zoom-in" }}>
            <img src={images[index]} alt={`${title} — foto ${index + 1} de ${total}`} decoding="async" fetchPriority={index === 0 ? "high" : undefined} />
          </button>
          {hasTour || hasVideo ? (
            <div style={{ position: "absolute", left: 16, top: 16, display: "flex", gap: 6, zIndex: 2, pointerEvents: "none" }}>
              {hasTour ? <span className="ed-tag">Tour 360°</span> : null}
              {hasVideo ? <span className="ed-tag">Vídeo</span> : null}
            </div>
          ) : null}
          {total > 1 ? (
            <div style={{ position: "absolute", right: 16, bottom: 14, zIndex: 3, display: "flex", gap: 6, alignItems: "center" }}>
              <span className="ed-tag" style={{ background: "color-mix(in srgb, var(--ed-ink) 70%, transparent)", color: "#fff" }}>{index + 1} / {total}</span>
              <button type="button" className="ed-icon-btn" onClick={() => go(index - 1)} aria-label="Foto anterior" style={{ width: 40, height: 40, background: "var(--ed-paper)", color: "var(--ed-ink)" }}>←</button>
              <button type="button" className="ed-icon-btn" onClick={() => go(index + 1)} aria-label="Próxima foto" style={{ width: 40, height: 40, background: "var(--ed-paper)", color: "var(--ed-ink)" }}>→</button>
            </div>
          ) : null}
        </div>
        {side.map((position, i) => (
          <button key={position} type="button" className="ed-ph ed-gallery-thumb" onClick={() => setLightboxIndex(position)} aria-label={`Ver foto ${position + 1}`} style={{ border: 0, padding: 0, cursor: "zoom-in" }}>
            <img src={images[position]} alt="" loading="lazy" decoding="async" fetchPriority="low" />
            {i === side.length - 1 && total > 5 ? (
              <span style={{ position: "absolute", inset: 0, zIndex: 2, background: "color-mix(in srgb, var(--ed-ink) 55%, transparent)", color: "#fff", display: "flex", flexDirection: "column", gap: 4, alignItems: "center", justifyContent: "center", fontSize: 15 }}>
                <span className="ed-serif" style={{ fontSize: 30 }}>+{total - 5}</span>Ver todas as fotos
              </span>
            ) : null}
          </button>
        ))}
      </div>

      {open ? (
        <div ref={dialogRef} className="ed-lightbox" role="dialog" aria-modal="true" aria-label={`Galeria de fotos de ${title}`} tabIndex={-1} onKeyDown={onDialogKey}>
          <div className="ed-wrap" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, paddingTop: 20, paddingBottom: 16 }}>
            <div style={{ display: "flex", gap: 16, alignItems: "baseline", minWidth: 0 }}>
              <span className="ed-serif" style={{ fontSize: 28 }}>{activePhoto + 1} / {total}</span>
              <span className="ed-muted-d ed-t1" style={{ fontSize: 14 }}>{title}</span>
            </div>
            <button type="button" className="ed-icon-btn" onClick={closeGallery} aria-label="Fechar galeria">✕</button>
          </div>
          <div style={{ flex: 1, minHeight: 0, display: "flex", alignItems: "center", justifyContent: "center", gap: 20, padding: "0 28px" }}>
            <button type="button" className="ed-icon-btn ed-hide-md" onClick={() => go(activePhoto - 1)} aria-label="Foto anterior" style={{ width: 52, height: 52, flex: "0 0 52px", fontSize: 18 }}>←</button>
            <div style={{ position: "relative", flex: 1, maxWidth: 1180, height: "100%", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <img src={images[activePhoto]} alt={`${title} — foto ${activePhoto + 1} de ${total}`} style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain", borderRadius: 8 }} decoding="async" />
            </div>
            <button type="button" className="ed-icon-btn ed-hide-md" onClick={() => go(activePhoto + 1)} aria-label="Próxima foto" style={{ width: 52, height: 52, flex: "0 0 52px", fontSize: 18 }}>→</button>
          </div>
          <div className="ed-wrap" style={{ paddingTop: 16, paddingBottom: 22 }}>
            <div className="ed-strip" ref={stripRef}>
              {images.map((image, position) => (
                <button key={image + position} type="button" data-index={position} className={position === activePhoto ? "is-on" : undefined} onClick={() => go(position)} aria-label={`Ir para a foto ${position + 1}`} aria-current={position === activePhoto ? "true" : undefined}>
                  <img src={image} alt="" loading="lazy" decoding="async" fetchPriority="low" />
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
