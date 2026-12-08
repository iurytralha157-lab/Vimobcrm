import dynamic from 'next/dynamic';
import { AlertTriangle, ArrowRightLeft, CircleDot, ListOrdered, Loader2, Trash2, UserRound, X, type LucideIcon } from 'lucide-react';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import type { ContactLeadActionKind } from '@/components/features/contacts/contacts-screen/ContactLeadActionMenuItems';
import { Button } from '@/components/ui/button';
import type { LeadDetailDialogProps } from '@/components/features/leads/lead-detail';
import { getErrorMessageOrFallback } from '@/lib/api/vimob-error';
import type { ContactExportFilters } from '@/lib/export-contacts';

function DeferredSurfaceLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-[calc(1.25rem+env(safe-area-inset-bottom))] left-1/2 z-[80] flex -translate-x-1/2 items-center gap-2 rounded-[6px] bg-[var(--app-surface-solid)] px-3 py-2 text-[12px] font-light text-[var(--app-text-secondary)] shadow-none"
    >
      <Loader2
        className="h-3.5 w-3.5 animate-spin text-primary"
        aria-hidden="true"
      />
      Preparando formulário...
    </div>
  );
}

const LeadDetailDialog = dynamic(
  () =>
    import('@/components/features/leads/LeadDetailDialog').then(
      (module) => module.LeadDetailDialog,
    ),
  { loading: DeferredSurfaceLoading },
);

const CreateLeadDialog = dynamic(
  () =>
    import('@/components/features/leads/CreateLeadDialog').then(
      (module) => module.CreateLeadDialog,
    ),
  { loading: DeferredSurfaceLoading },
);

const ImportContactsDialog = dynamic(
  () =>
    import('@/components/features/contacts/ImportContactsDialog').then(
      (module) => module.ImportContactsDialog,
    ),
  { loading: DeferredSurfaceLoading },
);

const ExportContactsDialog = dynamic(
  () =>
    import('@/components/features/contacts/ExportContactsDialog').then(
      (module) => module.ExportContactsDialog,
    ),
  { loading: DeferredSurfaceLoading },
);

type ContactsBulkSelectionBarProps = {
  canDeleteLeads: boolean;
  selectedCount: number;
  onRequestDelete: () => void;
  onRequestLeadAction?: (kind: ContactLeadActionKind) => void;
  canRedistributeLeads?: boolean;
  actionsDisabled: boolean;
  onClear: () => void;
};

const bulkLeadActions: { kind: ContactLeadActionKind; label: string; title: string; icon: LucideIcon }[] = [
  { kind: 'move-stage', label: 'Mover', title: 'Mover para funil/etapa', icon: ArrowRightLeft },
  { kind: 'assign', label: 'Responsável', title: 'Alterar responsável', icon: UserRound },
  { kind: 'deal-status', label: 'Status', title: 'Alterar status', icon: CircleDot },
  { kind: 'redistribute', label: 'Fila', title: 'Enviar para fila de distribuição', icon: ListOrdered },
];

const bulkButtonClass =
  'h-8 gap-2 rounded-[6px] border-0 bg-[var(--app-surface-solid)] px-2 py-0 text-[12px] font-light text-[var(--app-text-primary)] shadow-none transition-colors hover:bg-primary/15 focus-visible:ring-1 focus-visible:ring-primary/40 [&_svg]:size-3.5';

/** Approved Contatos prototype: actions for the selected rows sit in a light orange bar above the list. */
export function ContactsBulkSelectionBar({
  canDeleteLeads,
  selectedCount,
  onRequestDelete,
  onRequestLeadAction,
  canRedistributeLeads,
  actionsDisabled,
  onClear,
}: ContactsBulkSelectionBarProps) {
  if ((!canDeleteLeads && !onRequestLeadAction) || selectedCount === 0) return null;

  return (
    <div
      role="region"
      aria-label="Ações para contatos selecionados"
      className="flex shrink-0 flex-wrap items-center gap-1.5 rounded-[8px] bg-primary/10 p-1.5 dark:bg-primary/15"
    >
      <span className="flex h-8 items-center gap-1 whitespace-nowrap rounded-[6px] bg-primary/50 px-2.5 text-[12px] font-light text-primary-foreground" aria-live="polite">
        {selectedCount.toLocaleString('pt-BR')} {selectedCount === 1 ? 'selecionado' : 'selecionados'}
      </span>
      {onRequestLeadAction && bulkLeadActions
        .filter((action) => action.kind !== 'redistribute' || canRedistributeLeads)
        .map(({ kind, label, title, icon: Icon }) => (
          <Button
            key={kind}
            type="button"
            variant="ghost"
            size="sm"
            title={title}
            disabled={actionsDisabled}
            onClick={() => onRequestLeadAction(kind)}
            className={bulkButtonClass}
          >
            <Icon aria-hidden="true" />
            {label}
          </Button>
        ))}
      <span className="flex-1" aria-hidden="true" />
      {canDeleteLeads && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={actionsDisabled}
          onClick={onRequestDelete}
          className={`${bulkButtonClass} text-destructive hover:text-destructive`}
        >
          <Trash2 aria-hidden="true" />
          Excluir
        </Button>
      )}
      <Button type="button" variant="ghost" size="sm" onClick={onClear} className={bulkButtonClass}>
        <X aria-hidden="true" />
        Limpar
      </Button>
    </div>
  );
}

