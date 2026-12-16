import { useCallback, useState, memo, type CSSProperties, type HTMLAttributes, type RefCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Phone, Mail, MessageCircle, Clock, User, Zap, Trophy, XCircle, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Draggable } from '@hello-pangea/dnd';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useFloatingChat } from '@/contexts/FloatingChatContext';
import { formatPhoneForDisplay, normalizePhoneToE164 } from '@/lib/phone-utils';
import { SlaBadge } from './SlaBadge';
import { useRecordFirstResponseOnAction } from '@/hooks/use-first-response';
import { useRecordLeadContactOutcome } from '@/hooks/leads/use-record-lead-contact-outcome';
import { TaskOutcomeDialog, TaskOutcome } from '@/components/features/leads/TaskOutcomeDialog';
import { useAuth } from '@/contexts/AuthContext';
import { ReentryBadge } from '@/components/features/leads/ReentryBadge';
import { BRAND_COLORS } from '@/config/brand-colors';
import { getTagColorStyleWithWhiteText } from '@/lib/tag-color';
import {
  formatCompactBRLCurrency as formatCurrency,
  formatUnspacedBRLCurrency,
} from '@/lib/utils/formatting';
import { getErrorObjectMessage } from '@/lib/api/vimob-error';
import { getLeadDisplayValue } from '@/lib/lead-display-value';
import { toast } from 'sonner';
import { QueuePoolClaimButton } from '@/components/features/leads/QueuePoolClaimButton';
import type { QueuePool } from '@/lib/validation/queue-runtime';
import { getDisplayInitial, normalizeDisplayName } from '@/lib/display-name';
import { useLeadDetailOperationScope } from '@/hooks/leads/use-lead-detail-operation-scope';
import { getGlobalSignOutSessionId } from '@/lib/auth/global-sign-out';
import { useLeadCardOutcomeDraft } from '@/hooks/leads/use-lead-card-outcome-draft';

// Deal status labels and colors
const dealStatusConfig = {
  open: {
    label: 'Aberto',
    color: 'bg-muted text-muted-foreground',
    icon: null
  },
  won: {
    label: 'Ganho',
    color: 'bg-[var(--lead-status-won-bg)] text-[var(--lead-status-won-fg)]',
    icon: Trophy
  },
  lost: {
    label: 'Perdido',
    color: 'bg-[var(--lead-status-lost-bg)] text-[var(--lead-status-lost-fg)]',
    icon: XCircle
  }
};

type LeadTag = {
  name?: string | null;
  color?: string | null;
};

type LeadInterest = {
  code?: string | null;
  title?: string | null;
  name?: string | null;
  preco?: number | null;
  price?: number | null;
};

type LeadCardLead = {
  queue_pool?: QueuePool | null;
  id: string;
  can_operate?: boolean;
  can_progress?: boolean;
  name?: string | null;
  phone?: string | null;
  email?: string | null;
  organization_id?: string | null;
  assigned_user_id?: string | null;
  created_at?: string | null;
  stage_entered_at?: string | null;
  first_response_at?: string | null;
  first_response_seconds?: number | null;
  first_response_is_automation?: boolean | null;
  sla_status?: string | null;
  sla_seconds_elapsed?: number | null;
  whatsapp_avatar_url?: string | null;
  whatsapp_picture?: string | null;
  contact_picture?: string | null;
  interest_property?: LeadInterest | null;
  property?: LeadInterest | null;
  valor_interesse?: number | null;
  source?: string | null;
  lead_meta?: Array<{
    platform?: string | null;
    campaign_name?: string | null;
  }> | null;
  tags?: LeadTag[] | null;
  reentry_count?: number | null;
  last_entry_at?: string | null;
  deal_status?: string | null;
  assignee?: {
    avatar_url?: string | null;
    name?: string | null;
  } | null;
};

export type LeadCardDragPresentation = {
  innerRef: RefCallback<HTMLElement>;
  cardProps?: HTMLAttributes<HTMLElement>;
  handleProps?: HTMLAttributes<HTMLDivElement>;
  handleRef?: RefCallback<HTMLDivElement>;
  style?: CSSProperties;
  isDragging?: boolean;
  /** Measured sortable origins keep their geometry; clones/legacy keep decoration. */
  decorateDragging?: boolean;
  isDropAnimating?: boolean;
};

