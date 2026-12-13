import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

import { DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

/**
 * Import and export of contacts follow the new form standard (lead form):
 * 34px controls with 12px text, 11px labels, 10px help, white controls inside grey sections.
 */
export const TRANSFER_LABEL = '!text-[11px] font-light text-[var(--app-text-secondary)]';
export const TRANSFER_HINT = 'text-[10px] font-light leading-[14px] text-[var(--app-text-secondary)]';
/** Phone: 44px touch targets. */
export const TRANSFER_CONTROL = '!h-[34px] rounded-[6px] border-0 bg-[var(--app-surface-solid)] !py-0 text-[12px] font-light shadow-none max-md:!h-11';
/** Typed text stays at 16px on the phone, because iOS zooms the page on focus below that. */
export const TRANSFER_INPUT = `${TRANSFER_CONTROL} md:!text-[12px] max-md:!text-[16px]`;
export const TRANSFER_ROW = 'flex min-h-[42px] min-w-0 items-center gap-[10px] rounded-[6px] bg-[var(--app-surface-solid)] px-[11px] py-2 text-[12px]';
export const TRANSFER_SECONDARY_BUTTON = 'h-[34px] rounded-[6px] border-0 bg-[var(--app-surface-soft)] px-3.5 text-[12px] font-light text-[var(--app-text-primary)] shadow-none hover:bg-[var(--app-surface-hover)] disabled:opacity-40 max-md:h-11 max-md:flex-1';
export const TRANSFER_PRIMARY_BUTTON = 'h-[34px] min-w-[120px] gap-1.5 rounded-[6px] border-0 bg-primary px-4 text-[12px] font-normal text-white shadow-none hover:bg-primary/85 hover:text-white disabled:opacity-50 max-md:h-11 max-md:flex-1';
export const TRANSFER_SMALL_BUTTON = 'h-7 rounded-[6px] border-0 bg-[var(--app-surface-solid)] px-[10px] text-[11px] font-light text-[var(--app-text-primary)] shadow-none hover:bg-[var(--app-surface-hover)]';

/** Header of the pop-up: orange icon block, 14px title and 10px subtitle. The dialog draws the close button. */
export function ContactTransferHeader({ icon: Icon, title, subtitle }: { icon: LucideIcon; title: ReactNode; subtitle: ReactNode }) {
  return (
    <DialogHeader className="shrink-0 flex-row items-center gap-2.5 space-y-0 px-4 pb-2 pr-[62px] pt-4 text-left">
      <span className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-[6px] bg-primary/50 text-white">
        <Icon className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <DialogTitle className="truncate text-[14px] font-normal leading-tight">{title}</DialogTitle>
        <DialogDescription className="truncate text-[10px] font-light text-[var(--app-text-tertiary)]">{subtitle}</DialogDescription>
      </div>
    </DialogHeader>
  );
}
