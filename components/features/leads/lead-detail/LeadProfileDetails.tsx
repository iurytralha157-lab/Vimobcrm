import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ptBR } from 'date-fns/locale';
import { BriefcaseBusiness, Building2, CreditCard, Eye, EyeOff, Megaphone, Pencil, Plus, UserRound, type LucideIcon } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useLeadSensitiveProfile } from '@/hooks/use-leads';
import { maskCPF, maskRG } from '@/lib/masks';
import { formatPhoneForDisplay } from '@/lib/phone-utils';
import { formatPropertyCurrency } from '@/lib/property-display-utils';
import type { LeadDetailLead } from './types';
import { metaText, trackingRecord } from './tracking';
import { formatDateSafely } from './utils';
import { InfoLine } from './InfoLine';
import { cn } from '@/lib/utils';
import { normalizeDisplayName } from '@/lib/display-name';
import { LeadCustomFieldsSection } from '@/components/features/leads/lead-detail/LeadCustomFieldsSection';
import { LeadProfileFieldEditor, type LeadProfileField, type LeadProfileFieldDraft, type LeadProfileFieldUpdate } from '@/components/features/leads/lead-detail/LeadProfileFieldEditor';

type SensitiveDocument = 'cpf' | 'rg';
type FieldSwitch = {
  from: LeadProfileField;
  to: LeadProfileField;
  leadId: string;
  revision: LeadDetailLead['updated_at'];
  awaitingRevision: boolean;
};

function yesNo(value?: boolean | null) {
  return typeof value === 'boolean' ? value ? 'Sim' : 'Não' : null;
}

