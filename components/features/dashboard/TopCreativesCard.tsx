"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { ExternalLink, ImageOff, Video } from "lucide-react";

import { DashboardChartError } from "@/components/features/dashboard/DashboardChartError";
import { dashboardCreativeDisplayName } from "@/components/features/dashboard/creative-display";
import { getDashboardCreativeSafeUrl } from "@/components/features/dashboard/creative-thumbnail-url";
import { canOptimizeDashboardCreativeImage } from "@/components/features/dashboard/creative-image-optimization";
import { getDashboardStatsErrorDescription, getDashboardStatsFailureState, shouldDisplayCachedDashboardStats } from "@/components/features/dashboard/dashboard-stats-error";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useDashboardCreatives } from "@/hooks/use-dashboard-creatives";
import { useDashboardCreativeMedia } from "@/hooks/use-dashboard-creative-media";
import type {
  DashboardAPIFilters,
  DashboardCreativesResponse,
} from "@/lib/api/dashboard";
import { getDashboardFiltersQueryKey } from "@/lib/api/dashboard";

type TopCreativesCardProps = {
  filters: DashboardAPIFilters;
  filtersReady: boolean;
};

type TopCreative = DashboardCreativesResponse["creatives"][number];

const TOP_CREATIVE_RANK_BACKGROUNDS = ["bg-primary/50", "bg-primary/25", "bg-primary/10"];

