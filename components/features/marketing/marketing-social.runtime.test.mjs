import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

function loadSource(path, imports = {}) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    fileName: path,
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  });
  const exports = {};
  new Function("require", "exports", outputText)((name) => imports[name] ?? {}, exports);
  return exports;
}

const imports = {
  react: React,
  "react/jsx-runtime": jsxRuntime,
  "next/link": ({ children, href }) => React.createElement("a", { href }, children),
  "@/lib/utils": { cn: (...classes) => classes.filter(Boolean).join(" ") },
  "@/components/features/meta": { MetaCreativePreview: () => null },
};
const { MarketingSocialTab } = loadSource("./MarketingSocialTab.tsx", {
  ...imports,
  "./marketing-format": loadSource("./marketing-format.ts"),
  "./marketing-model": loadSource("./marketing-model.ts"),
  "./marketing-ui": loadSource("./marketing-ui.tsx", imports),
});

function renderSocial({ social, socialDaily = [], media = [] } = {}) {
  const data = {
    social: {
      profileName: "nexoimoveis", profileCount: 1, posts: null, followers: null, followerGrowth: null,
      reach: null, impressions: null, videoViews: null, profileViews: null, websiteClicks: null,
      interactions: null, likes: null, saves: null, shares: null, comments: null, audience: null,
      ...social,
    },
    socialDaily,
    media,
  };
  return renderToStaticMarkup(React.createElement(MarketingSocialTab, {
    model: { insightsQuery: { data }, dateRange: { from: "2026-11-21", to: "2026-11-23" } },
    tabHrefs: { media: "/marketing/media" },
  }));
}

test("mantém alcance exato e diferencia zero medido de métrica ausente", () => {
  const html = renderSocial({
    social: { reach: 12481, impressions: 0, followers: 120, followerGrowth: 0, likes: 0, comments: null },
  });
  assert.match(html, /@nexoimoveis/);
  assert.match(html, /12\.481/);
  assert.match(html, /Impressões 0/);
  assert.match(html, /0 no período/);
  assert.match(html, /Curtidas<\/p><p[^>]*>0<\/p>/);
  assert.match(html, /Comentários<\/p><p[^>]*>—<\/p>/);
  assert.match(renderSocial(), /Impressões —/);
  assert.match(renderSocial({ social: { profileCount: 2, followers: 0 } }), /2 perfis do Instagram.*Último total registrado até o fim do período/);
});

test("dias sem observação mantêm a sua posição e não viram zero", () => {
  const html = renderSocial({ socialDaily: [
    { date: "2026-11-21", reach: 0, interactions: null, posts: null },
    { date: "2026-11-23", reach: 45, interactions: 10, posts: 1 },
  ] });
  assert.match(html, /21\/11 · 0 contas alcançadas/);
  assert.match(html, /22\/11 · Sem dados/);
  assert.match(html, /23\/11 · 45 contas alcançadas/);
  assert.match(html, /Dados em 2 de 3 dias/);
});

test("distingue visualizações do perfil das de vídeos com formato comprovado", () => {
  const asset = (title, media_type, metrics, overrides = {}) => ({
    id: title, title, media_type, metrics, provider: "instagram", source_kind: "organic", ...overrides,
  });
  const html = renderSocial({ social: { videoViews: 999 }, media: [
    asset("Reel testado", "REELS", { reach: 31, views: 23 }),
    asset("Vídeo medido em zero", "VIDEO", { reach: 16, views: 0 }),
    asset("Carrossel", "CAROUSEL_ALBUM", { reach: 11, views: 17 }),
    asset("Feed sem formato", "FEED", { reach: 10, views: 90 }),
    asset("Anúncio patrocinado", "REELS", { reach: 99, views: 99 }, { source_kind: "paid" }),
    asset("Vídeo Facebook", "VIDEO", { reach: 89, views: 89 }, { provider: "facebook" }),
  ] });
  assert.match(html, /Visualizações de conteúdo<\/span><\/div><p[^>]*>999<\/p>/);
  assert.match(html, /Visualizações de vídeos e Reels 23/);
  assert.match(html, /Formato não informado/);
  assert.match(html, /Reel testado/);
  assert.doesNotMatch(html, /Anúncio patrocinado|Vídeo Facebook/);
  assert.match(renderSocial({ media: [asset("Vídeo", "VIDEO", { views: 0 })] }), /Visualizações de vídeos e Reels 0/);
  assert.match(renderSocial({ media: [asset("Vídeo", "VIDEO", {})] }), /Visualizações de vídeos e Reels —/);
});

test("horários usam observações da Meta e somem quando ela não informa dados", () => {
  const fetchedAt = "2026-11-23T14:00:00Z";
  assert.doesNotMatch(renderSocial({ social: { audience: { fetchedAt, age: [], city: [], online: [] } } }), /Audiência recente|Horários com mais seguidores online/);
  const html = renderSocial({ social: { audience: { fetchedAt, age: [], city: [], online: [{ label: "08:00", value: 0 }, { label: "15:00", value: 42 }] } } });
  assert.match(html, /atualizada em 23\/11/);
  assert.match(html, /Média por hora · horário retornado pela Meta/);
  assert.match(html, /15:00.*08:00/);
  assert.doesNotMatch(html, /Idade dos seguidores|Principais cidades dos seguidores/);
});
