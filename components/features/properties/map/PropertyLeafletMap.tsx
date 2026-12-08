"use client";

import { useEffect, useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";
import "leaflet/dist/leaflet.css";
import type { Circle, LayerGroup, Map as LeafletMap } from "leaflet";
import type { LatLng } from "@/lib/properties/property-geo";

type LeafletModule = typeof import("leaflet");

export type MapPin = { id: string; point: LatLng; label: string };
export type MapArea = { key: string; point: LatLng; name: string; value: string; tone: number };

const BRAZIL_CENTER: LatLng = [-15.79, -47.88];
const CLUSTER_CELL = 54;
const CLUSTER_UNTIL_ZOOM = 15;

const PIN = "vimob-pin relative block w-max -translate-x-1/2 -translate-y-[calc(100%+6px)] cursor-pointer whitespace-nowrap rounded-full px-2.5 py-1 text-[11.5px] font-medium leading-4 ring-1 ring-[color-mix(in_srgb,var(--app-text-primary)_14%,transparent)] after:absolute after:left-1/2 after:top-full after:-translate-x-1/2 after:border-[5px] after:border-transparent";
const PIN_IDLE = "bg-[var(--app-surface-solid)] text-[var(--app-text-primary)] after:border-t-[var(--app-surface-solid)] hover:bg-primary/10";
const PIN_ON = "bg-primary text-primary-foreground ring-primary after:border-t-primary text-[12.5px] px-3 py-1.5";
const CLUSTER = "vimob-cluster flex -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-primary text-[12px] font-medium text-primary-foreground ring-[6px] ring-primary/20";
const AREA = "vimob-area block w-max -translate-x-1/2 -translate-y-1/2 cursor-pointer whitespace-nowrap rounded-[8px] px-2.5 py-1.5 text-center leading-4";
const AREA_IDLE = "bg-[var(--app-surface-solid)] text-[var(--app-text-primary)] ring-1 ring-[color-mix(in_srgb,var(--app-text-primary)_10%,transparent)]";
const AREA_ON = "bg-primary text-primary-foreground";

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
}

function accentColor() {
  const value = getComputedStyle(document.documentElement).getPropertyValue("--primary").trim();
  return value || "rgb(255 69 41)";
}

/**
 * Mapa com os preços de cada imóvel, grupos onde há muitos juntos e, na outra camada,
 * o preço do m² por bairro. A tela controla o que está selecionado; o mapa só avisa.
 */
