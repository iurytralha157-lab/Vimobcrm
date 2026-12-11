import { useId, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

interface FeatureSelectorProps {
  title: string;
  options: string[];
  selected: string[];
  onChange: (selected: string[]) => void;
  allowAdd?: boolean;
  onAddNew?: (name: string) => Promise<void>;
  isLoading?: boolean;
}

export function FeatureSelector({
  title,
  options,
  selected,
  onChange,
  allowAdd = false,
  onAddNew,
  isLoading = false,
}: FeatureSelectorProps) {
  const [showInput, setShowInput] = useState(false);
  const [newItem, setNewItem] = useState('');
  const [adding, setAdding] = useState(false);
  const titleId = useId();
  const inputId = useId();

  const toggleItem = (item: string) => {
    if (selected.includes(item)) {
      onChange(selected.filter(s => s !== item));
    } else {
      onChange([...selected, item]);
    }
  };

  const handleAddNew = async () => {
    if (!newItem.trim() || !onAddNew) return;

    setAdding(true);
    try {
      await onAddNew(newItem.trim());
      // Auto-select the new item
      onChange([...selected, newItem.trim()]);
      setNewItem('');
      setShowInput(false);
    } catch {
      // Error is handled by the mutation
    } finally {
      setAdding(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleAddNew();
    } else if (e.key === 'Escape') {
      setShowInput(false);
      setNewItem('');
    }
  };

  return (
    <div className="space-y-3" role="group" aria-labelledby={titleId}>
      <div className="flex items-center justify-between">
        <h4 id={titleId} className="text-[13px] font-normal text-[var(--app-text-primary)]">{title}</h4>
        {allowAdd && !showInput && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="inline-flex h-5 shrink-0 items-center gap-[3px] rounded-[6px] border-0 bg-[rgba(255,69,41,.5)] px-[6px] !text-[11px] !font-light leading-none text-white shadow-none hover:bg-primary hover:!text-white [&_svg]:size-[10px]"
            onClick={() => setShowInput(true)}
          >
            <Plus aria-hidden="true" />
            Adicionar
          </Button>
        )}
      </div>

      {showInput && (
        <div className="flex items-center gap-2">
          <Input
            id={inputId}
            aria-label={`Nova opção em ${title}`}
            value={newItem}
            onChange={(e) => setNewItem(e.target.value)}
            placeholder="Nome da nova opção..."
            className="h-8 text-sm"
            onKeyDown={handleKeyDown}
            autoFocus
            disabled={adding}
          />
          <Button
            type="button"
            size="sm"
            className="h-8"
            onClick={handleAddNew}
            disabled={!newItem.trim() || adding}
            aria-busy={adding}
          >
            {adding ? '...' : 'OK'}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 w-8 p-0"
            aria-label={`Cancelar nova opção em ${title}`}
            onClick={() => {
              setShowInput(false);
              setNewItem('');
            }}
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </Button>
        </div>
      )}

      {isLoading ? (
        <div
          className="flex items-center justify-center py-4"
          role="status"
          aria-live="polite"
        >
          <div aria-hidden="true" className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <span className="sr-only">Carregando opções de {title}</span>
        </div>
      ) : options.length === 0 ? (
        <p className="py-2 text-[10px] text-muted-foreground">
          Nenhuma opção disponível. Adicione a primeira!
        </p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {options.map((option) => {
            const isSelected = selected.includes(option);
            return (
              <button
                key={option}
                type="button"
                onClick={() => toggleItem(option)}
                aria-pressed={isSelected}
                className={cn(
                  "h-7 rounded-[6px] px-2.5 !text-[11px] !font-light transition-colors",
                  "border-0 focus:outline-none focus:ring-2 focus:ring-primary/20",
                  isSelected
                    ? "bg-primary text-primary-foreground"
                    : "bg-white text-[#5c5c5c] hover:text-[#151515] dark:bg-white/[.06] dark:text-[var(--app-text-secondary)]"
                )}
              >
                {option}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
