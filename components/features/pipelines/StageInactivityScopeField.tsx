import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import type { StageInactivityStartMode } from '@/lib/validation/stage-inactivity';

/** `onCard`: the field sits on a white card, so it takes the gray of the card's other fields. */
export function StageInactivityScopeField({ id, value, onChange, disabled, onCard = false }: {
  id: string;
  value: StageInactivityStartMode;
  onChange: (value: StageInactivityStartMode) => void;
  disabled?: boolean;
  onCard?: boolean;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id} className="!text-[11px] font-light text-[#5c5c5c] dark:text-[var(--app-text-secondary)]">Aplicar a quais leads?</Label>
      <Select value={value} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger id={id} aria-describedby={`${id}-hint`} className={cn('w-full !h-[34px] rounded-[6px] border-0 !py-0 !text-[12px] font-light shadow-none max-md:!h-11 max-md:!text-[14px]', onCard ? 'bg-[var(--app-surface-soft)]' : '!bg-white dark:!bg-white/[.06]')}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="new_stage_entries">Só quem entrar após a ativação</SelectItem>
          <SelectItem value="activation">Incluir quem já está na coluna</SelectItem>
        </SelectContent>
      </Select>
      <p id={`${id}-hint`} className="text-[10px] font-light leading-[14px] text-[var(--app-text-tertiary)]">
        {value === 'activation' ? 'Para quem já está aqui, o prazo começa na ativação.' : 'O prazo começa quando o lead entrar na coluna.'}
      </p>
    </div>
  );
}
