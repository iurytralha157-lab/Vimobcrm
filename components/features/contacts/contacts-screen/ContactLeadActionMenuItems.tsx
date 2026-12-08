import { ArrowRightLeft, CircleDot, ListOrdered, Pencil, UserRound } from 'lucide-react';

import { DropdownMenuItem } from '@/components/ui/dropdown-menu';

const actionClassName = 'h-8 cursor-pointer gap-2 rounded-[6px] px-2 py-0 text-[12px] font-light text-[var(--app-text-primary)] transition-colors focus:bg-[var(--app-surface-hover)] focus:text-[var(--app-text-primary)]';

const leadActionMenuItems = {
  'move-stage': { label: 'Mover para funil/etapa', icon: ArrowRightLeft },
  assign: { label: 'Alterar responsável', icon: UserRound },
  'deal-status': { label: 'Alterar status', icon: CircleDot },
  redistribute: { label: 'Enviar para fila de distribuição', icon: ListOrdered },
};

export type ContactLeadActionKind = keyof typeof leadActionMenuItems;

export function ContactEditLeadMenuItem({ onSelect, disabled }: { onSelect: () => void; disabled?: boolean }) {
  return (
    <DropdownMenuItem
      disabled={disabled}
      onClick={(event) => {
        event.stopPropagation();
        onSelect();
      }}
      className={actionClassName}
    >
      <Pencil strokeWidth={1.5} className="size-3.5 shrink-0 text-[var(--app-text-tertiary)]" />
      Editar lead
    </DropdownMenuItem>
  );
}

export function ContactLeadActionMenuItems({
  onSelect,
  canRedistribute = false,
}: {
  onSelect: (kind: ContactLeadActionKind) => void;
  canRedistribute?: boolean;
}) {
  const kinds = Object.keys(leadActionMenuItems) as ContactLeadActionKind[];
  return kinds.map((kind) => {
    if (kind === 'redistribute' && !canRedistribute) return null;
    const { label, icon: Icon } = leadActionMenuItems[kind];
    return (
      <DropdownMenuItem
        key={kind}
        onClick={(event) => {
          event.stopPropagation();
          onSelect(kind);
        }}
        className={actionClassName}
      >
        <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--app-text-tertiary)]" />
        {label}
      </DropdownMenuItem>
    );
  });
}