function CreativeThumbnail({ creative, displayName, onUnavailable, onAvailable }: {
  creative: TopCreative;
  displayName: string;
  onUnavailable: () => void;
  onAvailable: () => void;
}) {
  const [sourceIndex, setSourceIndex] = useState(0);
  const [optimizationFailed, setOptimizationFailed] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const imageSources = [creative.thumbnailUrl, creative.imageUrl]
    .map(getDashboardCreativeSafeUrl)
    .filter((source): source is string => Boolean(source))
    .filter((source, index, sources) => sources.indexOf(source) === index);
  const imageUrl = imageSources[sourceIndex] ?? null;

  useEffect(() => {
    if (imageSources.length > 0 || !containerRef.current) return;
    const container = containerRef.current;
    if (typeof IntersectionObserver === "undefined") {
      onUnavailable();
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        onUnavailable();
        observer.disconnect();
      }
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [imageSources.length, onUnavailable]);

  return (
    <div ref={containerRef} className="relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-[8px] bg-[var(--app-surface-soft)]">
      {imageUrl ? (
        <Image
          src={imageUrl}
          alt={`Miniatura de ${displayName}`}
          fill
          sizes="40px"
          loading="lazy"
          unoptimized={optimizationFailed || !canOptimizeDashboardCreativeImage(imageUrl)}
          quality={75}
          referrerPolicy="no-referrer"
          className="object-cover"
          onLoad={onAvailable}
          onError={() => {
            if (!optimizationFailed && canOptimizeDashboardCreativeImage(imageUrl)) {
              setOptimizationFailed(true);
              return;
            }
            if (sourceIndex + 1 >= imageSources.length) onUnavailable();
            setOptimizationFailed(false);
            setSourceIndex(sourceIndex + 1);
          }}
        />
      ) : (
        <span className="text-[var(--app-text-tertiary)]" role="img" aria-label="Miniatura indisponível">
          <ImageOff className="h-4 w-4" aria-hidden="true" />
        </span>
      )}
      {creative.isVideo || creative.videoUrl ? (
        <span className="absolute bottom-0.5 right-0.5 flex h-4 w-4 items-center justify-center rounded-[4px] bg-[var(--app-surface-solid)] text-[var(--app-text-primary)]" title="Vídeo">
          <Video className="h-2.5 w-2.5" aria-hidden="true" />
          <span className="sr-only">Vídeo</span>
        </span>
      ) : null}
    </div>
  );
}

function CreativeRow({ creative, rank, filters, rankingUpdatedAt, onRetryRanking }: {
  creative: TopCreative;
  rank: number;
  filters: DashboardAPIFilters;
  rankingUpdatedAt: number;
  onRetryRanking?: () => void;
}) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const [refreshHint, setRefreshHint] = useState<string | null>(null);
  const mediaVersion = JSON.stringify([creative.thumbnailUrl, creative.imageUrl, creative.videoUrl, creative.instagramUrl, creative.permalinkUrl]);
  const { data: currentMedia, dataUpdatedAt: mediaUpdatedAt = 0, isError: mediaError, isAccessBlocked: mediaAccessBlocked, error: mediaQueryError, isFetching: mediaFetching, requestRefresh: refreshMedia } = useDashboardCreativeMedia(filters, creative.key, mediaVersion, rankingUpdatedAt);
  const mediaAccessDenied = mediaAccessBlocked || (mediaError && !shouldDisplayCachedDashboardStats(mediaQueryError));
  const displayCreative = mediaAccessDenied ? {
    ...creative, thumbnailUrl: null, imageUrl: null, videoUrl: null, instagramUrl: null, permalinkUrl: null,
  } : currentMedia ? {
    ...creative,
    thumbnailUrl: currentMedia.thumbnailUrl ?? currentMedia.imageUrl ?? creative.thumbnailUrl,
    imageUrl: currentMedia.imageUrl ?? currentMedia.thumbnailUrl ?? creative.imageUrl,
    videoUrl: currentMedia.videoUrl ?? creative.videoUrl,
    instagramUrl: currentMedia.instagramUrl ?? creative.instagramUrl,
    permalinkUrl: currentMedia.permalinkUrl ?? creative.permalinkUrl,
  } : creative;
  const displayMediaVersion = JSON.stringify([displayCreative.thumbnailUrl, displayCreative.imageUrl]);
  const displayMediaGeneration = currentMedia ? mediaUpdatedAt : rankingUpdatedAt;
  const requestRefresh = useCallback(() => {
    if (!mediaAccessDenied) refreshMedia(displayMediaVersion);
  }, [displayMediaVersion, mediaAccessDenied, refreshMedia]);
  const retryRefresh = useCallback(() => {
    setRefreshHint(refreshMedia(displayMediaVersion, true) ? null : "Atualização recente. Tente novamente em instantes.");
  }, [displayMediaVersion, refreshMedia]);
  if (mediaAccessDenied) {
    return <div role="alert" className="rounded-[6px] bg-[var(--app-surface-soft)] p-3 text-[11px] text-[var(--app-text-secondary)]">
      <p>{getDashboardStatsErrorDescription(mediaQueryError)}</p>
      <button type="button" onClick={() => { onRetryRanking?.(); retryRefresh(); }} className="mt-1 min-h-7 rounded-[4px] px-1 py-1 text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">Tentar novamente</button>
    </div>;
  }
  // The ranking stays clean: a failed media refresh is announced, not printed under the row.
  const mediaStaleNotice = mediaError ? <p role="status" className="sr-only">Não foi possível atualizar a mídia. Exibindo os dados do ranking.</p> : null;
  const displayName = dashboardCreativeDisplayName(
    displayCreative.name,
    displayCreative.creativeId,
    displayCreative.adId,
    displayCreative.attributionLevel === "ad",
  );
  const campaignLabel = displayCreative.campaignName
    ? `${displayCreative.campaignName}${displayCreative.campaignCount > 1 ? ` +${displayCreative.campaignCount - 1}` : ""}`
    : displayCreative.campaignCount > 1
      ? `${displayCreative.campaignCount} campanhas`
      : "Campanha não identificada";
  const isVideo = displayCreative.isVideo || Boolean(displayCreative.videoUrl);
  const videoDestination = isVideo
    ? getDashboardCreativeSafeUrl(displayCreative.permalinkUrl)
      ?? getDashboardCreativeSafeUrl(displayCreative.instagramUrl)
      ?? getDashboardCreativeSafeUrl(displayCreative.videoUrl)
    : null;
  const imageSource = !isVideo
    ? getDashboardCreativeSafeUrl(displayCreative.imageUrl)
      ?? getDashboardCreativeSafeUrl(displayCreative.thumbnailUrl)
    : null;
  const actionLabel = `${rank}º lugar, ${displayName}, ${campaignLabel}, ${displayCreative.leadCount} ${displayCreative.leadCount === 1 ? "lead distinto" : "leads distintos"}. ${isVideo ? "Abrir vídeo" : "Visualizar imagem"}`;
  const rowClassName = "grid min-w-0 w-full grid-cols-[28px_40px_minmax(0,1fr)_auto] items-center gap-2.5 px-2 py-1.5 text-left";
  const interactiveClassName = `${rowClassName} rounded-[6px] transition-colors hover:bg-[var(--app-surface-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary`;
  const rankBackground = TOP_CREATIVE_RANK_BACKGROUNDS[rank - 1];

  const content = (
    <>
      <span
        className={`flex h-[22px] items-center justify-center rounded-[6px] text-[11px] font-medium tabular-nums ${rankBackground ? `${rankBackground} text-[var(--app-text-primary)]` : "bg-[var(--app-surface-soft)] text-[var(--app-text-secondary)]"}`}
        title={`${rank}º lugar`}
      >
        {rank}º
      </span>
      <CreativeThumbnail
        key={`${displayMediaVersion}|${displayMediaGeneration}`}
        creative={displayCreative}
        displayName={displayName}
        onUnavailable={requestRefresh}
        onAvailable={() => setRefreshHint(null)}
      />
      <div className="min-w-0">
        <p className="truncate text-[12px] font-normal leading-4 text-[var(--app-text-primary)]" title={displayName}>
          {displayName}
        </p>
        <p className="mt-0.5 truncate text-[12px] font-normal leading-4 text-[var(--app-text-secondary)]" title={campaignLabel}>
          {campaignLabel}
        </p>
      </div>
      <p className="text-right leading-4">
        <span className="block text-[14px] font-normal tabular-nums text-[var(--app-text-primary)]">{displayCreative.leadCount.toLocaleString("pt-BR")}</span>
        <span className="block text-[11px] font-normal text-[var(--app-text-secondary)]">{displayCreative.leadCount === 1 ? "lead distinto" : "leads distintos"}</span>
      </p>
    </>
  );

  if (videoDestination) {
    return <><a href={videoDestination} target="_blank" rel="noopener noreferrer" aria-label={actionLabel} className={interactiveClassName}>{content}</a>{mediaStaleNotice}</>;
  }
  if (imageSource) {
    return <>
      <button type="button" onClick={() => setPreviewOpen(true)} aria-label={actionLabel} className={interactiveClassName}>{content}</button>
      {mediaStaleNotice}
      {previewOpen ? (
        <CreativeImageDialog
          key={`${displayCreative.key}|${displayMediaVersion}|${displayMediaGeneration}`}
          creative={displayCreative}
          onClose={() => setPreviewOpen(false)}
          onUnavailable={requestRefresh}
          onRetry={retryRefresh}
          isRefreshing={mediaFetching}
          refreshHint={refreshHint}
        />
      ) : null}
    </>;
  }
  return <><div className={rowClassName}>{content}</div>{mediaStaleNotice}</>;
}