interface LeadCardProps {
  lead: LeadCardLead;
  onClick: (lead: LeadCardLead) => void;
  index: number;
  onAssignNow: (leadId: string) => void;
  isDragDisabled: boolean;
  hasWhatsAppModule: boolean;
  canViewWhatsApp: boolean;
  canOperateWhatsApp: boolean;
  tourTarget?: string;
  nowMs?: number;
  className?: string;
  dragPresentation?: LeadCardDragPresentation;
  isMovePending?: boolean;
}

// Tempo na coluna: minutos, depois horas e, a partir de 24 horas, dias
// (ex.: "30min", "2h", "1 dia", "24 dias"). O mesmo texto é calculado em
// lib/pipeline-lead-card-clock.ts, que decide quando o card redesenha.
const formatShortTime = (date: Date, nowMs = Date.now()): string => {
  const enteredAtMs = date.getTime();
  if (!Number.isFinite(enteredAtMs)) return '—';
  const diffMs = Math.max(0, nowMs - enteredAtMs);
  const diffHrs = Math.floor(diffMs / 3600000);
  if (diffHrs === 0) {
    const diffMins = Math.floor(diffMs / 60000);
    return `${diffMins}min`;
  }
  if (diffHrs < 24) return `${diffHrs}h`;
  const diffDays = Math.floor(diffHrs / 24);
  return diffDays === 1 ? '1 dia' : `${diffDays} dias`;
};
export const LeadCard = memo(function LeadCard({
  lead,
  onClick,
  index,
  onAssignNow,
  isDragDisabled = false,
  hasWhatsAppModule,
  canViewWhatsApp,
  canOperateWhatsApp,
  tourTarget,
  nowMs = Date.now(),
  className,
  dragPresentation,
  isMovePending = false,
}: LeadCardProps) {
  const { openNewChat } = useFloatingChat();
  const { activeOrganization, profile, user, session } = useAuth();
  const queryClient = useQueryClient();
  const { recordFirstResponse } = useRecordFirstResponseOnAction();
  const recordContactOutcome = useRecordLeadContactOutcome();
  const [outcomeDialogOpen, setOutcomeDialogOpen] = useState(false);
  const [outcomeType, setOutcomeType] = useState<'call' | 'email'>('call');
  const cardOutcomeDraft = useLeadCardOutcomeDraft(activeOrganization.organizationId, user?.id,
    getGlobalSignOutSessionId(session), lead.id, outcomeType);
  const leadName = normalizeDisplayName(lead.name, 'Lead');
  const stageTime = lead.stage_entered_at
    ? formatShortTime(new Date(lead.stage_entered_at), nowMs)
    : '-';
  const poolReadOnly = Boolean(lead.queue_pool && !lead.assigned_user_id);
  const canRecordContact = !poolReadOnly && (lead.can_progress ?? lead.can_operate) === true;
  const captureCardOperation = useLeadDetailOperationScope(
    lead.id, activeOrganization.organizationId, user?.id || null, queryClient,
    canRecordContact, getGlobalSignOutSessionId(session),
  );
  const hasPhone = !!lead.phone;
  const hasEmail = !!lead.email;
  const canUseWhatsApp = !poolReadOnly && hasPhone && hasWhatsAppModule && canViewWhatsApp;
  const whatsappActionLabel = poolReadOnly ? (lead.queue_pool?.kind === 'unassigned' ? 'Pegue o lead antes de iniciar o atendimento' : 'Assuma o lead antes de iniciar o atendimento') : !hasPhone
    ? 'Sem telefone'
    : !hasWhatsAppModule
      ? 'Módulo de WhatsApp indisponível'
      : !canViewWhatsApp
        ? 'Sem permissão para ver o WhatsApp'
        : canOperateWhatsApp
          ? 'Abrir WhatsApp'
          : 'Ver mensagens';
  const leadAvatarUrl = lead.whatsapp_avatar_url || lead.whatsapp_picture || lead.contact_picture || null;

  const valorInteresse = getLeadDisplayValue(lead);
  const interestLabel = lead.interest_property?.code || lead.interest_property?.title ||
                        lead.property?.code || lead.property?.title || null;

  // Verifica se o lead tem tags de prioridade alta
  const hasHighPriority = lead.tags?.some((tag) => {
    const tagName = tag.name?.toLowerCase() || '';
    return tagName.includes('urgente') || tagName.includes('vip') || tagName.includes('prioridade') || tagName.includes('hot');
  });

  // Esquema de cores dinâmico baseado na prioridade
  const iconColors = hasHighPriority ? {
    phone: "bg-[var(--lead-action-phone-priority-bg)] text-[var(--lead-action-phone-priority-fg)] hover:bg-[var(--lead-action-phone-priority-hover)]",
    whatsapp: "bg-[var(--lead-action-whatsapp-priority-bg)] text-[var(--lead-action-whatsapp-priority-fg)] hover:bg-[var(--lead-action-whatsapp-priority-hover)]",
    email: "bg-[var(--lead-action-email-priority-bg)] text-[var(--lead-action-email-priority-fg)] hover:bg-[var(--lead-action-email-priority-hover)]"
  } : {
    phone: "bg-[var(--lead-action-phone-bg)] text-[var(--lead-action-phone-fg)] hover:bg-[var(--lead-action-phone-hover)]",
    whatsapp: "bg-[var(--lead-action-whatsapp-bg)] text-[var(--lead-action-whatsapp-fg)] hover:bg-[var(--lead-action-whatsapp-hover)]",
    email: "bg-[var(--lead-action-email-bg)] text-[var(--lead-action-email-fg)] hover:bg-[var(--lead-action-email-hover)]"
  };
  const handlePhoneClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!canRecordContact) return;
    if (lead.phone) {
      const phoneHref = normalizePhoneToE164(lead.phone);
      if (!phoneHref) return;
      window.open(`tel:${phoneHref}`, '_blank');
      setOutcomeType('call');
      setOutcomeDialogOpen(true);
    }
  };
  const handleWhatsAppClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (lead.phone && canUseWhatsApp) {
      openNewChat(lead.phone, leadName, lead.id);
    }
  };
  const handleEmailClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!canRecordContact) return;
    if (lead.email) {
      const gmailUrl = `https://mail.google.com/mail/view=cm&fs=1&tf=1&to=${encodeURIComponent(lead.email)}`;
      window.open(gmailUrl, '_blank');
      setOutcomeType('email');
      setOutcomeDialogOpen(true);
    }
  };

  const handleOutcomeConfirm = async (outcome: TaskOutcome, notes: string) => {
    if (!canRecordContact) return false;
    let operation: ReturnType<typeof captureCardOperation>;
    try {
      operation = captureCardOperation();
    } catch {
      return false;
    }
    let command: ReturnType<typeof cardOutcomeDraft.getSubmission>;
    try {
      command = cardOutcomeDraft.getSubmission(outcome, notes);
      if (!cardOutcomeDraft.beginSubmission(command)) return false;
    } catch {
      if (operation.isCurrent()) toast.error('Não foi possível preparar o registro. Confira o resultado e as anotações.');
      return false;
    }
    try {
      try {
        await recordContactOutcome.mutateAsync({ leadId: lead.id, ...command });
      } catch (error) {
        if (!operation.isCurrent()) return false;
        toast.error(`Não foi possível registrar a atividade: ${getErrorObjectMessage(error)}`);
        throw error;
      }
    const draftAcknowledged = cardOutcomeDraft.acknowledgeSavedCommand(command);
    if (!operation.isCurrent()) return false;
    const responseParams = {
      leadId: lead.id,
      organizationId: lead.organization_id || activeOrganization.organizationId || '',
      channel: outcomeType === 'call' ? 'phone' as const : 'email' as const,
      actorUserId: profile?.id || null,
      firstResponseAt: lead.first_response_at,
      firstResponseIsAutomation: lead.first_response_is_automation,
    };
    try {
      await recordFirstResponse(responseParams);
    } catch {
      if (!operation.isCurrent()) return false;
      toast.warning('Atividade salva, mas o tempo do primeiro contato não foi registrado.', {
        action: {
          label: 'Tentar registro',
          onClick: () => {
            if (!operation.isCurrent()) return;
            void recordFirstResponse(responseParams).then(
              () => { if (operation.isCurrent()) toast.success('Primeiro contato registrado.'); },
              () => { if (operation.isCurrent()) toast.error('Ainda não foi possível registrar o tempo do primeiro contato.'); },
            );
          },
        },
      });
    }
    if (!operation.isCurrent()) return false;
    if (!draftAcknowledged) {
      toast.info('O resultado anterior foi confirmado. Suas novas anotações foram mantidas.');
      return false;
    }
    setOutcomeDialogOpen(false);
    return true;
    } finally {
      cardOutcomeDraft.endSubmission(command);
    }
  };
  const isLost = lead.deal_status === 'lost';
  const isWon = lead.deal_status === 'won';
  const hasLeadLabels = Boolean(
    (lead.deal_status && lead.deal_status !== 'open')
    || (lead.tags && lead.tags.length > 0)
  );

  // Verificar se o lead foi criado há menos de 10 segundos (aguardando atribuição via round-robin)
  const handleCardClick = useCallback(() => {
    onClick(lead);
  }, [lead, onClick]);

  const handleCardKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || (isDragDisabled && event.key === ' ')) {
      event.preventDefault();
      handleCardClick();
    }
  }, [handleCardClick, isDragDisabled]);

  const isRecentlyCreated = lead.created_at &&
    !lead.assigned_user_id &&
    (nowMs - new Date(lead.created_at).getTime()) < 10000;
  const isAssigneeHydrating = Boolean(lead.assigned_user_id && !lead.assignee);

  const renderCard = ({ innerRef, cardProps, handleProps, handleRef, style: providedStyle, isDragging = false, decorateDragging = true, isDropAnimating = false }: LeadCardDragPresentation) => {
        const cardStyle = {
          ...providedStyle,
          transition: isDropAnimating
            ? 'transform 1ms linear'
            : isDragging
              ? 'none'
              : providedStyle?.transition,
          willChange: isDragging || isDropAnimating ? 'transform' : undefined,
        };

        return (
        <article
          data-tour={tourTarget}
          ref={innerRef}
          {...cardProps}
          style={cardStyle}
          className={cn(
            "group relative rounded-[8px] bg-[var(--app-lead-card)] p-3 hover:-translate-y-0.5 hover:bg-[var(--app-lead-card-hover)]",
            isDragging || isDropAnimating
              ? "transition-none"
              : "transition-[background-color,box-shadow,transform] duration-150",
            isDragging && decorateDragging && "rotate-1 scale-[1.02] ring-1 ring-primary/45",
            isLost && "bg-[var(--lead-status-lost-card)] hover:bg-[var(--lead-status-lost-card-hover)]",
            isWon && "bg-[var(--lead-status-won-card)] hover:bg-[var(--lead-status-won-card-hover)]",
             className,
          )}
        >
          <div
            ref={handleRef}
            {...handleProps}
            role="button"
            tabIndex={0}
            aria-label={isDragDisabled
              ? `Abrir detalhes do lead ${leadName}`
              : `${leadName}: pressione Enter para abrir os detalhes ou Espaço para mover o card`}
            onClick={handleCardClick}
            onKeyDown={(event) => {
              if (!isDragging) handleCardKeyDown(event);
              if (!event.defaultPrevented) handleProps?.onKeyDown?.(event);
            }}
            className="absolute inset-0 z-20 cursor-pointer rounded-[8px] outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-primary/50"
          />

          <div className="pointer-events-none relative">
          {/* Deal Status Badge + Tags */}
          {hasLeadLabels && (
            <div className="mb-2 flex flex-wrap items-center gap-1">
              {/* Deal Status Badge */}
              {lead.deal_status && lead.deal_status !== 'open' && <span data-lead-card-part="label" className={cn("inline-flex h-[18px] items-center justify-center gap-0.5 rounded px-1.5 text-[9px] font-normal leading-none", dealStatusConfig[lead.deal_status as keyof typeof dealStatusConfig].color)}>
                  {dealStatusConfig[lead.deal_status as keyof typeof dealStatusConfig].icon && (() => {
              const Icon = dealStatusConfig[lead.deal_status as keyof typeof dealStatusConfig].icon;
              return Icon ? <Icon className="h-2.5 w-2.5" /> : null;
            })()}
                  {dealStatusConfig[lead.deal_status as keyof typeof dealStatusConfig].label}
                </span>}

              {/* Tags - primeira tag em destaque */}
              {lead.tags && lead.tags.length > 0 ? (
                  <>
                    <span
                      data-lead-card-part="label tag"
                      title={lead.tags[0].name || undefined}
                      className="inline-flex h-[18px] items-center justify-center rounded-[4px] border-0 px-1.5 text-[10px] font-light leading-none"
                      style={getTagColorStyleWithWhiteText(lead.tags[0].color)}
                    >
                      {lead.tags[0].name}
                    </span>
                    {lead.tags.length > 1 && (
                      <TooltipProvider delayDuration={100}>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span
                              data-lead-card-part="caption tag-count"
                              className="pointer-events-auto relative z-30 inline-flex h-[18px] cursor-help items-center text-[10px] leading-none text-muted-foreground"
                              aria-label={`Ver mais ${lead.tags.length - 1} tags`}
                              tabIndex={0}
                              onPointerDown={(event) => event.stopPropagation()}
                              onClick={(event) => event.stopPropagation()}
                            >
                              +{lead.tags.length - 1}
                            </span>
                          </TooltipTrigger>
                          <TooltipContent side="bottom" className="max-w-[220px] border-0 p-2">
                            <div className="flex flex-wrap gap-1">
                              {lead.tags.slice(1).map((tag, hiddenTagIndex) => (
                                <span
                                  key={`${tag.name || 'tag'}-${hiddenTagIndex}`}
                                  className="inline-flex h-[18px] items-center rounded-[4px] px-1.5 text-[10px] font-light leading-none"
                                  style={getTagColorStyleWithWhiteText(tag.color)}
                                >
                                  {tag.name || 'Sem nome'}
                                </span>
                              ))}
                            </div>
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    )}
                  </>
                ) : null}
            </div>
          )}



          <div className="flex items-start justify-between mb-2">
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <div className="relative shrink-0">
                <Avatar className="h-8 w-8">
                  <AvatarImage src={leadAvatarUrl || undefined} alt={leadName} />
                  <AvatarFallback className="bg-primary/50 text-white text-xs font-medium">
                    {getDisplayInitial(leadName) || <User className="h-4 w-4" />}
                  </AvatarFallback>
                </Avatar>
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <h4 data-lead-card-part="name" className="truncate text-[13px] font-normal text-foreground">{leadName}</h4>
                  <ReentryBadge
                    count={lead.reentry_count}
                    lastEntryAt={lead.last_entry_at}
                    className="pointer-events-auto relative z-30"
                  />
                </div>
                {lead.phone && <p data-lead-card-part="caption" className="text-[12px] text-muted-foreground truncate">{formatPhoneForDisplay(lead.phone)}</p>}
              </div>
            </div>

            {/* A superfície transparente acima mantém clique e arraste no card inteiro. */}
          </div>

          {/* Source indicator: WhatsApp, Meta, Google, or Website */}
          {(() => {
            const meta = lead.lead_meta?.[0];
            const platform = meta?.platform?.toLowerCase();
            const source = lead.source?.toLowerCase();
            const campaignName = meta?.campaign_name?.trim();
            const interestProp = lead.interest_property;

            // WhatsApp campaign (must precede Meta because CTWA can have platform=meta)
            if (source === 'whatsapp') {
              return (
                <div
                  data-lead-card-part="source"
                  aria-label={campaignName ? `WhatsApp: ${campaignName}` : 'WhatsApp'}
                  className="flex items-center gap-1.5 -mt-1 mb-1 min-w-0"
                  role="img"
                  title={campaignName || undefined}
                >
                  <svg
                    aria-hidden="true"
                    className="h-3 w-3 shrink-0 text-[#25D366]"
                    fill="currentColor"
                    viewBox="0 0 32 32"
                  >
                    <path d="M16.02 3.2c-7.05 0-12.78 5.62-12.78 12.55 0 2.22.6 4.39 1.74 6.29L3.2 28.8l6.96-1.72a12.9 12.9 0 0 0 5.86 1.42c7.05 0 12.78-5.62 12.78-12.55S23.07 3.2 16.02 3.2Zm0 22.98c-1.86 0-3.68-.49-5.27-1.41l-.38-.22-4.13 1.02 1.06-3.97-.25-.41a10.22 10.22 0 0 1-1.49-5.44c0-5.65 4.7-10.24 10.46-10.24 5.77 0 10.46 4.59 10.46 10.24s-4.69 10.43-10.46 10.43Z" />
                    <path d="M21.94 18.55c-.32-.16-1.89-.92-2.18-1.03-.29-.1-.5-.16-.71.16-.21.31-.82 1.02-1 1.23-.18.21-.37.24-.69.08-.32-.16-1.34-.49-2.55-1.55-.94-.83-1.58-1.86-1.76-2.17-.18-.31-.02-.48.14-.64.14-.14.32-.37.48-.55.16-.18.21-.31.32-.52.1-.21.05-.39-.03-.55-.08-.16-.71-1.69-.97-2.32-.26-.61-.52-.53-.71-.54h-.6c-.21 0-.55.08-.84.39-.29.31-1.1 1.07-1.1 2.61s1.13 3.03 1.29 3.24c.16.21 2.22 3.34 5.38 4.68.75.32 1.34.51 1.8.65.76.24 1.45.2 2 .12.61-.09 1.89-.76 2.16-1.5.26-.73.26-1.36.18-1.5-.08-.13-.29-.21-.61-.37Z" />
                  </svg>
                  {campaignName && (
                    <span data-lead-card-part="source-label" className="text-[10px] text-muted-foreground/80 truncate leading-none">{campaignName}</span>
                  )}
                </div>
              );
            }

            // Meta campaign
            if (platform === 'meta' || platform === 'facebook' || source === 'meta' || source === 'facebook') {
              if (!campaignName) return null;
              return (
                <div data-lead-card-part="source" className="flex items-center gap-1.5 -mt-1 mb-1 min-w-0">
                  <svg className="h-3 w-3 shrink-0" viewBox="0 0 24 24" fill={BRAND_COLORS.meta}>
                    <path d="M24 12.073C24 5.405 18.627 0 12 0S0 5.405 0 12.073C0 18.1 4.388 23.094 10.125 24v-8.437H7.078v-3.49h3.047V9.41c0-3.018 1.793-4.684 4.533-4.684 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.93-1.956 1.886v2.273h3.328l-.532 3.49h-2.796V24C19.612 23.094 24 18.1 24 12.073z"/>
                  </svg>
                  <span data-lead-card-part="source-label" className="text-[10px] text-muted-foreground/80 truncate leading-none">{campaignName}</span>
                </div>
              );
            }

            // Google campaign
            if (platform === 'google' || source === 'google') {
              if (!campaignName) return null;
              return (
                <div data-lead-card-part="source" className="flex items-center gap-1.5 -mt-1 mb-1 min-w-0">
                  <svg className="h-3 w-3 shrink-0" viewBox="0 0 24 24">
                    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 01-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill={BRAND_COLORS.google.blue}/>
                    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill={BRAND_COLORS.google.green}/>
                    <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18A10.96 10.96 0 001 12c0 1.77.42 3.45 1.18 4.93l3.66-2.84z" fill={BRAND_COLORS.google.yellow}/>
                    <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill={BRAND_COLORS.google.red}/>
                  </svg>
                  <span data-lead-card-part="source-label" className="text-[10px] text-muted-foreground/80 truncate leading-none">{campaignName}</span>
                </div>
              );
            }

            // Website / property interest
            if ((source === 'site' || source === 'website') && interestProp) {
              const label = interestProp.code
                ?
                 `${interestProp.code} · ${(interestProp.title || '').substring(0, 20)}${(interestProp.title || '').length > 20 ? '…' : ''}`
                : (interestProp.title || '').substring(0, 30);
              return (
                <div data-lead-card-part="source" className="flex items-center gap-1.5 -mt-1 mb-1 min-w-0">
                  <svg className="h-3 w-3 shrink-0 text-muted-foreground" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>
                  </svg>
                  <span data-lead-card-part="source-label" className="text-[10px] text-muted-foreground/80 truncate leading-none">{label}</span>
                </div>
              );
            }

            // Generic source
            if (lead.source) {
              return (
                <div data-lead-card-part="source" className="flex items-center gap-1.5 -mt-1 mb-1 min-w-0">
                  <div className="h-3 w-3 rounded-full bg-primary/20 flex items-center justify-center shrink-0">
                    <Zap className="h-2 w-2 text-primary" />
                  </div>
                  <span data-lead-card-part="source-label" className="text-[10px] text-muted-foreground/80 truncate leading-none capitalize">{lead.source}</span>
                </div>
              );
            }

            return null;
          })()}

          {/* Separador */}
          <div data-lead-card-part="divider" className="my-2 -mx-3 border-t border-[var(--app-lead-card-divider)]" />
          </div>

          {/* Linha de ações rápidas e infos */}
          <TooltipProvider delayDuration={100}>
            <div data-lead-card-part="actions" className="pointer-events-none relative z-30 flex flex-wrap items-center gap-1.5">
              {/* Avatar do responsável ou badge "Sem responsável" / "Atribuindo..." */}
              {lead.queue_pool && !lead.assigned_user_id ? <QueuePoolClaimButton lead={lead} compact leadName={leadName} /> : lead.assignee ? <Tooltip>
                  <TooltipTrigger asChild>
                    <Avatar
                      data-lead-card-part="owner"
                      tabIndex={0}
                      aria-label={`Responsável: ${lead.assignee.name || 'não informado'}`}
                      className="pointer-events-auto h-10 w-10 shrink-0 md:h-6 md:w-6"
                    >
                      <AvatarImage src={lead.assignee.avatar_url || undefined} alt="" />
                      <AvatarFallback className="text-[10px] bg-primary/50 text-white">
                        {lead.assignee.name?.[0] || ''}
                      </AvatarFallback>
                    </Avatar>
                  </TooltipTrigger>
                  <TooltipContent data-lead-card-part="owner-tooltip" side="bottom" className="text-xs font-light">
                    {lead.assignee.name}
                  </TooltipContent>
                </Tooltip> : isAssigneeHydrating ? (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Badge
                        data-lead-card-part="assignment"
                        tabIndex={0}
                        aria-label="Carregando responsável"
                        variant="secondary"
                        className="pointer-events-auto bg-[var(--app-surface-soft)] px-1.5 py-0.5 text-[9px] font-normal text-muted-foreground"
                      >
                        Responsável
                      </Badge>
                    </TooltipTrigger>
                    <TooltipContent side="bottom" className="text-xs">
                      Carregando responsável
                    </TooltipContent>
                  </Tooltip>
                ) : lead.can_operate !== true ? (
                  <Badge
                    data-lead-card-part="assignment"
                    variant="secondary"
                    className="bg-[var(--app-surface-soft)] px-1.5 py-0.5 text-[9px] font-normal text-muted-foreground"
                  >
                    Sem responsável
                  </Badge>
                ) : isRecentlyCreated ? (
                  <Badge data-lead-card-part="assignment" variant="secondary" className="animate-pulse px-1.5 py-0.5 text-[9px] font-normal">
                    <Loader2 className="h-2 w-2 mr-1 animate-spin" />
                    Atribuindo...
                  </Badge>
                ) : <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      data-lead-card-part="assignment"
                      type="button"
                      aria-label={`Atribuir ${leadName} via round-robin`}
                      className="pointer-events-auto inline-flex h-10 cursor-pointer items-center rounded-[6px] bg-destructive px-1.5 !text-[10px] !font-light !leading-none text-destructive-foreground outline-none transition-colors hover:bg-destructive/90 focus-visible:ring-1 focus-visible:ring-destructive/50 md:h-6"
                      onClick={(event) => {
                        event.stopPropagation();
                        onAssignNow(lead.id);
                      }}
                    >
                      Sem responsável
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="text-xs">
                    Clique para atribuir via round-robin
                  </TooltipContent>
                </Tooltip>}

              {/* Ícones de ação */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <button data-lead-card-part="quick-action" type="button" aria-label={!canRecordContact ? `Sem permissão para registrar atendimento: ${leadName}` : hasPhone ? `Ligar para ${leadName}` : `${leadName} está sem telefone`} onMouseDown={e => e.stopPropagation()} onClick={handlePhoneClick} disabled={!hasPhone || !canRecordContact} className={cn("pointer-events-auto flex h-10 w-10 items-center justify-center rounded-full outline-none transition-colors disabled:opacity-50 focus-visible:ring-1 focus-visible:ring-primary/50 md:h-6 md:w-6", hasPhone ? iconColors.phone : "cursor-not-allowed bg-[var(--app-surface-soft)] text-[var(--app-text-tertiary)] opacity-60")}>
                    <Phone aria-hidden="true" className="h-3 w-3" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="text-xs">
                  {!canRecordContact ? 'Sem permissão para realizar e registrar atendimento' : hasPhone ? `Ligar: ${formatPhoneForDisplay(lead.phone || '')}` : 'Sem telefone'}
                </TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <button data-lead-card-part="quick-action" type="button" aria-label={`${whatsappActionLabel}: ${leadName}`} onMouseDown={e => e.stopPropagation()} onClick={handleWhatsAppClick} disabled={!canUseWhatsApp} className={cn("pointer-events-auto flex h-10 w-10 items-center justify-center rounded-full outline-none transition-colors focus-visible:ring-1 focus-visible:ring-primary/50 md:h-6 md:w-6", canUseWhatsApp ? iconColors.whatsapp : "cursor-not-allowed bg-[var(--app-surface-soft)] text-[var(--app-text-tertiary)] opacity-60")}>
                    <MessageCircle aria-hidden="true" className="h-3 w-3" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="text-xs">
                  {whatsappActionLabel}
                </TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <button data-lead-card-part="quick-action" type="button" aria-label={!canRecordContact ? `Sem permissão para registrar e-mail: ${leadName}` : hasEmail ? `Enviar e-mail para ${leadName}` : `${leadName} está sem e-mail`} onMouseDown={e => e.stopPropagation()} onClick={handleEmailClick} disabled={!hasEmail || !canRecordContact} className={cn("pointer-events-auto flex h-10 w-10 items-center justify-center rounded-full outline-none transition-colors disabled:opacity-50 focus-visible:ring-1 focus-visible:ring-primary/50 md:h-6 md:w-6", hasEmail ? iconColors.email : "cursor-not-allowed bg-[var(--app-surface-soft)] text-[var(--app-text-tertiary)] opacity-60")}>
                    <Mail aria-hidden="true" className="h-3 w-3" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="text-xs">
                  {!canRecordContact ? 'Sem permissão para realizar e registrar atendimento' : hasEmail ? `Email: ${lead.email}` : 'Sem email'}
                </TooltipContent>
              </Tooltip>

              {/* Valor do imóvel/interesse */}
              {valorInteresse > 0 && <Tooltip>
                  <TooltipTrigger asChild>
                    <div className={cn(
                      "pointer-events-auto rounded-[6px] px-1.5 py-0.5 text-[10px] font-normal",
                      "bg-[var(--lead-value-bg)] text-[var(--lead-value-fg)]"
                    )} data-lead-card-part="caption value">
                      {formatCurrency(valorInteresse)}
                    </div>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="text-xs">
                    {interestLabel ? (
                      <div className="space-y-0.5">
                        <div className="font-medium">{interestLabel}</div>
                        <div>{formatUnspacedBRLCurrency(valorInteresse)}</div>
                      </div>
                    ) : (
                      <>Valor: {formatUnspacedBRLCurrency(valorInteresse)}</>
                    )}
                  </TooltipContent>
                </Tooltip>}

              {/* SLA Badge - shows warning/overdue status */}
              {lead.assigned_user_id && !lead.first_response_at && (
                <SlaBadge className="pointer-events-auto" slaStatus={lead.sla_status ?? null} slaSecondsElapsed={lead.sla_seconds_elapsed ?? null} firstResponseAt={lead.first_response_at ?? null} />
              )}


              {/* Tempo no estágio */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <div data-lead-card-part="caption elapsed" tabIndex={0} aria-label={`${isMovePending ? 'Salvando movimentação. ' : ''}Tempo neste estágio: ${stageTime}`} className="pointer-events-auto ml-auto flex items-center gap-1 text-[10px] font-light text-muted-foreground">
                    {isMovePending
                      ? <Loader2 data-lead-move-pending role="status" aria-label="Salvando movimentação" className="h-3 w-3 animate-spin motion-reduce:animate-none" />
                      : <Clock className="h-3 w-3" />}
                    {stageTime}
                  </div>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="text-xs">
                  {isMovePending ? 'Salvando movimentação. Tempo neste estágio' : 'Tempo neste estágio'}
                </TooltipContent>
              </Tooltip>
            </div>
          </TooltipProvider>
    </article>
        );
  };

  return <>
    {dragPresentation ? renderCard(dragPresentation) : (
      <Draggable draggableId={lead.id} index={index} isDragDisabled={isDragDisabled || poolReadOnly}>
        {(provided, snapshot) => {
          const { style, ...cardProps } = provided.draggableProps;
          return renderCard({ innerRef: provided.innerRef, cardProps, handleProps: provided.dragHandleProps ?? undefined,
            style: style ? { ...style } : undefined, isDragging: snapshot.isDragging, isDropAnimating: snapshot.isDropAnimating });
        }}
      </Draggable>
    )}

    {/* Outcome Dialog for Phone/Email */}
    {outcomeDialogOpen && (
      <TaskOutcomeDialog
        open={outcomeDialogOpen}
        onOpenChange={setOutcomeDialogOpen}
        taskType={outcomeType}
        taskTitle={outcomeType === 'call' ? 'Tentativa de ligação' : 'Email enviado'}
        onConfirm={handleOutcomeConfirm}
        draft={cardOutcomeDraft.draft}
        onDraftChange={cardOutcomeDraft.updateDraft}
        confirmationBlockedReason={!canRecordContact ? 'Não é possível registrar o resultado com o acesso atual a este lead.' : undefined}
        isLoading={recordContactOutcome.isPending || cardOutcomeDraft.isSubmitting}
        notesLimit={2000}
      />
    )}
  </>;
});