type ContactsOverlaysProps = {
  isOpeningLeadDetails: boolean;
  showLeadDetailError: boolean;
  selectedLeadError: unknown;
  isFetchingSelectedLead: boolean;
  selectedContactId: string | null;
  selectedLeadInitialTab?: LeadDetailDialogProps['initialTab'];
  selectedLead: LeadDetailDialogProps['lead'];
  selectedLeadPipelineContext?: LeadDetailDialogProps['pipelineContext'];
  stages: LeadDetailDialogProps['stages'];
  tags: LeadDetailDialogProps['allTags'];
  users: LeadDetailDialogProps['allUsers'];
  onRetrySelectedLead: () => void;
  onCloseSelectedLead: () => void;
  canCreateLeads: boolean;
  isCreateDialogOpen: boolean;
  onCreateDialogOpenChange: (open: boolean) => void;
  canDeleteLeads: boolean;
  deleteContactId: string | null;
  isDeletePending: boolean;
  onDeleteDialogOpenChange: (open: boolean) => void;
  onConfirmDelete: () => void;
  bulkDeleteDialogOpen: boolean;
  selectedCount: number;
  selectedNames: string[];
  isBulkDeletePending: boolean;
  onBulkDeleteDialogOpenChange: (open: boolean) => void;
  onConfirmBulkDelete: () => void;
  canImportLeads: boolean;
  importDialogOpen: boolean;
  onImportDialogOpenChange: (open: boolean) => void;
  canExportLeads: boolean;
  exportDialogOpen: boolean;
  exportFilters: ContactExportFilters;
  exportFilterValues?: Partial<Record<keyof ContactExportFilters, string>>;
  organizationId: string | null;
  totalCount: number;
  onExportDialogOpenChange: (open: boolean) => void;
  onExportingChange: (isExporting: boolean) => void;
};

