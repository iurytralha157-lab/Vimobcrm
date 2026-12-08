"use client";

import { useState } from "react";

export function EditorialReadMore({ text, limit = 520 }: Readonly<{ text: string; limit?: number }>) {
  const [open, setOpen] = useState(false);
  const isLong = text.length > limit;
  const shown = !isLong || open ? text : `${text.slice(0, limit).replace(/\s+\S*$/, "")}…`;

  return (
    <>
      <p style={{ margin: 0, fontSize: 17, lineHeight: 1.75, maxWidth: 760, whiteSpace: "pre-line" }}>{shown}</p>
      {isLong ? (
        <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} style={{ alignSelf: "flex-start", background: "none", border: 0, padding: 0, cursor: "pointer", fontSize: 14 }}>
          <span className="ed-ul">{open ? "Mostrar menos" : "Ler descrição completa"}</span>
        </button>
      ) : null}
    </>
  );
}
