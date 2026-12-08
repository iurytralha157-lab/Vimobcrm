import { useRef, useState, type FormEvent } from 'react';
import { Check, Loader2, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { LeadSourceSelect } from '@/components/features/leads/LeadSourceSelect';
import { buildLeadFormData, formatCurrencyInput, parseCurrencyInput } from '@/components/features/leads/lead-form/lead-form-data';
import { useLeadSensitiveProfile, type UpdateLeadInput } from '@/hooks/use-leads';
import { buildLeadEditFields, changedLeadFields } from '@/lib/lead-edit-session';
import { maskCNPJ, maskCPF, maskRG } from '@/lib/masks';
import { normalizePhoneToE164 } from '@/lib/phone-utils';
import { isValidBrazilianTaxId, normalizeBrazilianTaxId } from '@/lib/validation/brazilian-tax-id';
import { trackingRecord } from '@/components/features/leads/lead-detail/tracking';
import type { LeadDetailLead } from '@/components/features/leads/lead-detail/types';

const profileFields = ['person_type', 'social_name', 'gender', 'birth_date', 'cpf', 'rg', 'cnpj', 'corporate_name', 'trade_name', 'state_registration'] as const;
type ProfileField = typeof profileFields[number];
type LeadFlagField = 'trabalha' | 'procura_financiamento' | 'is_own_resource';
export type LeadProfileField = ProfileField | LeadFlagField | 'name' | 'email' | 'phone' | 'profissao' | 'cargo' | 'renda_familiar' | 'valor_interesse' | 'finalidade_compra' | 'source' | 'empresa';
export type LeadProfileFieldUpdate = Omit<UpdateLeadInput, 'id' | 'expectedUpdatedAt'>;
export type LeadProfileFieldDraft = { field: LeadProfileField; snapshot: LeadDetailLead; value?: string };

const choices = {
  person_type: [['individual', 'Pessoa física'], ['company', 'Pessoa jurídica']],
  gender: [['', 'Não informado'], ['male', 'Masculino'], ['female', 'Feminino'], ['other', 'Outro']],
} as const;
const flagChoices = [['', 'Não informado'], ['true', 'Sim'], ['false', 'Não']] as const;
const controlClassName = 'h-7 w-full min-w-0 rounded-[6px] border-0 bg-[var(--app-surface-solid)] px-1.5 py-0 text-base font-light md:text-[11px]';
const actionClassName = 'grid size-7 shrink-0 place-items-center rounded-[6px] enabled:hover:bg-[var(--app-surface-hover)] disabled:opacity-50';

export function LeadProfileFieldEditor({ lead, draft, label, disabled, awaitingRevision, switchConfirmation, onChange, onSave, onFinish, onClose }: {
  lead: LeadDetailLead;
  draft: LeadProfileFieldDraft;
  label: string;
  disabled: boolean;
  awaitingRevision?: boolean;
  switchConfirmation?: { onDiscard: () => void; onContinue: () => void };
  onChange: (draft: LeadProfileFieldDraft) => void;
  onSave: (changes: LeadProfileFieldUpdate, expectedUpdatedAt: string) => Promise<boolean>;
  onFinish: (saved: boolean) => void;
  onClose: () => void;
}) {
  const { field, snapshot } = draft;
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const fieldControl = useRef<HTMLDivElement>(null);
  const needsProfile = profileFields.some((key) => key === field);
  const isFlag = field === 'trabalha' || field === 'procura_financiamento' || field === 'is_own_resource';
  const sameLead = lead.id === snapshot.id && lead.organization_id === snapshot.organization_id;
  // Profile updates replace the aggregate, so preserve both protected documents.
  const canReadProfile = needsProfile && sameLead && !disabled && !awaitingRevision;
  const sensitive = useLeadSensitiveProfile(canReadProfile ? snapshot.id : null, { enabled: canReadProfile });
  const metadata = trackingRecord(snapshot.metadata);
  const profile = trackingRecord(metadata?.profile);
  const missingDocument = needsProfile && sensitive.isSuccess && (
    ((metadata?.hasCPF === true || profile?.hasCPF === true) && !sensitive.data?.cpf) ||
    ((metadata?.hasRG === true || profile?.hasRG === true) && !sensitive.data?.rg)
  );
  const base = buildLeadFormData({ editableLead: snapshot, cpf: sensitive.data?.cpf, rg: sensitive.data?.rg });
  const originalValue = field === 'finalidade_compra' ? snapshot.finalidade_compra ?? ''
    : isFlag ? String(snapshot[field] ?? '') : base[field];
  const profileUnavailable = needsProfile && (!sensitive.isSuccess || sensitive.isFetching || sensitive.isError || missingDocument);
  const protectedDocument = field === 'cpf' || field === 'rg' || field === 'cnpj';
  const value = protectedDocument && (disabled || profileUnavailable) ? '' : draft.value ?? originalValue;
  const revisionChanged = !sameLead || lead.updated_at !== snapshot.updated_at;
  const options = field === 'person_type' || field === 'gender' ? choices[field] : isFlag ? flagChoices : null;
  const format = field === 'cpf' ? maskCPF : field === 'rg' ? maskRG : field === 'cnpj' ? maskCNPJ
    : field === 'valor_interesse' || field === 'renda_familiar' ? formatCurrencyInput : undefined;
  const unavailable = disabled || saving || profileUnavailable || awaitingRevision;
  const cannotSave = unavailable || revisionChanged || !snapshot.updated_at;
  const change = (next: string) => {
    const formatted = format ? format(next) : next;
    onChange({ ...draft, value: formatted === originalValue ? undefined : formatted });
    setError('');
  };

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (cannotSave || savingRef.current || !snapshot.updated_at) return;
    const trimmed = value.trim();
    if (trimmed === originalValue.trim()) { onFinish(false); return; }
    const normalizedPhone = field === 'phone' && trimmed ? normalizePhoneToE164(trimmed) : null;
    if (field === 'phone' && trimmed && !normalizedPhone) {
      setError('Informe um telefone válido com DDI e DDD.');
      return;
    }
    if (normalizedPhone && normalizedPhone === normalizePhoneToE164(originalValue)) { onFinish(false); return; }
    const edited = { ...base, [field]: normalizedPhone ?? trimmed };
    if ((field === 'phone' || field === 'email') && !edited.phone && !edited.email) {
      setError('Mantenha um telefone ou e-mail no lead.');
      return;
    }
    if ((field === 'cpf' || field === 'cnpj') && trimmed && (
      normalizeBrazilianTaxId(trimmed).length !== (field === 'cpf' ? 11 : 14) || !isValidBrazilianTaxId(trimmed)
    )) {
      setError(`${label} inválido.`);
      return;
    }
    const changes: LeadProfileFieldUpdate = isFlag ? { [field]: trimmed ? trimmed === 'true' : null }
      : field === 'finalidade_compra' ? { finalidade_compra: trimmed || null }
      : changedLeadFields(buildLeadEditFields(base, parseCurrencyInput), buildLeadEditFields(edited, parseCurrencyInput));
    if (Object.keys(changes).length === 0) { onFinish(false); return; }
    savingRef.current = true;
    setSaving(true);
    try {
      if (await onSave(changes, snapshot.updated_at)) onFinish(true);
      else setError('Não foi possível salvar. Sua alteração foi mantida.');
    } catch {
      setError('Não foi possível salvar. Sua alteração foi mantida.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <form className="min-w-0" onSubmit={save} aria-busy={saving || awaitingRevision}>
      <div className="flex min-w-0 items-center gap-0.5">
        <div ref={fieldControl} className="min-w-0 flex-1">
          {options ? (
            <select autoFocus value={value} aria-label={label} onChange={(event) => change(event.target.value)} disabled={unavailable}
              className={controlClassName}>
              {options.map(([option, name]) => <option key={option} value={option}>{name}</option>)}
            </select>
          ) : field === 'source' ? (
            <div className="min-w-0 [&_button]:h-7 [&_button]:min-w-0 [&_button]:bg-[var(--app-surface-solid)] [&_button]:px-1.5 [&_button]:text-[11px] [&_svg]:ml-0 [&_svg]:size-3">
              <LeadSourceSelect value={value} onValueChange={change} disabled={unavailable} />
            </div>
          ) : (
            <Input autoFocus aria-label={label} value={value} onChange={(event) => change(event.target.value)} disabled={unavailable}
              type={field === 'email' ? 'email' : field === 'phone' ? 'tel' : field === 'birth_date' ? 'date' : 'text'}
              required={field === 'name'} minLength={field === 'name' ? 2 : undefined}
              inputMode={field === 'cpf' || field === 'cnpj' ? 'numeric' : field === 'valor_interesse' || field === 'renda_familiar' ? 'decimal' : undefined}
              placeholder={field === 'phone' ? '+55 DDD número' : undefined} autoComplete="off"
              className={controlClassName} />
          )}
        </div>
        <button type="submit" aria-label={`Salvar ${label}`} title={`Salvar ${label}`} disabled={cannotSave} className={`${actionClassName} text-primary`}>
          {saving || awaitingRevision ? <Loader2 aria-hidden="true" className="size-3.5 animate-spin" /> : <Check aria-hidden="true" className="size-3.5" />}
        </button>
        <button type="button" aria-label={`Cancelar edição de ${label}`} title="Cancelar edição" onClick={onClose} disabled={saving}
          className={`${actionClassName} text-[var(--app-text-secondary)]`}><X aria-hidden="true" className="size-3.5" /></button>
      </div>
      {error && <p role="alert" className="mt-1 text-destructive">{error}</p>}
      {awaitingRevision && <p role="status" className="mt-1">Aguardando a atualização do lead…</p>}
      {revisionChanged && !saving && !awaitingRevision && <p role="status" className="mt-1">O lead foi atualizado. Feche este campo e abra novamente.</p>}
      {profileUnavailable && canReadProfile && <p role="status" className="mt-1">{sensitive.isError || missingDocument ? 'Não foi possível carregar o perfil completo.' : 'Carregando perfil…'}</p>}
      {switchConfirmation && (
        <div role="group" aria-label="Alteração pendente" className="mt-1 rounded-[6px] bg-[var(--app-surface-solid)] p-1.5 text-left">
          <p>Salvar a alteração antes de trocar de campo?</p>
          <div className="mt-1 flex flex-wrap justify-end gap-0.5">
            <button type="button" disabled={saving} onClick={() => {
              switchConfirmation.onContinue();
              fieldControl.current?.querySelector<HTMLElement>('input, select, button')?.focus();
            }} className="min-h-7 rounded-[4px] px-1.5 hover:bg-[var(--app-surface-hover)]">Continuar</button>
            <button type="button" disabled={saving} onClick={switchConfirmation.onDiscard} className="min-h-7 rounded-[4px] px-1.5 hover:bg-[var(--app-surface-hover)]">Descartar</button>
            <button type="submit" disabled={cannotSave} className="min-h-7 rounded-[4px] bg-primary px-1.5 text-primary-foreground disabled:opacity-50">Salvar</button>
          </div>
        </div>
      )}
    </form>
  );
}
