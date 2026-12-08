import { useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Input } from '@/components/ui/input';
import { leadDetailActionClassName } from '@/components/features/leads/lead-detail/utils';
import type { AssigneeCandidate } from '@/lib/schedule-assignees';
import { searchTextIncludes } from '@/lib/search-text';
import { getInitials } from '@/lib/user-display';
import { cn } from '@/lib/utils';

export function LeadVisitCompanionPicker({ users, mobile, onSelect }: {
  users: readonly AssigneeCandidate[];
  mobile: boolean;
  onSelect: (userId: string) => void;
}) {
  const [search, setSearch] = useState('');
  const listRef = useRef<HTMLUListElement>(null);
  const matchingUsers = users.filter((user) => searchTextIncludes(user.name, search));
  // Keep the form in place even when the filtered list becomes shorter.
  const listHeight = Math.min(Math.max(users.length, 1), 5) * (mobile ? 40 : 32);

  return (
    <>
      <div className="relative">
        <Search aria-hidden="true" strokeWidth={1.5} className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input type="search" aria-label="Buscar acompanhante" placeholder="Buscar acompanhante..." value={search}
          autoComplete="off" spellCheck={false}
          onChange={(event) => {
            setSearch(event.target.value);
            if (listRef.current) listRef.current.scrollTop = 0;
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing && matchingUsers[0]) {
              event.preventDefault();
              onSelect(matchingUsers[0].id);
            }
          }}
          className="h-10 min-w-0 rounded-[6px] border-0 pl-8 pr-2.5 text-base font-[200]! shadow-none md:pointer-fine:h-8 md:pointer-fine:text-xs" />
      </div>
      <ul ref={listRef} aria-label="Acompanhantes disponíveis" style={{ height: listHeight }}
        className="mt-1 max-h-[36dvh] overflow-y-auto overscroll-contain touch-pan-y scrollbar-thin">
        {matchingUsers.map((user) => (
          <li key={user.id}>
            <button type="button" onClick={() => onSelect(user.id)}
              className={cn(leadDetailActionClassName, 'flex w-full min-w-0 items-center text-left hover:bg-[var(--app-surface-hover)]',
                mobile ? 'h-10' : 'h-8')}>
              <Avatar aria-hidden="true" className="size-5 shrink-0">
                <AvatarImage src={user.avatar_url || undefined} alt="" />
                <AvatarFallback className="bg-primary/12 text-[10px] font-light text-primary">{getInitials(user.name)}</AvatarFallback>
              </Avatar>
              <span className="truncate">{user.name}</span>
            </button>
          </li>
        ))}
        {matchingUsers.length === 0 && (
          <li className="px-2.5 py-2 text-center text-xs font-light text-[var(--app-text-secondary)]">Nenhum acompanhante disponível.</li>
        )}
      </ul>
    </>
  );
}
