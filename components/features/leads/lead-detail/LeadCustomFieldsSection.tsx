import { useId, useState } from 'react';
import { ClipboardList } from 'lucide-react';
import { toast } from 'sonner';
import { useLeadCustomFieldDefinitions, useLeadCustomFieldValues, useSaveLeadCustomFieldValues } from '@/hooks/leads/use-lead-custom-fields';
import { formatLeadCustomFieldValue, leadCustomFieldInputMode } from '@/components/features/leads/lead-form/lead-custom-field-format';
import { getFriendlyErrorMessage } from '@/lib/error-handler';
import { cn } from '@/lib/utils';

/**
 * The organization's own lead fields in the Dados do lead tab. Renders nothing
 * for accounts without custom fields, so real estate cards stay as they are.
 */
export function LeadCustomFieldsSection({ leadId, canEdit }: { leadId: string; canEdit: boolean }) {
  const headingId = useId();
  const definitions = useLeadCustomFieldDefinitions();
  const fields = definitions.data ?? [];
  const values = useLeadCustomFieldValues(leadId, { enabled: fields.length > 0 });
  const save = useSaveLeadCustomFieldValues(leadId);
  const [editing, setEditing] = useState<{ key: string; text: string } | null>(null);

  if (fields.length === 0) return null;

  const stored = values.data ?? {};
  const filled = fields.filter(({ key }) => Boolean(stored[key]?.trim())).length;
  const commit = async () => {
    if (!editing || save.isPending) return;
    const next = editing.text.trim();
    if (next === (stored[editing.key] ?? '').trim()) { setEditing(null); return; }
    try {
      await save.mutateAsync({ [editing.key]: next });
      setEditing(null);
    } catch (error) {
      toast.error(getFriendlyErrorMessage(error));
    }
  };

  return (
    <section aria-labelledby={headingId} className="mb-2 min-w-0 rounded-[8px] bg-[var(--app-surface-soft)] p-3">
      <div className="mb-1 flex min-w-0 items-start gap-2">
        <span className="grid size-6 shrink-0 place-items-center rounded-[6px] bg-primary/50 text-primary-foreground">
          <ClipboardList aria-hidden="true" strokeWidth={1.5} className="size-3.5" />
        </span>
        <h3 id={headingId} className="flex min-h-6 min-w-0 flex-1 items-center text-[11px] font-[300]! text-[var(--app-text-primary)]">Dados do cadastro</h3>
        <div className="shrink-0 self-start pt-1 text-right text-[10px] font-light text-[var(--app-text-secondary)]">
          {values.isError ? 'Não foi possível carregar' : values.isLoading ? 'Carregando…' : `${filled} de ${fields.length} preenchidos`}
        </div>
      </div>
      <dl className="grid min-w-0 grid-cols-1 gap-x-6 text-[11px] leading-4 @min-[600px]:grid-cols-2">
        {fields.map((definition) => {
          const shown = formatLeadCustomFieldValue(definition, stored[definition.key]);
          const isEditing = editing?.key === definition.key;
          return (
            <div key={definition.key} className="grid min-w-0 grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-center gap-x-2">
              <dt className="flex min-h-8 min-w-0 items-center py-0.5 font-light text-[var(--app-text-secondary)] @min-[600px]:min-h-6">{definition.label}</dt>
              <dd className="min-w-0 text-right font-light text-[var(--app-text-primary)] [overflow-wrap:anywhere]">
                {isEditing ? (
                  <input autoFocus aria-label={definition.label} value={editing.text} maxLength={500} disabled={save.isPending}
                    type={definition.type === 'date' ? 'date' : 'text'} inputMode={leadCustomFieldInputMode(definition.type)}
                    onChange={(event) => setEditing({ key: definition.key, text: event.target.value })}
                    onBlur={() => { void commit(); }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') { event.preventDefault(); void commit(); }
                      if (event.key === 'Escape') { event.stopPropagation(); setEditing(null); }
                    }}
                    className="h-8 w-full rounded-[6px] bg-[var(--app-surface-solid)] px-2 text-right text-[11px] font-light outline-none focus-visible:ring-1 focus-visible:ring-primary/50 @min-[600px]:h-6" />
                ) : canEdit && !values.isLoading && !values.isError ? (
                  <button type="button" disabled={save.isPending} aria-label={`${shown ? 'Editar' : 'Adicionar'} ${definition.label}`}
                    onClick={() => setEditing({ key: definition.key, text: stored[definition.key] ?? '' })}
                    className={cn('min-h-8 max-w-full rounded-[6px] text-right hover:underline @min-[600px]:min-h-6', !shown && 'text-primary')}>
                    {shown || 'Adicionar'}
                  </button>
                ) : shown ?? '—'}
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
