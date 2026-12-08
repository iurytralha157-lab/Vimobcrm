import { Crosshair } from 'lucide-react';
import { ptBR } from 'date-fns/locale';
import { MetaCreativePreview } from '@/components/features/meta';
import type { UnifiedHistoryEvent } from '@/hooks/use-lead-history';
import { getSafeMetaCreativeUrl } from '@/lib/analytics/meta-creative-image';
import { cn } from '@/lib/utils';
import { CampaignTrackingDetailsBody } from './CampaignTrackingHover';
import { getLeadSourceLabel, hasLeadTrackingData, metaText, trackingSourceLabel } from './tracking';
import type { CampaignTrackingDetails } from './types';
import { formatDateSafely } from './utils';
import { formAnswersFromHistory } from './origin-answers';

type LeadOriginPanelProps = {
  leadFirstName: string;
  source: string;
  createdAt: string | null | undefined;
  tracking: CampaignTrackingDetails | null;
  trackingLoading: boolean;
  trackingError: boolean;
  onRetryTracking: () => void;
  historyEvents: UnifiedHistoryEvent[] | undefined;
  historyComplete: boolean;
  answersStatus?: 'loading' | 'error';
  hasOlderAnswers?: boolean;
  loadingOlderAnswers?: boolean;
  onLoadOlderAnswers?: () => void;
};

export function LeadOriginPanel({
  leadFirstName, source, createdAt, tracking, trackingLoading, trackingError, onRetryTracking, historyEvents, historyComplete, answersStatus,
  hasOlderAnswers, loadingOlderAnswers, onLoadOlderAnswers,
}: LeadOriginPanelProps) {
  const sourceLabel = trackingSourceLabel(tracking?.platform) || getLeadSourceLabel(source);
  const capturedAt = tracking?.created_at || createdAt;
  const answers = formAnswersFromHistory(historyEvents);
  const hasTracking = hasLeadTrackingData(tracking);
  const creativeImage = getSafeMetaCreativeUrl(tracking?.creative_url);
  const creativeVideo = getSafeMetaCreativeUrl(tracking?.creative_video_url);
  const creativeLink = getSafeMetaCreativeUrl(tracking?.creative_link_url)
    || getSafeMetaCreativeUrl(tracking?.creative_instagram_url);
  const hasCreative = Boolean(creativeImage || creativeVideo || creativeLink);
  const creativeName = metaText(tracking?.ad_name) || metaText(tracking?.campaign_name) || 'do anúncio';

  return (
    <div className="@container/origin space-y-3">
      <section className="flex items-start gap-3 rounded-[8px] bg-[var(--app-surface-soft)] p-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] bg-primary/50 text-white">
          <Crosshair strokeWidth={1.5} className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <p className="text-[13px] font-normal">{leadFirstName} entrou por {sourceLabel}</p>
          {capturedAt && (
            <p className="mt-0.5 text-xs font-light text-[var(--app-text-tertiary)]">
              Capturado em {formatDateSafely(capturedAt, "dd/MM/yyyy 'às' HH:mm", ptBR, capturedAt)}
            </p>
          )}
          {!hasTracking && !trackingLoading && !trackingError && (
            <p className="mt-2 text-xs font-light text-[var(--app-text-secondary)]">
              Sem anúncio, formulário ou UTMs ligados a este lead. Quando o lead chega por um anúncio, aqui aparecem a campanha, o criativo e as respostas do formulário.
            </p>
          )}
        </div>
      </section>

      {(hasTracking || trackingLoading || trackingError) && (
        <div className={cn('grid gap-3', hasCreative && '@min-[508px]/origin:grid-cols-2')}>
          <section className="min-w-0 rounded-[8px] bg-[var(--app-surface-soft)]">
            <h3 className="px-3 pt-3 text-[10px] font-normal uppercase tracking-[0.06em] text-[var(--app-text-tertiary)]">Campanha</h3>
            <CampaignTrackingDetailsBody
              leadMeta={tracking}
              loading={trackingLoading}
              error={trackingError}
              onRetry={onRetryTracking}
              scrollClassName="[&_a]:text-xs! [&_a]:font-[200]! [&_a_svg]:size-3.5! [&_a_svg]:[stroke-width:1.5]"
            />
          </section>

          {hasCreative && (
            <section className="flex min-w-0 flex-col gap-2 rounded-[8px] bg-[var(--app-surface-soft)] p-3">
              <h3 className="text-[10px] font-normal uppercase tracking-[0.06em] text-[var(--app-text-tertiary)]">Criativo</h3>
              <div className="relative h-48 @min-[508px]/origin:h-auto @min-[508px]/origin:flex-1">
                <MetaCreativePreview
                  creative={{
                    name: creativeName,
                    type: creativeVideo ? 'video' : 'image',
                    thumbnailUrl: null,
                    creativeUrl: creativeImage,
                    videoUrl: creativeVideo,
                    permalinkUrl: creativeLink,
                  }}
                  size="preview"
                  sizes="(max-width: 767px) calc(100vw - 48px), 420px"
                  optimizeImages
                  className="absolute inset-0 [&>div]:h-full [&>div]:w-full [&>div]:max-w-none [&>a]:absolute [&>a]:right-2 [&>a]:top-2 [&>a]:bg-[var(--app-surface-solid)]"
                />
              </div>
            </section>
          )}
        </div>
      )}

      <section className="rounded-[8px] bg-[var(--app-surface-soft)] p-3">
        <h3 className="text-[10px] font-normal uppercase tracking-[0.06em] text-[var(--app-text-tertiary)]">Respostas do formulário</h3>
        {answers.length > 0 ? (
          <dl className="mt-2 space-y-2">
            {answers.map((item) => (
              <div key={item.id} className="rounded-[6px] bg-[var(--app-surface-solid)] px-3 py-2">
                <dt className="text-xs font-light text-[var(--app-text-tertiary)]">{item.question}</dt>
                <dd className="mt-0.5 whitespace-pre-wrap break-words text-xs font-normal">{item.answer}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="mt-2 text-xs font-light text-[var(--app-text-secondary)]">
            {answersStatus === 'loading' ? 'Carregando respostas do formulário…'
              : answersStatus === 'error' ? 'Não foi possível carregar as respostas do formulário.'
              : historyComplete ? 'Nenhuma resposta de formulário registrada.' : 'Nenhuma resposta encontrada no histórico carregado.'}
          </p>
        )}
        {hasOlderAnswers && onLoadOlderAnswers && (
          <button
            type="button"
            disabled={loadingOlderAnswers}
            onClick={onLoadOlderAnswers}
            className="mt-2 min-h-8 rounded-[6px] bg-[var(--app-surface-solid)] px-2.5 text-xs font-[200]! text-[var(--app-text-secondary)] hover:bg-[var(--app-surface-hover)] disabled:opacity-50"
          >
            {loadingOlderAnswers ? 'Buscando respostas...' : 'Buscar respostas mais antigas'}
          </button>
        )}
      </section>
    </div>
  );
}
