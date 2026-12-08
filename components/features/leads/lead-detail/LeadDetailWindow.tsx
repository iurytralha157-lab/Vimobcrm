import type { ReactNode } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from '@/components/ui/drawer';
import { cn } from '@/lib/utils';
import type { LeadDetailDialogProps } from '@/components/features/leads/lead-detail/types';

type LeadDetailWindowProps = {
  useDrawer: boolean;
  variant: NonNullable<LeadDetailDialogProps['variant']>;
  title: string;
  description: string;
  onClose: () => void;
  dialogClassName?: string;
  children: ReactNode;
  overlays?: ReactNode;
};

export function LeadDetailWindow({ useDrawer, variant, title, description, onClose, dialogClassName, children, overlays }: LeadDetailWindowProps) {
  if (useDrawer) {
    return (
      <>
        <Drawer open onOpenChange={(open) => !open && onClose()}>
          <DrawerContent
            className="lead-mobile-drawer mx-auto w-full overflow-hidden rounded-t-[8px] border-0 bg-[var(--app-surface-solid)] p-0 text-[var(--app-text-primary)] shadow-none md:max-w-[760px]"
            showHandle={false}
            onInteractOutside={(event) => {
              const target = event.target as HTMLElement | null;
              if (target?.closest('[data-radix-popper-content-wrapper], [role="listbox"], .vimob-dialog-content')) {
                event.preventDefault();
              }
            }}
          >
            <DrawerTitle className="sr-only">{title}</DrawerTitle>
            <DrawerDescription className="sr-only">{description}</DrawerDescription>
            {children}
          </DrawerContent>
        </Drawer>
        {overlays}
      </>
    );
  }

  return (
    <>
      <Dialog open onOpenChange={(open) => {
        if (!open && document.documentElement.dataset.setupGuideActiveStep !== 'pipeline') onClose();
      }}>
        <DialogContent
          data-tour="lead-detail-dialog"
          data-lead-detail-variant={variant}
          className={cn('lead-detail-dialog-content [&>button:last-child]:hidden flex h-[92vh] max-h-[92vh] w-[96vw] max-w-[1180px] flex-col gap-0 overflow-hidden rounded-[8px] border-none bg-[var(--app-surface-solid)] p-0 text-[var(--app-text-primary)] shadow-none lg:h-[min(720px,84vh)] lg:max-h-[84vh] lg:w-[92vw] xl:w-[min(1180px,92vw)]', dialogClassName)}
          style={{ border: 'none', outline: 'none' }}
          onInteractOutside={(event) => {
            const target = event.target as Element | null;
            const isInsideAnotherDialog = target?.closest?.('.vimob-dialog-content') && !target?.closest?.('.lead-detail-dialog-content');
            if (target?.closest?.('[data-radix-popper-content-wrapper], [role="listbox"]') || isInsideAnotherDialog) {
              event.preventDefault();
            }
          }}
        >
          <DialogHeader className="sr-only">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          {children}
        </DialogContent>
      </Dialog>
      {overlays}
    </>
  );
}
