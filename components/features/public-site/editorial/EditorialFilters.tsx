"use client";

import { useMemo, useState, useTransition, type FormEvent, type ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useRouter } from "next/navigation";

import { parseNumericFilter } from "@/lib/validation/numeric-filter";
import { SearchGlyph, SlidersGlyph } from "./editorial-ui";

type Query = Record<string, string>;

const PURPOSES = [
  { label: "Comprar", value: "venda" },
  { label: "Alugar", value: "locacao" },
  { label: "Lançamentos", value: "lancamento" },
];
const LEVELS = ["", "1", "2", "3", "4"];
const SALE_PRESETS: Array<[string, number, number | null]> = [
  ["Até 500 mil", 0, 500_000],
  ["500 mil – 1 mi", 500_000, 1_000_000],
  ["1 – 2 mi", 1_000_000, 2_000_000],
  ["2 – 3 mi", 2_000_000, 3_000_000],
  ["3 – 5 mi", 3_000_000, 5_000_000],
  ["Acima de 5 mi", 5_000_000, null],
];
const RENT_PRESETS: Array<[string, number, number | null]> = [
  ["Até R$ 2 mil", 0, 2_000],
  ["R$ 2 – 4 mil", 2_000, 4_000],
  ["R$ 4 – 6 mil", 4_000, 6_000],
  ["R$ 6 – 10 mil", 6_000, 10_000],
  ["R$ 10 – 15 mil", 10_000, 15_000],
  ["Acima de R$ 15 mil", 15_000, null],
];
const KEYS = ["search", "finalidade", "tipo", "cidade", "bairro", "condominio", "min_price", "max_price", "quartos", "suites", "banheiros", "vagas", "mobilia", "area_util_min", "area_util_max", "aceita_financiamento", "aceita_permuta"];
const DRAWER_KEYS = ["suites", "banheiros", "mobilia", "condominio", "area_util_min", "area_util_max", "aceita_financiamento", "aceita_permuta"];

type PopKey = "tipo" | "bairro" | "preco" | "quartos" | null;

function formatMoney(value: string) {
  const number = parseNumericFilter(value);
  if (number === undefined) return "";
  return number.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: Number.isInteger(number) ? 0 : 2 });
}

