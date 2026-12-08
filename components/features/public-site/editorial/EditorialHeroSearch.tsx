"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

const TABS = [
  { label: "Comprar", value: "venda" },
  { label: "Alugar", value: "locacao" },
  { label: "Lançamentos", value: "lancamento" },
];
const ROOMS = [
  { label: "Todos", value: "" },
  { label: "1+", value: "1" },
  { label: "2+", value: "2" },
  { label: "3+", value: "3" },
  { label: "4+", value: "4" },
];

export function EditorialHeroSearch({
  propertiesHref,
  purposes = { rent: true, launch: true },
  types,
}: Readonly<{
  propertiesHref: string;
  purposes?: { rent: boolean; launch: boolean };
  types: string[];
}>) {
  const tabs = TABS.filter((tab) => (tab.value !== "locacao" || purposes.rent) && (tab.value !== "lancamento" || purposes.launch));
  const router = useRouter();
  const [purpose, setPurpose] = useState("venda");
  const [rooms, setRooms] = useState("");
  const [type, setType] = useState("");
  const [location, setLocation] = useState("");
  const [code, setCode] = useState("");

  const buildHref = ({ advanced = false } = {}) => {
    const params = new URLSearchParams();
    params.set("finalidade", purpose);
    if (type) params.set("tipo", type);
    if (rooms) params.set("quartos", rooms);
    const search = code.trim() || location.trim();
    if (search) params.set("search", search.slice(0, 180));
    if (advanced) params.set("filtros", "avancados");
    return `${propertiesHref}?${params.toString()}`;
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    router.push(buildHref());
  };

  return (
    <form
      onSubmit={onSubmit}
      className="ed-fade-in ed-hero-search"
      role="search"
      aria-label="Buscar imóveis"
      style={{ background: "var(--ed-paper)", color: "var(--ed-ink)", borderRadius: 8, padding: 14, display: "flex", flexDirection: "column", gap: 12, maxWidth: 1180, animationDelay: ".7s" }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <div className="ed-seg" role="group" aria-label="Finalidade">
          {tabs.map((tab) => (
            <button key={tab.value} type="button" className={purpose === tab.value ? "is-on" : undefined} aria-pressed={purpose === tab.value} onClick={() => setPurpose(tab.value)}>
              {tab.label}
            </button>
          ))}
        </div>
        <Link href={buildHref({ advanced: true })} className="ed-muted" style={{ fontSize: 12 }}>
          <span className="ed-ul">Filtros avançados</span> <span className="ed-arr">→</span>
        </Link>
      </div>
      <div className="ed-search-grid" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1.35fr) auto minmax(0, .75fr) auto", gap: 10, alignItems: "end" }}>
        <div className="ed-fld">
          <label htmlFor="ed-h-tipo">Tipo de imóvel</label>
          <select id="ed-h-tipo" className="ed-input" value={type} onChange={(event) => setType(event.target.value)}>
            <option value="">Todos os tipos</option>
            {types.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </div>
        <div className="ed-fld">
          <label htmlFor="ed-h-loc">Localização</label>
          <input id="ed-h-loc" className="ed-input" maxLength={180} placeholder="Bairro ou cidade" value={location} onChange={(event) => setLocation(event.target.value)} />
        </div>
        <div className="ed-fld">
          <span className="ed-label" id="ed-h-rooms">Quartos</span>
          <div className="ed-seg" role="group" aria-labelledby="ed-h-rooms" style={{ height: 46, alignItems: "center", borderRadius: 6, flexWrap: "nowrap" }}>
            {ROOMS.map((item) => (
              <button key={item.label} type="button" className={rooms === item.value ? "is-on" : undefined} aria-pressed={rooms === item.value} onClick={() => setRooms(item.value)} style={{ height: 38, padding: "0 11px" }}>
                {item.label}
              </button>
            ))}
          </div>
        </div>
        <div className="ed-fld">
          <label htmlFor="ed-h-cod">Código</label>
          <input id="ed-h-cod" className="ed-input" maxLength={40} placeholder="Ex.: AP0231" value={code} onChange={(event) => setCode(event.target.value)} />
        </div>
        <button type="submit" className="ed-btn ed-btn-ink">Buscar <span className="ed-arr">→</span></button>
      </div>
    </form>
  );
}
