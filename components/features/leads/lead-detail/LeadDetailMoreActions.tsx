import { ArrowLeftRight, CircleCheck, CircleX, Ellipsis, Link2, Pencil, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';

type LeadDetailMoreActionsProps = {
  mobile?: boolean;
  onEdit?: () => void;
  onTransfer?: () => void;
  onCopyLink: () => void;
  onWin?: () => void;
  onLose?: () => void;
  onDelete?: () => void;
};

export function LeadDetailMoreActions({ mobile = false, onEdit, onTransfer, onCopyLink, onWin, onLose, onDelete }: LeadDetailMoreActionsProps) {
  const menuItemClassName = cn('gap-1 text-xs font-extralight! [&_svg]:size-3.5 [&_svg]:shrink-0', mobile ? 'min-h-10' : 'min-h-8');
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label="Mais ações do lead"
          title="Mais ações do lead"
          className={cn('shrink-0 rounded-[6px] border-0 bg-[var(--app-surface-soft)] p-0 shadow-none [&_svg]:size-3.5', mobile ? 'size-10' : 'size-8')}
        >
          <Ellipsis strokeWidth={1.5} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="z-[160] min-w-56">
        {onEdit && (
          <DropdownMenuItem onSelect={onEdit} className={menuItemClassName}>
            <Pencil strokeWidth={1.5} />
            Editar lead
          </DropdownMenuItem>
        )}
        {onTransfer && (
          <DropdownMenuItem onSelect={onTransfer} className={menuItemClassName}>
            <ArrowLeftRight strokeWidth={1.5} />
            Mudar de funil ou responsável
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={onCopyLink} className={menuItemClassName}>
          <Link2 strokeWidth={1.5} />
          Copiar link do lead
        </DropdownMenuItem>
        {onWin && (
          <DropdownMenuItem onSelect={onWin} className={menuItemClassName}>
            <CircleCheck strokeWidth={1.5} />
            Marcar como ganho
          </DropdownMenuItem>
        )}
        {onLose && (
          <DropdownMenuItem onSelect={onLose} className={menuItemClassName}>
            <CircleX strokeWidth={1.5} />
            Marcar como perdido
          </DropdownMenuItem>
        )}
        {onDelete && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onDelete} className={`${menuItemClassName} text-destructive focus:text-destructive`}>
              <Trash2 strokeWidth={1.5} />
              Excluir lead
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