export function EditorialFilters({
  cities,
  condominiums,
  initialQuery,
  neighborhoods,
  openAdvancedInitially = false,
  propertiesHref,
  purposes = { rent: true, launch: true },
  types,
}: Readonly<{
  cities: string[];
  condominiums: string[];
  initialQuery: Query;
  neighborhoods: string[];
  openAdvancedInitially?: boolean;
  propertiesHref: string;
  purposes?: { rent: boolean; launch: boolean };
  types: string[];
}>) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // Uma finalidade desligada some dos botões, mas continua visível se o visitante já chegou filtrando por ela.
  const purposeOptions = PURPOSES.filter((item) => item.value === initialQuery.finalidade
    || ((item.value !== "locacao" || purposes.rent) && (item.value !== "lancamento" || purposes.launch)));
  const [open, setOpen] = useState<PopKey>(null);
  const [drawer, setDrawer] = useState(openAdvancedInitially);
  const [draft, setDraft] = useState<Query>(initialQuery);
  const [searchText, setSearchText] = useState(initialQuery.search || "");
  const [hoodFilter, setHoodFilter] = useState("");
  const [priceDraft, setPriceDraft] = useState({ min: initialQuery.min_price || "", max: initialQuery.max_price || "" });

  const query = initialQuery;
  const purpose = query.finalidade || "";
  const presets = purpose === "locacao" ? RENT_PRESETS : SALE_PRESETS;

  const changeDrawer = (isOpen: boolean) => {
    setDrawer(isOpen);
    if (isOpen || !openAdvancedInitially) return;

    const url = new URL(window.location.href);
    if (url.searchParams.get("filtros") !== "avancados") return;
    url.searchParams.delete("filtros");
    window.history.replaceState(null, "", url);
  };

  const navigate = (next: Query) => {
    const params = new URLSearchParams();
    KEYS.forEach((key) => {
      const value = (next[key] || "").trim();
      if (value) params.set(key, value);
    });
    setOpen(null);
    startTransition(() => {
      router.push(`${propertiesHref}${params.toString() ? `?${params.toString()}` : ""}`, { scroll: false });
    });
  };
  const apply = (patch: Query) => navigate({ ...query, ...patch });

  const priceLabel = useMemo(() => {
    const preset = presets.find(([, min, max]) => String(min || "") === (query.min_price || "") && String(max || "") === (query.max_price || ""));
    if (preset && (query.min_price || query.max_price)) return preset[0];
    if (query.min_price && query.max_price) return `${formatMoney(query.min_price)} – ${formatMoney(query.max_price)}`;
    if (query.min_price) return `A partir de ${formatMoney(query.min_price)}`;
    if (query.max_price) return `Até ${formatMoney(query.max_price)}`;
    return "Qualquer";
  }, [presets, query.max_price, query.min_price]);

  const roomsLabel = [query.quartos ? `${query.quartos}+ qts` : "", query.vagas ? `${query.vagas}+ vagas` : ""].filter(Boolean).join(" · ");
  const drawerCount = DRAWER_KEYS.filter((key) => query[key]).length;
  const filteredHoods = neighborhoods.filter((name) => name.toLowerCase().includes(hoodFilter.trim().toLowerCase()));

  const active: Array<{ label: string; remove: Query }> = [];
  if (query.search) active.push({ label: `“${query.search}”`, remove: { search: "" } });
  if (query.tipo) active.push({ label: query.tipo, remove: { tipo: "" } });
  if (query.cidade) active.push({ label: query.cidade, remove: { cidade: "" } });
  if (query.bairro) active.push({ label: query.bairro, remove: { bairro: "" } });
  if (query.min_price || query.max_price) active.push({ label: priceLabel, remove: { min_price: "", max_price: "" } });
  if (query.quartos) active.push({ label: `${query.quartos}+ quartos`, remove: { quartos: "" } });
  if (query.vagas) active.push({ label: `${query.vagas}+ vagas`, remove: { vagas: "" } });
  if (query.suites) active.push({ label: `${query.suites}+ suítes`, remove: { suites: "" } });
  if (query.banheiros) active.push({ label: `${query.banheiros}+ banheiros`, remove: { banheiros: "" } });
  if (query.condominio) active.push({ label: query.condominio, remove: { condominio: "" } });
  if (query.mobilia) active.push({ label: query.mobilia === "nao" ? "Sem mobília" : "Mobiliado", remove: { mobilia: "" } });
  if (query.area_util_min || query.area_util_max) active.push({ label: `Área ${query.area_util_min || 0}–${query.area_util_max || "…"} m²`, remove: { area_util_min: "", area_util_max: "" } });
  if (query.aceita_financiamento) active.push({ label: "Aceita financiamento", remove: { aceita_financiamento: "" } });
  if (query.aceita_permuta) active.push({ label: "Aceita permuta", remove: { aceita_permuta: "" } });

  const onSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    apply({ search: searchText.slice(0, 180) });
  };

  const pillClass = (key: Exclude<PopKey, null>, isSet: boolean) => `ed-pill${isSet ? " is-set" : ""}${open === key ? " is-open" : ""}`;
  const toggle = (key: Exclude<PopKey, null>) => setOpen((current) => (current === key ? null : key));

  return (
    <DialogPrimitive.Root open={drawer} onOpenChange={changeDrawer}>
      {open ? <button type="button" className="ed-veil" aria-label="Fechar filtro" onClick={() => setOpen(null)} /> : null}
      <section className="ed-fbar" aria-label="Filtros" style={{ opacity: pending ? 0.92 : 1 }}>
        <div className="ed-wrap" style={{ paddingTop: 16, paddingBottom: 14, display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <div className="ed-seg" role="group" aria-label="Finalidade" style={{ background: "#fff", height: 52, alignItems: "center", padding: 6 }}>
              {purposeOptions.map((item) => (
                <button key={item.value} type="button" className={purpose === item.value ? "is-on" : undefined} aria-pressed={purpose === item.value} style={{ height: 40 }}
                  onClick={() => navigate({ ...query, finalidade: item.value, min_price: "", max_price: "" })}>
                  {item.label}
                </button>
              ))}
            </div>
            <form className="ed-search" role="search" onSubmit={onSearch}>
              <span style={{ opacity: 0.55, display: "inline-flex" }}><SearchGlyph /></span>
              <input aria-label="Buscar imóveis" maxLength={180} placeholder="Busque por título, bairro, cidade ou código" value={searchText} onChange={(event) => setSearchText(event.target.value)} />
              <button type="submit" className="ed-btn ed-btn-ink" style={{ height: 40, padding: "0 20px" }}>{pending ? "Buscando…" : "Buscar"}</button>
            </form>
          </div>

          <div className="ed-pills">
            <Pop open={open === "tipo"} trigger={<button type="button" className={pillClass("tipo", Boolean(query.tipo))} aria-expanded={open === "tipo"} onClick={() => toggle("tipo")}>Tipo <span className="v">{query.tipo || "Todos"}</span><span className="ed-cv" /></button>}>
              <h4>Tipo de imóvel</h4>
              <Option label="Todos os tipos" on={!query.tipo} onPick={() => apply({ tipo: "" })} />
              {types.map((type) => <Option key={type} label={type} on={query.tipo === type} onPick={() => apply({ tipo: type })} />)}
            </Pop>

            <Pop open={open === "bairro"} trigger={<button type="button" className={pillClass("bairro", Boolean(query.bairro || query.cidade))} aria-expanded={open === "bairro"} onClick={() => toggle("bairro")}>Localização <span className="v">{query.bairro || query.cidade || "Todas"}</span><span className="ed-cv" /></button>}>
              {cities.length > 1 ? (
                <>
                  <h4>Cidade</h4>
                  <div className="ed-chips" style={{ marginBottom: 14 }}>
                    <button type="button" className={`ed-chip${!query.cidade ? " is-on" : ""}`} onClick={() => apply({ cidade: "", bairro: "" })}>Todas</button>
                    {cities.map((city) => <button key={city} type="button" className={`ed-chip${query.cidade === city ? " is-on" : ""}`} onClick={() => apply({ cidade: city, bairro: "" })}>{city}</button>)}
                  </div>
                </>
              ) : null}
              <h4>Bairro</h4>
              <input className="ed-input" aria-label="Procurar bairro" placeholder="Procurar bairro" value={hoodFilter} onChange={(event) => setHoodFilter(event.target.value)} style={{ marginBottom: 8 }} />
              <div style={{ maxHeight: 260, overflow: "auto" }}>
                <Option label="Todos os bairros" on={!query.bairro} onPick={() => apply({ bairro: "" })} />
                {filteredHoods.map((name) => <Option key={name} label={name} on={query.bairro === name} onPick={() => apply({ bairro: name })} />)}
                {filteredHoods.length === 0 ? <p className="ed-muted" style={{ fontSize: 13, padding: "8px 10px", margin: 0 }}>Nenhum bairro com esse nome.</p> : null}
              </div>
            </Pop>

            <Pop open={open === "preco"} width={380} trigger={<button type="button" className={pillClass("preco", Boolean(query.min_price || query.max_price))} aria-expanded={open === "preco"} onClick={() => toggle("preco")}>{purpose === "locacao" ? "Aluguel" : "Preço"} <span className="v">{priceLabel}</span><span className="ed-cv" /></button>}>
              <h4>{purpose === "locacao" ? "Valor do aluguel" : "Faixa de preço"}</h4>
              <div className="ed-grid2" style={{ marginBottom: 14 }}>
                {presets.map(([label, min, max]) => {
                  const on = String(min || "") === (query.min_price || "") && String(max || "") === (query.max_price || "") && Boolean(query.min_price || query.max_price);
                  return <button key={label} type="button" className={`ed-preset${on ? " is-on" : ""}`} onClick={() => apply({ min_price: min ? String(min) : "", max_price: max ? String(max) : "" })}>{label}</button>;
                })}
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
                <div className="ed-fld" style={{ flex: 1 }}><label htmlFor="ed-pmin">Mínimo</label><input id="ed-pmin" className="ed-input" inputMode="decimal" placeholder="R$" value={priceDraft.min} onChange={(event) => setPriceDraft({ ...priceDraft, min: event.target.value.replace(/[^\d.,]/g, "") })} /></div>
                <div className="ed-fld" style={{ flex: 1 }}><label htmlFor="ed-pmax">Máximo</label><input id="ed-pmax" className="ed-input" inputMode="decimal" placeholder="R$" value={priceDraft.max} onChange={(event) => setPriceDraft({ ...priceDraft, max: event.target.value.replace(/[^\d.,]/g, "") })} /></div>
              </div>
              <div className="ed-popfoot">
                <button type="button" className="ed-link" onClick={() => apply({ min_price: "", max_price: "" })}>Limpar</button>
                <button type="button" className="ed-btn ed-btn-ink" style={{ height: 40 }} onClick={() => apply({ min_price: priceDraft.min, max_price: priceDraft.max })}>Aplicar</button>
              </div>
            </Pop>

            <Pop open={open === "quartos"} width={360} trigger={<button type="button" className={pillClass("quartos", Boolean(roomsLabel))} aria-expanded={open === "quartos"} onClick={() => toggle("quartos")}>Quartos <span className="v">{roomsLabel || "Qualquer"}</span><span className="ed-cv" /></button>}>
              <h4>Quartos</h4>
              <LevelChips value={query.quartos || ""} onPick={(value) => apply({ quartos: value })} />
              <h4 style={{ marginTop: 18 }}>Vagas de garagem</h4>
              <LevelChips value={query.vagas || ""} onPick={(value) => apply({ vagas: value })} />
            </Pop>

            <DialogPrimitive.Trigger className={`ed-pill${drawerCount ? " is-set" : ""}`} onClick={() => { setDraft(query); setOpen(null); }}>
              <SlidersGlyph /> Mais filtros {drawerCount ? <span className="ed-badge">{drawerCount}</span> : null}
            </DialogPrimitive.Trigger>
          </div>

          {active.length > 0 ? (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              {active.map((item) => (
                <button key={item.label} type="button" onClick={() => apply(item.remove)} aria-label={`Remover filtro ${item.label}`}
                  style={{ display: "inline-flex", alignItems: "center", gap: 8, height: 30, padding: "0 10px", border: 0, borderRadius: 4, cursor: "pointer", background: "color-mix(in srgb, var(--ed-ac) 22%, transparent)", fontSize: 12 }}>
                  {item.label} <span style={{ opacity: 0.6 }} aria-hidden="true">✕</span>
                </button>
              ))}
              <button type="button" className="ed-link" style={{ marginLeft: 6, fontSize: 12 }} onClick={() => navigate({ finalidade: query.finalidade || "" })}>Limpar tudo</button>
            </div>
          ) : null}
        </div>
      </section>

      <DialogPrimitive.Overlay className="ed-drawer-bg" />
      <DialogPrimitive.Content className="ed-drawer" aria-describedby={undefined}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "24px 28px 12px" }}>
          <div><span className="ed-mono ed-muted">Refinar busca</span><DialogPrimitive.Title className="ed-serif" style={{ margin: 0, fontSize: 34, lineHeight: 1.1 }}>Mais filtros</DialogPrimitive.Title></div>
          <DialogPrimitive.Close className="ed-icon-btn" style={{ background: "#fff" }} aria-label="Fechar">✕</DialogPrimitive.Close>
        </div>
        <div className="ed-drawer-body">
          <DrawerGroup title="Suítes"><LevelChips value={draft.suites || ""} onPick={(value) => setDraft({ ...draft, suites: value })} /></DrawerGroup>
          <DrawerGroup title="Banheiros"><LevelChips value={draft.banheiros || ""} onPick={(value) => setDraft({ ...draft, banheiros: value })} /></DrawerGroup>
          <DrawerGroup title="Área útil (m²)">
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input className="ed-input" aria-label="Área mínima" inputMode="numeric" placeholder="Mínima" value={draft.area_util_min || ""} onChange={(event) => setDraft({ ...draft, area_util_min: event.target.value.replace(/[^\d.,]/g, "") })} />
              <span className="ed-muted">–</span>
              <input className="ed-input" aria-label="Área máxima" inputMode="numeric" placeholder="Máxima" value={draft.area_util_max || ""} onChange={(event) => setDraft({ ...draft, area_util_max: event.target.value.replace(/[^\d.,]/g, "") })} />
            </div>
          </DrawerGroup>
          <DrawerGroup title="Mobília">
            <div className="ed-seg" style={{ background: "#fff" }}>
              {[["", "Qualquer"], ["mobiliado", "Mobiliado"], ["nao", "Sem mobília"]].map(([value, label]) => (
                <button key={label} type="button" className={(draft.mobilia || "") === value ? "is-on" : undefined} onClick={() => setDraft({ ...draft, mobilia: value })}>{label}</button>
              ))}
            </div>
          </DrawerGroup>
          {condominiums.length > 0 ? (
            <div className="ed-fld">
              <label htmlFor="ed-d-cond">Condomínio / empreendimento</label>
              <select id="ed-d-cond" className="ed-input" value={draft.condominio || ""} onChange={(event) => setDraft({ ...draft, condominio: event.target.value })}>
                <option value="">Qualquer condomínio</option>
                {condominiums.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </div>
          ) : null}
          <DrawerGroup title="Condições">
            <Toggle label="Aceita financiamento" on={draft.aceita_financiamento === "true"} onToggle={() => setDraft({ ...draft, aceita_financiamento: draft.aceita_financiamento === "true" ? "" : "true" })} />
            <Toggle label="Aceita permuta" on={draft.aceita_permuta === "true"} onToggle={() => setDraft({ ...draft, aceita_permuta: draft.aceita_permuta === "true" ? "" : "true" })} />
          </DrawerGroup>
        </div>
        <div className="ed-drawer-ft">
          <button type="button" className="ed-btn ed-btn-line" onClick={() => setDraft({ ...draft, ...Object.fromEntries(DRAWER_KEYS.map((key) => [key, ""])) })}>Limpar</button>
          <button type="button" className="ed-btn ed-btn-ink" style={{ flex: 1 }} onClick={() => { changeDrawer(false); navigate(draft); }}>Ver resultados</button>
        </div>
      </DialogPrimitive.Content>
    </DialogPrimitive.Root>
  );
}