export function PropertyLeafletMap({
  pins,
  areas,
  layer,
  selectedId,
  selectedAreaKey,
  fitSignature,
  dark,
  basemapKey,
  onSelect,
  onSelectArea,
  onVisibleChange,
  className,
  controlsClassName,
}: {
  pins: MapPin[];
  areas: MapArea[];
  layer: "properties" | "price";
  selectedId: string | null;
  selectedAreaKey: string | null;
  fitSignature: string;
  dark: boolean;
  basemapKey: string | null;
  onSelect: (id: string) => void;
  onSelectArea: (key: string) => void;
  onVisibleChange: (ids: string[]) => void;
  className?: string;
  controlsClassName?: string;
}) {
  const container = useRef<HTMLDivElement | null>(null);
  const map = useRef<LeafletMap | null>(null);
  const leaflet = useRef<LeafletModule | null>(null);
  const markers = useRef<LayerGroup | null>(null);
  const callbacks = useRef({ onSelect, onSelectArea, onVisibleChange, pins, areas });
  const fitted = useRef<string | null>(null);
  const [ready, setReady] = useState(false);
  const [view, setView] = useState(0);
  const [failed, setFailed] = useState(false);
  // As listas chegam novas a cada render; o desenho só refaz quando o conteúdo muda.
  const pinsKey = pins.map((pin) => `${pin.id}:${pin.point.join(",")}:${pin.label}`).join("|");
  const areasKey = areas.map((area) => `${area.key}:${area.point.join(",")}:${area.value}:${area.tone}`).join("|");

  useEffect(() => {
    callbacks.current = { onSelect, onSelectArea, onVisibleChange, pins, areas };
  });

  useEffect(() => {
    let disposed = false;
    void import("leaflet")
      .then(({ default: L }) => {
        if (disposed || !container.current) return;
        const instance = L.map(container.current, { zoomControl: false, attributionControl: true, minZoom: 4, maxZoom: 18 });
        instance.attributionControl.setPrefix(false);
        instance.setView(BRAZIL_CENTER, 11);
        markers.current = L.layerGroup().addTo(instance);
        const report = () => {
          const bounds = instance.getBounds();
          callbacks.current.onVisibleChange(callbacks.current.pins.filter((pin) => bounds.contains(pin.point)).map((pin) => pin.id));
        };
        instance.on("moveend", report);
        instance.on("zoomend", () => setView((current) => current + 1));
        leaflet.current = L;
        map.current = instance;
        setReady(true);
      })
      .catch(() => {
        if (!disposed) setFailed(true);
      });
    return () => {
      disposed = true;
      map.current?.remove();
      map.current = null;
      markers.current = null;
    };
  }, []);

  useEffect(() => {
    const L = leaflet.current;
    const instance = map.current;
    if (!ready || !L || !instance || !basemapKey) return;

    const style = dark ? "dark_all" : "voyager";
    const url = `https://basemaps.cartocdn.com/rastertiles/${style}/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(basemapKey)}`;
    const basemap = L.tileLayer(url, {
      maxZoom: 19,
      referrerPolicy: "origin",
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
    }).addTo(instance);
    return () => { basemap.remove(); };
  }, [ready, dark, basemapKey]);

  useEffect(() => {
    const instance = map.current;
    if (!ready || !instance || fitted.current === fitSignature) return;
    const { pins, areas } = callbacks.current;
    const points = layer === "price" ? areas.map((area) => area.point) : pins.map((pin) => pin.point);
    if (points.length === 0) return;
    fitted.current = fitSignature;
    const L = leaflet.current as LeafletModule;
    instance.fitBounds(L.latLngBounds(points), { padding: [60, 60], maxZoom: 15 });
  }, [ready, fitSignature, pinsKey, areasKey, layer]);

  useEffect(() => {
    const L = leaflet.current;
    const instance = map.current;
    const group = markers.current;
    if (!ready || !L || !instance || !group) return;
    const { pins, areas } = callbacks.current;
    group.clearLayers();

    if (layer === "price") {
      const accent = accentColor();
      for (const area of areas) {
        const selected = area.key === selectedAreaKey;
        const circle: Circle = L.circle(area.point, {
          radius: 650,
          stroke: selected,
          color: accent,
          weight: 2,
          fillColor: accent,
          fillOpacity: 0.1 + area.tone * 0.1,
        });
        circle.on("click", () => callbacks.current.onSelectArea(area.key));
        group.addLayer(circle);
        const label = L.marker(area.point, {
          keyboard: true,
          title: `${area.name}: ${area.value}`,
          icon: L.divIcon({
            className: "",
            iconSize: [0, 0],
            html: `<span class="${AREA} ${selected ? AREA_ON : AREA_IDLE}"><span class="block text-[10px] font-light opacity-70">${escapeHtml(area.name)}</span><span class="block text-[13px] font-medium">${escapeHtml(area.value)}</span></span>`,
          }),
          zIndexOffset: selected ? 1000 : 0,
        });
        label.on("click", () => callbacks.current.onSelectArea(area.key));
        group.addLayer(label);
      }
      return;
    }

    const zoom = instance.getZoom();
    const cells = new Map<string, MapPin[]>();
    for (const pin of pins) {
      if (pin.id === selectedId || zoom >= CLUSTER_UNTIL_ZOOM) {
        cells.set(`pin:${pin.id}`, [pin]);
        continue;
      }
      const point = instance.project(pin.point, zoom);
      const key = `${Math.floor(point.x / CLUSTER_CELL)}:${Math.floor(point.y / CLUSTER_CELL)}`;
      cells.set(key, [...(cells.get(key) ?? []), pin]);
    }
    for (const group_ of cells.values()) {
      if (group_.length === 1) {
        const pin = group_[0];
        const selected = pin.id === selectedId;
        const marker = L.marker(pin.point, {
          keyboard: true,
          title: pin.label,
          zIndexOffset: selected ? 1000 : 0,
          icon: L.divIcon({ className: "", iconSize: [0, 0], html: `<span class="${PIN} ${selected ? PIN_ON : PIN_IDLE}">${escapeHtml(pin.label)}</span>` }),
        });
        marker.on("click", () => callbacks.current.onSelect(pin.id));
        group.addLayer(marker);
        continue;
      }
      const lat = group_.reduce((sum, pin) => sum + pin.point[0], 0) / group_.length;
      const lng = group_.reduce((sum, pin) => sum + pin.point[1], 0) / group_.length;
      const size = Math.min(56, 30 + Math.round(Math.log2(group_.length) * 5));
      const cluster = L.marker([lat, lng], {
        keyboard: true,
        title: `${group_.length} imóveis aqui. Clique para aproximar.`,
        icon: L.divIcon({ className: "", iconSize: [0, 0], html: `<span class="${CLUSTER}" style="width:${size}px;height:${size}px">${group_.length}</span>` }),
      });
      cluster.on("click", () => instance.fitBounds(L.latLngBounds(group_.map((pin) => pin.point)), { padding: [80, 80], maxZoom: Math.max(zoom + 2, 16) }));
      group.addLayer(cluster);
    }
    const bounds = instance.getBounds();
    callbacks.current.onVisibleChange(pins.filter((pin) => bounds.contains(pin.point)).map((pin) => pin.id));
  }, [ready, pinsKey, areasKey, layer, selectedId, selectedAreaKey, view]);

  useEffect(() => {
    const instance = map.current;
    const pin = callbacks.current.pins.find((item) => item.id === selectedId);
    if (!ready || !instance || !pin) return;
    if (!instance.getBounds().pad(-0.15).contains(pin.point)) instance.panTo(pin.point);
  }, [ready, selectedId, pinsKey]);

  function zoomBy(direction: 1 | -1) {
    const instance = map.current;
    if (direction > 0) instance?.zoomIn();
    else instance?.zoomOut();
  }

  return (
    <div className={className}>
      <div ref={container} className="vimob-property-map h-full w-full bg-[var(--app-surface-soft)] font-[inherit]" />
      <div className={controlsClassName ?? "absolute bottom-3 right-3 z-[1000] flex flex-col gap-1"}>
        {([["Aproximar", Plus, 1], ["Afastar", Minus, -1]] as const).map(([label, Icon, direction]) => (
          <button key={label} type="button" aria-label={label} title={label} onClick={() => zoomBy(direction)} className="flex h-9 w-9 items-center justify-center rounded-[8px] bg-[var(--app-surface-solid)] text-[var(--app-text-secondary)] hover:text-primary">
            <Icon strokeWidth={1.5} className="h-4 w-4" />
          </button>
        ))}
      </div>
      {!failed && !basemapKey ? (
        <p role="status" className="pointer-events-none absolute inset-x-0 top-16 z-[450] mx-auto w-fit rounded-md bg-[var(--app-surface-solid)] px-2.5 py-1 text-[11px] text-[var(--app-text-secondary)]">
          Mapa de fundo indisponível.
        </p>
      ) : null}
      {failed ? (
        <div className="absolute inset-0 flex items-center justify-center text-[13px] font-light text-[var(--app-text-tertiary)]">Não foi possível carregar o mapa.</div>
      ) : null}
    </div>
  );
}