function CreativeImageDialog({ creative, onClose, onUnavailable, onRetry, isRefreshing, refreshHint }: { creative: TopCreative | null; onClose: () => void; onUnavailable: () => void; onRetry: () => void; isRefreshing: boolean; refreshHint: string | null }) {
  const [sourceIndex, setSourceIndex] = useState(0);
  const [optimizationFailed, setOptimizationFailed] = useState(false);
  const imageSources = creative
    ? [creative.imageUrl, creative.thumbnailUrl]
      .map(getDashboardCreativeSafeUrl)
      .filter((source): source is string => Boolean(source))
      .filter((source, index, sources) => sources.indexOf(source) === index)
    : [];
  const imageUrl = imageSources[sourceIndex] ?? null;
  const originalImageUrl = imageSources[0] ?? null;
  const postUrl = creative
    ? getDashboardCreativeSafeUrl(creative.permalinkUrl)
      ?? getDashboardCreativeSafeUrl(creative.instagramUrl)
    : null;
  const title = creative
    ? dashboardCreativeDisplayName(creative.name, creative.creativeId, creative.adId, creative.attributionLevel === "ad")
    : "Imagem do criativo";

  return (
    <Dialog open={Boolean(creative && imageSources.length)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90vh] w-[min(96vw,860px)] max-w-[860px] overflow-y-auto rounded-[8px] p-4 sm:p-5">
        <DialogHeader className="min-w-0 pr-6 text-left">
          <DialogTitle className="break-words text-[15px] font-medium leading-5">{title}</DialogTitle>
          <DialogDescription className="break-words text-[11px]">
            {creative?.campaignName ?? "Campanha não identificada"} · {creative?.leadCount.toLocaleString("pt-BR") ?? 0} {creative?.leadCount === 1 ? "lead distinto" : "leads distintos"}
          </DialogDescription>
        </DialogHeader>
        <div className="relative flex h-[58vh] min-h-[240px] max-h-[650px] items-center justify-center overflow-hidden rounded-[6px] bg-[var(--app-surface-soft)]">
          {imageUrl ? (
            <Image src={imageUrl} alt={`Imagem de ${title}`} fill sizes="(max-width: 640px) 96vw, 860px" quality={75} unoptimized={optimizationFailed || !canOptimizeDashboardCreativeImage(imageUrl)} referrerPolicy="no-referrer" className="object-contain" onError={() => {
              if (!optimizationFailed && canOptimizeDashboardCreativeImage(imageUrl)) { setOptimizationFailed(true); return; }
              if (sourceIndex + 1 >= imageSources.length) onUnavailable();
              setOptimizationFailed(false);
              setSourceIndex((current) => current + 1);
            }} />
          ) : (
            <div role="status" className="flex flex-col items-center gap-2 px-3 text-center text-[12px] text-[var(--app-text-secondary)]">
              <p className="flex items-center gap-2"><ImageOff className="h-4 w-4" aria-hidden="true" />Imagem indisponível</p>
              <button type="button" onClick={onRetry} disabled={isRefreshing} className="min-h-9 rounded-[6px] px-3 text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50">{isRefreshing ? "Atualizando imagem…" : "Atualizar imagem"}</button>
              {refreshHint ? <p className="text-[11px]">{refreshHint}</p> : null}
            </div>
          )}
        </div>
        {originalImageUrl || postUrl ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {originalImageUrl ? (
              <a href={originalImageUrl} target="_blank" rel="noopener noreferrer" className="inline-flex w-fit items-center gap-1 text-[11px] font-medium text-primary underline-offset-2 hover:underline">
                Abrir imagem em nova aba <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            ) : null}
            {postUrl && postUrl !== originalImageUrl ? (
              <a href={postUrl} target="_blank" rel="noopener noreferrer" className="inline-flex w-fit items-center gap-1 text-[11px] font-medium text-primary underline-offset-2 hover:underline">
                Abrir publicação <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            ) : null}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function TopCreativesSkeleton() {
  return (
    <div aria-label="Carregando criativos com mais leads" className="space-y-1">
      {[0, 1, 2, 3].map((index) => (
        <div key={index} className="flex gap-3 py-2">
          <Skeleton className="h-14 w-14 shrink-0 rounded-[6px]" />
          <div className="flex min-w-0 flex-1 flex-col justify-between py-1">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-1/2" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function TopCreativesCard({ filters, filtersReady }: TopCreativesCardProps) {
  const sectionRef = useRef<HTMLElement>(null);
  const [nearViewport, setNearViewport] = useState(false);

  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;
    if (typeof IntersectionObserver === "undefined") {
      let cancelled = false;
      queueMicrotask(() => {
        if (!cancelled) setNearViewport(true);
      });
      return () => { cancelled = true; };
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setNearViewport(true);
        observer.disconnect();
      }
    }, { rootMargin: "320px 0px" });
    observer.observe(section);
    return () => observer.disconnect();
  }, []);

  const { data, dataUpdatedAt = 0, isPending, isError, isAccessBlocked, error, refetch } = useDashboardCreatives(filters, {
    enabled: filtersReady && nearViewport,
  });
  const failureState = isAccessBlocked ? "unavailable" : getDashboardStatsFailureState(data !== undefined, isError, error);
  const visibleData = failureState === "unavailable" ? undefined : data;
  const loading = !visibleData && (!filtersReady || !nearViewport || isPending);
  const filterScope = JSON.stringify(getDashboardFiltersQueryKey(filters));

  return (
    <section ref={sectionRef} aria-labelledby="dashboard-creatives-title" className="app-scrollbar-on-hover h-full min-w-0">
      <div className="flex h-full min-w-0 flex-col rounded-[12px] bg-[var(--app-surface-solid)] p-4">
        <div className="mb-2 flex min-h-7 min-w-0 items-center justify-between gap-2">
          <h3 id="dashboard-creatives-title" className="min-w-0 text-[14px] font-normal leading-5 text-[var(--app-text-primary)]">
            Criativos por leads distintos
          </h3>
          {visibleData?.creatives.length ? (
            <span className="shrink-0 text-[12px] font-light text-[var(--app-text-secondary)]">
              Top {visibleData.creatives.length}
            </span>
          ) : null}
        </div>
        <div className="flex min-h-0 flex-1 flex-col">
          {failureState === "stale" ? <p role="status" className="mb-2 text-[11px] text-[var(--app-text-secondary)]">Não foi possível atualizar. Exibindo a última consulta. <button type="button" className="text-primary underline" onClick={() => void refetch()}>Tentar novamente</button></p> : null}
          {failureState === "unavailable" ? (
            <DashboardChartError message={getDashboardStatsErrorDescription(error)} onRetry={() => void refetch()} />
          ) : loading ? (
            <TopCreativesSkeleton />
          ) : !visibleData?.creatives.length ? (
            <p className="py-8 text-center text-[12px] font-light text-[var(--app-text-secondary)]">
              Nenhum criativo ou anúncio identificado para os filtros selecionados.
            </p>
          ) : (
            // On desktop the ranking scrolls inside the card instead of being cut off;
            // six compact rows fit without scrolling.
            <div className="relative min-h-[318px] flex-1 max-lg:min-h-0">
            <div role="region" aria-label="Ranking de criativos, lista rolável" tabIndex={visibleData.creatives.length > 5 ? 0 : undefined} className="app-scrollbar overflow-y-auto overscroll-contain rounded-[6px] pr-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary max-lg:max-h-[420px] lg:absolute lg:inset-0">
              <div role="list" aria-label="Criativos com mais leads">
                {visibleData.creatives.map((creative, index) => (
                  <div key={`${filterScope}:${creative.key}`} role="listitem" className="border-b border-[var(--app-border)] last:border-b-0">
                    <CreativeRow creative={creative} rank={index + 1} filters={filters} rankingUpdatedAt={dataUpdatedAt} onRetryRanking={() => void refetch()} />
                  </div>
                ))}
              </div>
            </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