function Pop({ children, open, trigger, width }: Readonly<{ children: ReactNode; open: boolean; trigger: ReactNode; width?: number }>) {
  return (
    <div className="ed-pw">
      {trigger}
      {open ? <div className="ed-pop" style={width ? { width } : undefined}>{children}</div> : null}
    </div>
  );
}

function Option({ label, on, onPick }: Readonly<{ label: string; on: boolean; onPick: () => void }>) {
  return (
    <button type="button" className={`ed-opt${on ? " is-on" : ""}`} aria-pressed={on} onClick={onPick}>
      <span style={{ display: "flex", gap: 10, alignItems: "center" }}><span className="ed-box" />{label}</span>
    </button>
  );
}

function LevelChips({ onPick, value }: Readonly<{ onPick: (value: string) => void; value: string }>) {
  return (
    <div className="ed-chips">
      {LEVELS.map((level) => (
        <button key={level || "any"} type="button" className={`ed-chip${value === level ? " is-on" : ""}`} aria-pressed={value === level} onClick={() => onPick(level)}>
          {level ? `${level}+` : "Qualquer"}
        </button>
      ))}
    </div>
  );
}

function DrawerGroup({ children, title }: Readonly<{ children: ReactNode; title: string }>) {
  return (
    <div>
      <h4 className="ed-mono ed-muted" style={{ margin: "0 0 10px", fontSize: 10 }}>{title}</h4>
      {children}
    </div>
  );
}

function Toggle({ label, on, onToggle }: Readonly<{ label: string; on: boolean; onToggle: () => void }>) {
  return (
    <button type="button" className="ed-toggle" role="switch" aria-checked={on} onClick={onToggle}>
      <span>{label}</span>
      <span className={`ed-sw${on ? " is-on" : ""}`} />
    </button>
  );
}