export function ContactsOverlays({
  isOpeningLeadDetails,
  showLeadDetailError,
  selectedLeadError,
  isFetchingSelectedLead,
  selectedContactId,
  selectedLeadInitialTab,
  selectedLead,
  selectedLeadPipelineContext,
  stages,
  tags,
  users,
  onRetrySelectedLead,
  onCloseSelectedLead,
  canCreateLeads,
  isCreateDialogOpen,
  onCreateDialogOpenChange,
  canDeleteLeads,
  deleteContactId,
  isDeletePending,
  onDeleteDialogOpenChange,
  onConfirmDelete,
  bulkDeleteDialogOpen,
  selectedCount,
  selectedNames,
  isBulkDeletePending,
  onBulkDeleteDialogOpenChange,
  onConfirmBulkDelete,
  canImportLeads,
  importDialogOpen,
  onImportDialogOpenChange,
  canExportLeads,
  exportDialogOpen,
  exportFilters,
  exportFilterValues,
  organizationId,
  totalCount,
  onExportDialogOpenChange,
  onExportingChange,
}: ContactsOverlaysProps) {
  return (
    <>
      {isOpeningLeadDetails && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-[calc(1.25rem+env(safe-area-inset-bottom))] left-1/2 z-[80] flex -translate-x-1/2 items-center gap-2 rounded-[6px] bg-[var(--app-surface-solid)] px-3 py-2 text-[12px] font-light text-[var(--app-text-secondary)] shadow-none"
        >
          <Loader2
            className="h-3.5 w-3.5 animate-spin text-primary"
            aria-hidden="true"
          />
          Abrindo lead...
        </div>
      )}

      {showLeadDetailError && (
        <div
          role="alert"
          className="fixed bottom-[calc(1.25rem+env(safe-area-inset-bottom))] left-1/2 z-[80] flex max-w-[calc(100vw-1.5rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-[6px] bg-[var(--app-surface-solid)] px-3 py-2 text-[12px] font-light text-[var(--app-text-secondary)] shadow-none"
        >
          <AlertTriangle
            className="h-3.5 w-3.5 shrink-0 text-destructive"
            aria-hidden="true"
          />
          <span>
            {getErrorMessageOrFallback(
              selectedLeadError,
              'Não foi possível abrir este contato.',
            )}
          </span>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={onRetrySelectedLead}
            disabled={isFetchingSelectedLead}
            className="h-7 rounded-[4px] bg-[var(--app-surface-soft)] px-2 text-[10px] font-light shadow-none hover:bg-[var(--app-surface-hover)]"
          >
            Tentar novamente
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={onCloseSelectedLead}
            className="h-7 rounded-[4px] px-2 text-[10px] font-light shadow-none hover:bg-[var(--app-surface-hover)]"
          >
            Fechar
          </Button>
        </div>
      )}

      {selectedContactId && selectedLead && (
        <LeadDetailDialog
          key={selectedLead.id}
          variant="contacts"
          initialTab={selectedLeadInitialTab}
          hideWhatsAppAction
          lead={selectedLead}
          pipelineContext={selectedLeadPipelineContext}
          stages={stages}
          onClose={onCloseSelectedLead}
          allTags={tags}
          allUsers={users}
        />
      )}

      {canCreateLeads && isCreateDialogOpen && (
        <CreateLeadDialog
          open={isCreateDialogOpen}
          onOpenChange={onCreateDialogOpenChange}
        />
      )}

      <AlertDialog
        open={canDeleteLeads && !!deleteContactId}
        onOpenChange={onDeleteDialogOpenChange}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[14px] font-medium">Excluir contato?</AlertDialogTitle>
            <AlertDialogDescription className="text-[12px] font-light leading-5 text-[var(--app-text-secondary)]">
              Tem certeza que deseja excluir este contato? Esta ação não pode
              ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-9 min-w-24 rounded-[6px] border-0 bg-[var(--app-surface-soft)] px-4 text-[12px] font-light text-[var(--app-text-primary)] shadow-none hover:bg-[var(--app-surface-hover)]" disabled={isDeletePending}>
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              className="h-9 min-w-24 rounded-[6px] bg-destructive px-4 text-[12px] font-light shadow-none hover:bg-destructive/90"
              disabled={isDeletePending}
              onClick={(event) => {
                event.preventDefault();
                onConfirmDelete();
              }}
            >
              {isDeletePending && (
                <Loader2 className="h-4 w-4 animate-spin" />
              )}
              {isDeletePending ? 'Excluindo...' : 'Excluir'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={canDeleteLeads && bulkDeleteDialogOpen && selectedCount > 0}
        onOpenChange={onBulkDeleteDialogOpenChange}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[14px] font-medium">
              Excluir {selectedCount} contatos?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-[12px] font-light leading-5 text-[var(--app-text-secondary)]">
              Tem certeza que deseja excluir {selectedCount} contatos
              selecionados? Esta ação não pode ser desfeita.
            </AlertDialogDescription>
            <ul className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto rounded-[8px] bg-[var(--app-surface-soft)] p-2 text-[12px] font-light text-[var(--app-text-primary)]" aria-label="Contatos selecionados para exclusão">
              {selectedNames.map((name, index) => <li key={index} className="max-w-full truncate rounded-[6px] bg-[var(--app-surface-solid)] px-2 py-1">{name}</li>)}
            </ul>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-9 min-w-24 rounded-[6px] border-0 bg-[var(--app-surface-soft)] px-4 text-[12px] font-light text-[var(--app-text-primary)] shadow-none hover:bg-[var(--app-surface-hover)]" disabled={isBulkDeletePending}>
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              className="h-9 min-w-24 rounded-[6px] bg-destructive px-4 text-[12px] font-light shadow-none hover:bg-destructive/90"
              disabled={isBulkDeletePending}
              onClick={(event) => {
                event.preventDefault();
                onConfirmBulkDelete();
              }}
            >
              {isBulkDeletePending && (
                <Loader2 className="h-4 w-4 animate-spin" />
              )}
              {isBulkDeletePending
                ? 'Excluindo...'
                : `Excluir ${selectedCount} contatos`}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {canImportLeads && importDialogOpen && (
        <ImportContactsDialog
          open={importDialogOpen}
          onOpenChange={onImportDialogOpenChange}
        />
      )}

      {canExportLeads && exportDialogOpen && (
        <ExportContactsDialog
          open={exportDialogOpen}
          onOpenChange={onExportDialogOpenChange}
          filters={exportFilters}
          filterValues={exportFilterValues}
          organizationId={organizationId}
          totalCount={totalCount}
          onExportingChange={onExportingChange}
        />
      )}
    </>
  );
}