/** Profile rows plus protected documents. Owns its reveal state, so unmounting hides CPF/RG again. */
export function LeadProfileDetails({
  lead,
  canRevealSensitive,
  scrollClassName,
  layout = 'list',
  extra,
  onSave,
  fieldDraft,
  onFieldDraftChange,
  editDisabled = false,
  onEditInterestProperty,
}: {
  lead: LeadDetailLead;
  canRevealSensitive: boolean;
  /** Extra classes for the scroll container (the hover limits its height; the tab does not). */
  scrollClassName?: string;
  /** "sections": the Dados do lead tab (grouped, with empty fields and edit shortcuts). */
  layout?: 'list' | 'sections';
  /** Funnel, stage, status and qualification rows only the card knows. */
  extra?: { negocio?: Array<[string, string | null]>; qualificacao?: Array<[string, string | null]> };
  onSave?: (changes: LeadProfileFieldUpdate, expectedUpdatedAt: string) => Promise<boolean>;
  fieldDraft?: LeadProfileFieldDraft | null;
  onFieldDraftChange?: (draft: LeadProfileFieldDraft | null) => void;
  editDisabled?: boolean;
  onEditInterestProperty?: () => void;
}) {
  const [revealState, setRevealState] = useState<{ scope: string; value: SensitiveDocument | 'all' | null }>({ scope: '', value: null });
  const sectionId = useId();
  const [showCompanyFields, setShowCompanyFields] = useState(false);
  const [requestedSwitch, setRequestedSwitch] = useState<FieldSwitch | null>(null);
  const savingField = useRef(false);
  const queryClient = useQueryClient();
  const { activeOrganization } = useAuth();
  const organizationId = activeOrganization.organizationId || undefined;
  const sensitiveScope = JSON.stringify([organizationId, lead.id, canRevealSensitive]);
  if (revealState.scope !== sensitiveScope) setRevealState({ scope: sensitiveScope, value: null });
  const revealedDocument = canRevealSensitive && revealState.scope === sensitiveScope ? revealState.value : null;
  const revealSensitive = revealedDocument !== null;
  const isDocumentRevealed = (kind: SensitiveDocument) => revealedDocument === kind || revealedDocument === 'all';
  useEffect(() => {
    if (canRevealSensitive || !organizationId) return;
    const queryKey = ['lead-sensitive-profile', organizationId, lead.id];
    void queryClient.cancelQueries({ queryKey, exact: true });
    queryClient.setQueryData(queryKey, {});
  }, [canRevealSensitive, lead.id, organizationId, queryClient]);
  const sensitiveProfile = useLeadSensitiveProfile(lead.id, {
    enabled: canRevealSensitive && revealSensitive,
  });
  const fieldSwitch = requestedSwitch && fieldDraft && requestedSwitch.from === fieldDraft.field &&
    requestedSwitch.leadId === lead.id && requestedSwitch.revision === fieldDraft.snapshot.updated_at
    ? requestedSwitch : null;
  if (requestedSwitch && !fieldSwitch) setRequestedSwitch(null);

  const openField = useCallback((field: LeadProfileField) => {
    setRevealState({ scope: sensitiveScope, value: null });
    setRequestedSwitch(null);
    if (field === 'empresa') setShowCompanyFields(true);
    onFieldDraftChange?.({ field, snapshot: lead });
  }, [lead, onFieldDraftChange, sensitiveScope]);

  useEffect(() => {
    if (!fieldSwitch?.awaitingRevision || editDisabled || !lead.updated_at || lead.updated_at === fieldSwitch.revision) return;
    openField(fieldSwitch.to);
  }, [editDisabled, fieldSwitch, lead.updated_at, openField]);
  const metadata = trackingRecord(lead.metadata) || {};
  const nestedProfile = trackingRecord(metadata.profile);
  const profileData = nestedProfile && Object.keys(nestedProfile).length > 0 ? nestedProfile : metadata;
  const text = (key: string) => metaText(profileData[key]);
  const personType = text('personType');
  const gender = text('gender');
  const hasCPF = metadata.hasCPF === true || profileData.hasCPF === true;
  const hasRG = metadata.hasRG === true || profileData.hasRG === true;
  const birthDate = text('birthDate');
  const birthDateLabel = birthDate
    ? formatDateSafely(`${birthDate}T00:00:00`, 'dd/MM/yyyy', ptBR, birthDate)
    : null;
  const interestValue =
    typeof lead.valor_interesse === 'number'
      ? formatPropertyCurrency(lead.valor_interesse)
      : null;
  const interestProperty = lead.interest_property || lead.property;
  const propertyLabel =
    [interestProperty?.code, interestProperty?.title].filter(Boolean).join(' - ') || null;
  const rows = [
    ['Nome', normalizeDisplayName(lead.name)],
    ['Nome social', text('socialName')],
    ['Telefone', formatPhoneForDisplay(lead.phone || '')],
    ['E-mail', lead.email],
    [
      'Tipo',
      personType === 'company'
        ? 'Pessoa jurídica'
        : personType === 'individual'
          ? 'Pessoa física'
          : null,
    ],
    [
      'Gênero',
      gender === 'male'
        ? 'Masculino'
        : gender === 'female'
          ? 'Feminino'
          : gender === 'other'
            ? 'Outro'
            : null,
    ],
    ['Nascimento', birthDateLabel],
    ['Profissão', lead.profissao],
    ['Cargo', lead.cargo],
    ['Empresa', lead.empresa],
    ['Renda', lead.renda_familiar],
    ['Razão social', text('corporateName')],
    ['Nome fantasia', text('tradeName')],
    ['CNPJ', text('cnpj')],
    ['Inscrição estadual', text('stateRegistration')],
    ['Valor de interesse', interestValue],
    ['Imóvel de interesse', propertyLabel],
  ].filter((row): row is [string, string] => Boolean(row[1]));

  const clearSensitiveData = () => {
    setRevealState({ scope: sensitiveScope, value: null });
    // Hiding this hover must not cancel or erase the editor's shared query.
  };

  const sensitiveValue = (kind: SensitiveDocument) => {
    if (!isDocumentRevealed(kind)) return '••••••••••••';
    if (sensitiveProfile.isError) return 'Indisponível';
    if (sensitiveProfile.isLoading || sensitiveProfile.isFetching) return 'Carregando...';
    const value = sensitiveProfile.data?.[kind];
    if (!value) return 'Não informado';
    return kind === 'cpf' ? maskCPF(value) : maskRG(value);
  };

  if (layout === 'sections') {
    const editingField = fieldDraft?.field;
    const requestField = (field: LeadProfileField) => {
      if (editDisabled || savingField.current || fieldSwitch?.awaitingRevision || editingField === field) return;
      if (fieldDraft?.value !== undefined) {
        setRequestedSwitch({ from: fieldDraft.field, to: field, leadId: lead.id, revision: fieldDraft.snapshot.updated_at, awaitingRevision: false });
        return;
      }
      openField(field);
    };
    const closeField = () => {
      setRequestedSwitch(null);
      onFieldDraftChange?.(null);
    };
    const finishField = (saved: boolean) => {
      if (!fieldSwitch) { closeField(); return; }
      if (saved) setRequestedSwitch({ ...fieldSwitch, awaitingRevision: true });
      else openField(fieldSwitch.to);
    };
    const saveField = async (changes: LeadProfileFieldUpdate, revision: string) => {
      if (!onSave) return false;
      savingField.current = true;
      try { return await onSave(changes, revision); }
      finally { savingField.current = false; }
    };
    type ProfileRow = { label: string; value: ReactNode; field?: LeadProfileField; action?: () => void; customValue?: boolean };
    const typeLabel = personType === 'company' ? 'Pessoa jurídica' : 'Pessoa física';
    const genderLabel = gender === 'male' ? 'Masculino' : gender === 'female' ? 'Feminino' : gender === 'other' ? 'Outro' : null;
    const editable = (label: string, value: ReactNode, field: LeadProfileField): ProfileRow => ({ label, value, field });
    const documentRow = (kind: SensitiveDocument, hasDocument: boolean): ProfileRow => {
      const label = kind.toUpperCase();
      if (!hasDocument) return personType === 'company' ? { label, value: null } : editable(label, null, kind);
      const revealed = isDocumentRevealed(kind);
      return {
        label,
        field: kind,
        customValue: true,
        value: (
          <span className="inline-flex min-w-0 flex-wrap items-center justify-end gap-x-1.5">
            <span>{sensitiveValue(kind)}</span>
            {canRevealSensitive && (
              <button type="button" aria-label={`${revealed ? 'Ocultar' : 'Revelar'} ${label}`}
                onClick={() => setRevealState({ scope: sensitiveScope, value: revealed ? null : kind })}
                className="inline-flex size-8 items-center justify-center rounded-[6px] text-primary hover:bg-[var(--app-surface-hover)] @min-[600px]:size-6">
                {revealed ? <EyeOff strokeWidth={1.5} className="size-3.5" /> : <Eye strokeWidth={1.5} className="size-3.5" />}
              </button>
            )}
            {onSave && (
              <button type="button" aria-label={`Editar ${label}`} disabled={editDisabled || fieldSwitch?.awaitingRevision}
                onClick={() => requestField(kind)}
                className="inline-flex size-7 items-center justify-center rounded-[6px] text-primary enabled:hover:bg-[var(--app-surface-hover)] @min-[600px]:size-6">
                <Pencil strokeWidth={1.5} className="size-3" />
              </button>
            )}
          </span>
        ),
      };
    };
    const contact = [
      editable('Tipo', typeLabel, 'person_type'),
      editable('Nome', normalizeDisplayName(lead.name), 'name'),
      editable('Nome social', text('socialName'), 'social_name'),
      editable('Telefone', lead.phone ? formatPhoneForDisplay(lead.phone) : null, 'phone'),
      editable('E-mail', lead.email, 'email'),
      documentRow('cpf', hasCPF),
      documentRow('rg', hasRG),
      ...(genderLabel ? [editable('Gênero', genderLabel, 'gender')] : []),
      ...(birthDateLabel ? [editable('Nascimento', birthDateLabel, 'birth_date')] : []),
    ];
    const filled = contact.filter(({ value }) => Boolean(value)).length - Number(!personType);
    const company = [
      editable('Empresa', lead.empresa, 'empresa'),
      editable('Razão social', text('corporateName'), 'corporate_name'),
      editable('Nome fantasia', text('tradeName'), 'trade_name'),
      editable('CNPJ', text('cnpj'), 'cnpj'),
      editable('Inscrição estadual', text('stateRegistration'), 'state_registration'),
    ];
    const companyHasData = company.some(({ value }) => Boolean(value));
    const statusTone = lead.deal_status === 'won' ? 'bg-emerald-500' : lead.deal_status === 'lost' ? 'bg-destructive' : 'bg-primary';
    const business: ProfileRow[] = [
      editable('Valor de interesse', interestValue, 'valor_interesse'),
      editable('Interesse', lead.finalidade_compra, 'finalidade_compra'),
      ...(propertyLabel ? [{ label: 'Imóvel de interesse', value: propertyLabel, action: onEditInterestProperty }] : []),
      ...(extra?.negocio ?? []).map(([label, value]) => ({
        label,
        value: label === 'Status' && value ? (
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className={cn('size-1.5 rounded-full', statusTone)} />
            {value}
          </span>
        ) : value,
      })),
    ];
    const qualification = [
      ...(extra?.qualificacao ?? []).map(([label, value]) =>
        label === 'Origem' ? editable(label, value, 'source') : { label, value }),
      editable('Procura financiamento', yesNo(lead.procura_financiamento), 'procura_financiamento'),
      editable('Recursos próprios', yesNo(lead.is_own_resource), 'is_own_resource'),
    ];
    const renderSection = ({ id, title, Icon, fields, summary, caption, grow }: {
      id: string; title: string; Icon: LucideIcon; fields: ProfileRow[];
      summary?: ReactNode; caption?: string; grow?: boolean;
    }) => (
      <section aria-labelledby={`${sectionId}-${id}`}
        className={cn('min-w-0 rounded-[8px] bg-[var(--app-surface-soft)] p-3', grow && '@min-[600px]:flex-1')}>
        <div className="mb-1 flex min-w-0 items-start gap-2">
          <span className="grid size-6 shrink-0 place-items-center rounded-[6px] bg-primary/50 text-primary-foreground">
            <Icon aria-hidden="true" strokeWidth={1.5} className="size-3.5" />
          </span>
          <div className="min-w-0 flex-1">
            <h3 id={`${sectionId}-${id}`} className="flex min-h-6 items-center text-[11px] font-[300]! text-[var(--app-text-primary)]">{title}</h3>
            {caption && <p className="text-[10px] font-light leading-tight text-[var(--app-text-secondary)]">{caption}</p>}
          </div>
          {summary && <div className="shrink-0 self-start pt-1 text-right text-[10px] font-light text-[var(--app-text-secondary)]">{summary}</div>}
        </div>
        {fields.length > 0 && (
          <dl className="grid min-w-0 grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-center gap-x-2 text-[11px] leading-4">
            {fields.map(({ label, value, field, action, customValue }) => (
              <div key={label} className="contents">
                <dt className="flex min-h-8 min-w-0 items-center py-0.5 font-light text-[var(--app-text-secondary)] @min-[600px]:min-h-6">{label}</dt>
                <dd className="min-w-0 text-right font-light text-[var(--app-text-primary)] [overflow-wrap:anywhere]">
                  {onSave && field && fieldDraft?.field === field && onFieldDraftChange ? (
                    <LeadProfileFieldEditor key={field} lead={lead} draft={fieldDraft} label={label} disabled={editDisabled}
                      awaitingRevision={fieldSwitch?.awaitingRevision}
                      switchConfirmation={fieldSwitch && !fieldSwitch.awaitingRevision ? {
                        onDiscard: () => { if (editDisabled) closeField(); else openField(fieldSwitch.to); },
                        onContinue: () => setRequestedSwitch(null),
                      } : undefined}
                      onChange={onFieldDraftChange} onSave={saveField} onFinish={finishField} onClose={closeField} />
                  ) : customValue ? value : action || (onSave && field) ? (
                    <button type="button" onClick={action ?? (() => { if (field) requestField(field); })}
                      disabled={action ? Boolean(editingField) : editDisabled || fieldSwitch?.awaitingRevision} aria-label={`${value ? 'Editar' : 'Adicionar'} ${label}`}
                      className={cn('min-h-8 max-w-full rounded-[6px] text-right hover:underline @min-[600px]:min-h-6', !value && 'text-primary')}>
                      {value || 'Adicionar'}
                    </button>
                  ) : value ?? '—'}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </section>
    );

    return (
      <div className="@container flex min-h-full flex-col">
        <LeadCustomFieldsSection leadId={lead.id} canEdit={Boolean(onSave) && !editDisabled} />
        <div className="grid flex-1 grid-cols-1 gap-2 @min-[600px]:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-2">
            {renderSection({ id: 'contato', title: 'Contato', Icon: UserRound, fields: contact, summary: `${filled} de ${contact.length} preenchidos` })}
            {renderSection({ id: 'financeiro', title: 'Financeiro', Icon: CreditCard, grow: true, summary: 'Perfil financeiro', fields: [
              editable('Profissão', lead.profissao, 'profissao'), editable('Cargo', lead.cargo, 'cargo'), editable('Renda familiar', lead.renda_familiar, 'renda_familiar'),
              editable('Trabalha', yesNo(lead.trabalha), 'trabalha'),
            ] })}
          </div>
          <div className="flex min-w-0 flex-col gap-2">
            {renderSection({ id: 'negocio', title: 'Negócio', Icon: BriefcaseBusiness, fields: business, summary: interestValue || 'Sem valor' })}
            {renderSection({ id: 'qualificacao', title: 'Qualificação', Icon: Megaphone, fields: qualification,
              summary: qualification.find(({ label }) => label === 'Origem')?.value })}
            {renderSection({ id: 'empresa', title: 'Empresa', Icon: Building2, fields: onSave && (showCompanyFields || company.some(({ field }) => field === editingField)) ? company : company.filter(({ value }) => Boolean(value)), grow: true,
              caption: 'Quando quem compra é uma empresa',
              summary: onSave && !showCompanyFields && (
                <button type="button" disabled={editDisabled || fieldSwitch?.awaitingRevision} onClick={() => requestField('empresa')}
                  className="inline-flex min-h-8 items-center gap-1 rounded-[6px] bg-[var(--app-surface-solid)] px-2 text-[11px] font-[200]! text-[var(--app-text-primary)] hover:bg-[var(--app-surface-hover)] @min-[600px]:min-h-6">
                  {!companyHasData && <Plus aria-hidden="true" strokeWidth={1.5} className="size-3" />}
                  {companyHasData ? 'Editar empresa' : 'Adicionar empresa'}
                </button>
              ),
            })}
          </div>
        </div>
      </div>
    );
  }

  return (
        <div className={cn('space-y-3 overflow-y-auto p-3', scrollClassName)}>
          <div className="space-y-1.5">
            {rows.map(([label, value]) => (
              <div
                key={label}
                className="grid grid-cols-[118px_minmax(0,1fr)] gap-2 text-[11px] leading-snug"
              >
                <span className="text-[var(--app-text-tertiary)]">{label}</span>
                <span className="break-words font-normal text-[var(--app-text-primary)]">
                  {value}
                </span>
              </div>
            ))}
          </div>

          {(hasCPF || hasRG) && (
            <div className="space-y-1.5 border-t border-[var(--app-border)] pt-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-normal text-[var(--app-text-tertiary)]">
                  Documentos protegidos
                </p>
                {canRevealSensitive && (
                  <button
                    type="button"
                    onClick={() =>
                      revealSensitive ? clearSensitiveData() : setRevealState({ scope: sensitiveScope, value: 'all' })
                    }
                    className="inline-flex items-center gap-1 rounded-[5px] bg-[var(--app-surface-soft)] px-2 py-1 text-[10px] font-light text-primary transition-colors hover:bg-[var(--app-surface-hover)]"
                  >
                    {revealSensitive ? (
                      <EyeOff className="h-3 w-3" />
                    ) : (
                      <Eye className="h-3 w-3" />
                    )}
                    {revealSensitive ? 'Ocultar' : 'Revelar'}
                  </button>
                )}
              </div>
              {hasCPF && <InfoLine label="CPF" value={sensitiveValue('cpf')} />}
              {hasRG && <InfoLine label="RG" value={sensitiveValue('rg')} />}
              {sensitiveProfile.isError && (
                <p className="text-[10px] text-destructive">
                  Não foi possível liberar os documentos.
                </p>
              )}
            </div>
          )}
        </div>
  );
}
