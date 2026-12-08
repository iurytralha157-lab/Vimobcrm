import Link from 'next/link';
import { AlertCircle, ExternalLink } from 'lucide-react';
import { useContactsList } from '@/hooks/use-contacts-list';
import { phoneSearchDigits, samePhoneNumber } from '@/components/features/leads/lead-form/phone-match';

/**
 * Warns while a new lead is being typed when its phone already has a card the user can see.
 * Cards the user cannot see are never revealed: the search runs with the user's own access.
 */
export function LeadPhoneMatchNotice({ phone, enabled }: { phone: string; enabled: boolean }) {
  const search = phoneSearchDigits(phone);
  const query = useContactsList({ search, page: 1, limit: 5, mode: 'compact' }, { enabled: enabled && Boolean(search) });
  const matches = (query.data ?? []).filter((contact) => samePhoneNumber(contact.phone, phone)).slice(0, 2);
  if (!enabled || matches.length === 0) return null;
  return (
    <div role="status" className="flex gap-2.5 rounded-[8px] bg-amber-500/10 p-3">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] bg-amber-500 text-white"><AlertCircle strokeWidth={2} className="h-4 w-4" /></span>
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-[13px] font-normal text-amber-900 dark:text-amber-200">
          {matches.length === 1 ? 'Esse telefone já tem um card' : 'Esse telefone já tem cards'}
        </p>
        {matches.map((contact) => (
          <div key={contact.id} className="flex flex-wrap items-center gap-2">
            <p className="min-w-0 flex-1 truncate text-xs font-light text-amber-800 dark:text-amber-300">
              {[contact.name, [contact.pipeline_name, contact.stage_name].filter(Boolean).join(' › '), contact.assignee_name ? `com ${contact.assignee_name}` : 'sem responsável'].filter(Boolean).join(' · ')}
            </p>
            <Link href={`/crm/pipelines?lead=${encodeURIComponent(contact.id)}`}
              className="flex h-7 shrink-0 items-center gap-1.5 rounded-[6px] bg-[var(--app-surface-solid)] px-2.5 text-xs font-light text-[var(--app-text-primary)] hover:bg-[var(--app-surface-hover)]">
              <ExternalLink strokeWidth={1.5} className="h-3.5 w-3.5" />Abrir o card
            </Link>
          </div>
        ))}
        <p className="text-[11px] font-light text-amber-800/80 dark:text-amber-300/80">Se for outra negociação, pode criar mesmo assim.</p>
      </div>
    </div>
  );
}
