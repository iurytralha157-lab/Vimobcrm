'use client';

import { useId, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import {
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Search,
  Columns3,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { FormWizardLayout } from '@/components/shared/forms/FormWizardLayout';
import { EditorSection } from '@/components/shared/forms/EditorSection';
import { FORM_WIZARD_DIALOG_CLASS_NAME } from '@/config/form-wizard';
import { ContactTransferHeader, TRANSFER_HINT, TRANSFER_INPUT, TRANSFER_PRIMARY_BUTTON, TRANSFER_SECONDARY_BUTTON } from '@/components/features/contacts/contact-transfer-ui';
import { ContactExportPreview } from '@/components/features/contacts/ContactExportPreview';
import {
  CONTACT_EXPORT_COLUMN_GROUPS,
  CONTACT_EXPORT_COLUMN_OPTIONS,
  CONTACT_EXPORT_PRESETS,
  DEFAULT_CONTACT_EXPORT_COLUMN_KEYS,
  exportContactsFiltered,
  type ContactExportColumnKey,
  type ContactExportFilters,
  type ContactExportFormat,
  type ContactExportProgress,
  type ContactExportPresetKey,
} from '@/lib/export-contacts';
import { cn } from '@/lib/utils';
import styles from '@/components/features/contacts/ContactTransferDialog.module.css';
import { formatPtBRNumber } from '@/lib/utils/formatting';
import { useAuth } from '@/contexts/AuthContext';
import { getGlobalSignOutSessionId } from '@/lib/auth/global-sign-out';
import { getVimobAPIAccessTokenSessionId, getVimobAPIAccessTokenUserId } from '@/lib/api/vimob-client';
import { contactImportScopeKey, createLeadImportScope } from '@/lib/lead-import-scope';
import { captureLeadRequestIntent } from '@/lib/lead-request-intent';
import { createContactExportDownload } from '@/lib/contact-export-download';

type PreparedContactDownload = ReturnType<typeof createContactExportDownload> & {
  isCurrent: () => boolean;
};

type ExportContactsDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  filters: ContactExportFilters;
  organizationId: string | null;
  totalCount: number;
  filterValues?: Partial<Record<keyof ContactExportFilters, string>>;
  onExportingChange?: (isExporting: boolean) => void;
};

function normalizeSearch(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function localDateStamp(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function isAbortError(error: unknown) {
  return (
    error instanceof DOMException &&
    error.name === 'AbortError'
  );
}

function progressValue(
  progress: ContactExportProgress | null,
  isComplete: boolean,
) {
  if (isComplete) return 100;
  if (!progress) return 0;
  if (progress.phase === 'generating') return 90;
  if (progress.phase === 'downloading') return 97;
  if (!progress.total || progress.total <= 0) return 8;
  return Math.min(85, Math.round((progress.processed / progress.total) * 85));
}

function progressLabel(
  progress: ContactExportProgress | null,
  completedCount: number | null,
) {
  if (completedCount !== null) {
    return `Arquivo pronto com ${formatPtBRNumber(completedCount)} contato${completedCount === 1 ? '' : 's'}. Clique em Baixar arquivo.`;
  }
  if (!progress) return 'Preparando exportação...';
  if (progress.phase === 'generating') return 'Gerando o arquivo...';
  if (progress.phase === 'downloading') return 'Preparando o arquivo para baixar...';
  if (progress.total !== null) {
    return `Carregando ${formatPtBRNumber(progress.processed)} de ${formatPtBRNumber(progress.total)} contatos...`;
  }
  return `Carregando ${formatPtBRNumber(progress.processed)} contatos...`;
}

export function ExportContactsDialog({
  open,
  onOpenChange,
  filters,
  organizationId,
  totalCount,
  filterValues,
  onExportingChange,
}: ExportContactsDialogProps) {
  const { user, session } = useAuth();
  const sessionId = getGlobalSignOutSessionId(session);
  const scopeKey = contactImportScopeKey(organizationId, user?.id, sessionId);
  const [exportScope] = useState(createLeadImportScope);
  const wizardId = useId();
  const [format, setFormat] = useState<ContactExportFormat>('xlsx');
  const [selectedColumns, setSelectedColumns] = useState<Set<ContactExportColumnKey>>(
    () => new Set(DEFAULT_CONTACT_EXPORT_COLUMN_KEYS),
  );
  const [includeDynamicFields, setIncludeDynamicFields] = useState(false);
  const [columnSearch, setColumnSearch] = useState('');
  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState<ContactExportProgress | null>(null);
  const [completedCount, setCompletedCount] = useState<number | null>(null);
  const [preparedDownload, setPreparedDownload] = useState<PreparedContactDownload | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeStep, setActiveStep] = useState('format');
  const abortControllerRef = useRef<AbortController | null>(null);
  const preparedDownloadRef = useRef<PreparedContactDownload | null>(null);
  const filtersKey = JSON.stringify(filters);

  useLayoutEffect(() => {
    const deactivate = exportScope.activate(open ? scopeKey : null);
    return () => {
      deactivate();
      const controller = abortControllerRef.current;
      abortControllerRef.current = null;
      controller?.abort();
      const download = preparedDownloadRef.current;
      preparedDownloadRef.current = null;
      download?.dispose();
      if (download) {
        setPreparedDownload(null);
        setCompletedCount(null);
        setProgress(null);
      }
      if (controller) {
        setIsExporting(false);
        setProgress(null);
        setCompletedCount(null);
        onExportingChange?.(false);
      }
    };
  }, [exportScope, scopeKey, open, filtersKey, onExportingChange]);

  const normalizedColumnSearch = normalizeSearch(columnSearch);
  const activePreset = CONTACT_EXPORT_PRESETS.find((preset) =>
    preset.includeDynamicFields === includeDynamicFields
    && preset.columnKeys.length === selectedColumns.size
    && preset.columnKeys.every((key) => selectedColumns.has(key)),
  );
  const groupedColumns = useMemo(
    () =>
      CONTACT_EXPORT_COLUMN_GROUPS.map((group) => ({
        ...group,
        columns: CONTACT_EXPORT_COLUMN_OPTIONS.filter(
          (column) =>
            column.group === group.key &&
            (!normalizedColumnSearch ||
              normalizeSearch(column.label).includes(normalizedColumnSearch)),
        ),
      })).filter((group) => group.columns.length > 0),
    [normalizedColumnSearch],
  );

  const clearRunFeedback = () => {
    preparedDownloadRef.current?.dispose();
    preparedDownloadRef.current = null;
    setPreparedDownload(null);
    setCompletedCount(null);
    setErrorMessage(null);
    setProgress(null);
  };

  const handleDownload = (event: MouseEvent<HTMLAnchorElement>) => {
    const download = preparedDownloadRef.current;
    if (!download || download !== preparedDownload || !download.isCurrent()) {
      event.preventDefault();
      clearRunFeedback();
      setErrorMessage('O contexto da exportação mudou. Gere um novo arquivo antes de baixar.');
    }
  };

  const toggleColumn = (key: ContactExportColumnKey, checked: boolean) => {
    clearRunFeedback();
    setSelectedColumns((current) => {
      const next = new Set(current);
      if (checked) next.add(key);
      else next.delete(key);
      return next;
    });
  };

  const applyPreset = (presetKey: ContactExportPresetKey) => {
    const preset = CONTACT_EXPORT_PRESETS.find(
      (candidate) => candidate.key === presetKey,
    );
    if (!preset) return;
    clearRunFeedback();
    setSelectedColumns(new Set(preset.columnKeys));
    setIncludeDynamicFields(preset.includeDynamicFields);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && isExporting) return;
    onOpenChange(nextOpen);
  };

  const cancelExport = () => {
    abortControllerRef.current?.abort();
  };

  const handleExport = async () => {
    if (abortControllerRef.current || selectedColumns.size === 0 || !organizationId || !user?.id) return;
    if (!sessionId || !scopeKey) {
      setErrorMessage('Não foi possível confirmar a sessão. Entre novamente antes de exportar.');
      return;
    }
    const isCurrentScope = exportScope.capture(scopeKey);
    const shouldContinue = () => isCurrentScope()
      && getVimobAPIAccessTokenUserId() === user.id
      && getVimobAPIAccessTokenSessionId() === sessionId;
    if (!shouldContinue()) return;
    const requestIntent = captureLeadRequestIntent(user.id, sessionId);

    const abortController = new AbortController();
    abortControllerRef.current = abortController;
    clearRunFeedback();
    setIsExporting(true);
    onExportingChange?.(true);
    setCompletedCount(null);
    setErrorMessage(null);
    setProgress({ phase: 'fetching', processed: 0, total: totalCount || null });

    try {
      const count = await exportContactsFiltered({
        filters,
        organizationId,
        filename: `leads-${localDateStamp()}`,
        exportFormat: format,
        columnKeys: [...selectedColumns],
        includeDynamicFields,
        signal: abortController.signal,
        requestIntent,
        shouldContinue,
        onFileReady: (file) => {
          abortController.signal.throwIfAborted();
          if (abortControllerRef.current !== abortController || !shouldContinue()) {
            throw new DOMException('O contexto da exportação mudou.', 'AbortError');
          }
          const download = { ...createContactExportDownload(file), isCurrent: shouldContinue };
          preparedDownloadRef.current?.dispose();
          preparedDownloadRef.current = download;
          setPreparedDownload(download);
        },
        onProgress: (nextProgress) => {
          if (abortControllerRef.current === abortController && shouldContinue()) setProgress(nextProgress);
        },
      });
      abortController.signal.throwIfAborted();
      if (abortControllerRef.current !== abortController || !shouldContinue()) return;
      if (!preparedDownloadRef.current) throw new Error('Não foi possível preparar o arquivo para baixar. Tente novamente.');
      setCompletedCount(count);
    } catch (error: unknown) {
      if (abortControllerRef.current !== abortController || !shouldContinue()) return;
      preparedDownloadRef.current?.dispose();
      preparedDownloadRef.current = null;
      setPreparedDownload(null);
      setProgress(null);
      setErrorMessage(
        isAbortError(error)
          ? 'Exportação cancelada.'
          : error instanceof Error
            ? error.message
            : 'Não foi possível exportar os contatos.',
      );
    } finally {
      if (abortControllerRef.current === abortController) {
        abortControllerRef.current = null;
        setIsExporting(false);
        onExportingChange?.(false);
      }
    }
  };

  const renderedProgress = progressValue(progress, completedCount !== null);

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className={cn(FORM_WIZARD_DIALOG_CLASS_NAME, styles.dialog)}
        onEscapeKeyDown={(event) => {
          if (isExporting) event.preventDefault();
        }}
        onInteractOutside={(event) => {
          if (isExporting) event.preventDefault();
        }}
      >
        <ContactTransferHeader icon={Download} title="Exportar contatos" subtitle="Escolha o formato e os campos. Os filtros atuais são mantidos" />

        <FormWizardLayout
          stepsPlacement="top"
          showNews={false}
          className={styles.wizard}
          newsButtonClassName={styles.newsButton}
          steps={[
            { id: 'format', label: 'Formato e modelo', icon: FileSpreadsheet, disabled: isExporting, buttonId: `${wizardId}-tab-format`, panelId: `${wizardId}-panel` },
            { id: 'columns', label: 'Campos', icon: Columns3, disabled: isExporting, buttonId: `${wizardId}-tab-columns`, panelId: `${wizardId}-panel` },
            { id: 'review', label: 'Revisão', icon: CheckCircle2, disabled: isExporting, buttonId: `${wizardId}-tab-review`, panelId: `${wizardId}-panel` },
          ]}
          activeStep={activeStep}
          onStepChange={(step) => { if (!isExporting) setActiveStep(step); }}
          asideTitle="Prévia do arquivo"
          aside={<ContactExportPreview format={format} columnKeys={selectedColumns} includeDynamicFields={includeDynamicFields} filters={filters} totalCount={totalCount} filterValues={filterValues} modelName={activePreset?.label || 'Personalizado'} />}
          footer={<>
            <Button type="button" className={TRANSFER_SECONDARY_BUTTON}
              onClick={() => {
                if (isExporting) cancelExport();
                else if (activeStep === 'format' || preparedDownload) handleOpenChange(false);
                else setActiveStep(activeStep === 'review' ? 'columns' : 'format');
              }}
            >{isExporting ? 'Cancelar exportação' : activeStep === 'format' || preparedDownload ? 'Fechar' : 'Voltar'}</Button>
            {preparedDownload && activeStep === 'review' ? (
              <Button asChild className={TRANSFER_PRIMARY_BUTTON}>
                <a href={preparedDownload.href} download={preparedDownload.filename} onClick={handleDownload}>Baixar arquivo</a>
              </Button>
            ) : <Button type="button" className={TRANSFER_PRIMARY_BUTTON}
              disabled={isExporting || (activeStep !== 'format' && selectedColumns.size === 0) || totalCount === 0}
              onClick={() => { if (activeStep === 'review') void handleExport(); else setActiveStep(activeStep === 'format' ? 'columns' : 'review'); }}
            >{isExporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : activeStep === 'review' && <Check className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />}{activeStep !== 'review' ? 'Avançar' : 'Preparar arquivo'}</Button>}
          </>}
        >
        <div id={`${wizardId}-panel`} role="tabpanel" aria-labelledby={`${wizardId}-tab-${activeStep}`} className="flex min-h-0 flex-col gap-3">
          <div hidden={activeStep !== 'format'} className={cn(activeStep !== 'format' && 'hidden')}>
          <EditorSection icon={FileSpreadsheet} title="Formato e modelo" description="Tipo de arquivo e conjunto de campos">
          <div className="grid grid-cols-2 gap-[10px]" aria-label="Formato do arquivo">
            <button
              type="button"
              aria-pressed={format === 'xlsx'}
              disabled={isExporting}
              onClick={() => {
                clearRunFeedback();
                setFormat('xlsx');
              }}
              className={cn(
                'flex min-h-[42px] items-center gap-2 rounded-[6px] px-[11px] py-2 text-left transition-colors disabled:cursor-not-allowed',
                format === 'xlsx'
                  ? 'bg-primary/50 text-white'
                  : 'bg-[var(--app-surface-solid)] text-[var(--app-text-secondary)] hover:text-[var(--app-text-primary)]',
              )}
            >
              <FileSpreadsheet className="h-4 w-4 shrink-0 text-current" />
              <span>
                <span className="block text-[12px] font-normal">Excel (.xlsx)</span>
                <span className="block text-[10px] font-light">Recomendado</span>
              </span>
            </button>
            <button
              type="button"
              aria-pressed={format === 'csv'}
              disabled={isExporting}
              onClick={() => {
                clearRunFeedback();
                setFormat('csv');
              }}
              className={cn(
                'flex min-h-[42px] items-center gap-2 rounded-[6px] px-[11px] py-2 text-left transition-colors disabled:cursor-not-allowed',
                format === 'csv'
                  ? 'bg-primary/50 text-white'
                  : 'bg-[var(--app-surface-solid)] text-[var(--app-text-secondary)] hover:text-[var(--app-text-primary)]',
              )}
            >
              <FileText className="h-4 w-4 shrink-0 text-current" />
              <span>
                <span className="block text-[12px] font-normal">CSV (.csv)</span>
                <span className="block text-[10px] font-light">Compatível com Excel</span>
              </span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] font-light text-[var(--app-text-secondary)]">
              Modelo
            </span>
            {CONTACT_EXPORT_PRESETS.map((preset) => (
              <Button
                key={preset.key}
                type="button"
                size="sm"
                variant="ghost"
                aria-pressed={activePreset?.key === preset.key}
                disabled={isExporting}
                onClick={() => applyPreset(preset.key)}
                className={cn('h-7 rounded-[6px] px-2.5 text-[11px] font-light shadow-none', activePreset?.key === preset.key ? 'bg-primary/50 text-white hover:bg-primary/50 hover:text-white' : 'bg-[var(--app-surface-solid)] hover:bg-[var(--app-surface-hover)]')}
              >
                {preset.label}
              </Button>
            ))}
            <span className="ml-auto text-[11px] font-light text-[var(--app-text-secondary)]">
              {selectedColumns.size} campos fixos
            </span>
          </div>
          </EditorSection>
          </div>
          <div hidden={activeStep !== 'columns'} className={cn(activeStep !== 'columns' && 'hidden')}>
          <EditorSection icon={Columns3} title="Campos do arquivo" description="Marque só o que você precisa"
            actions={<p aria-live="polite" className="rounded-[6px] bg-[var(--app-surface-solid)] px-2 py-1 text-[10px] font-light text-[var(--app-text-secondary)]">{selectedColumns.size} de {CONTACT_EXPORT_COLUMN_OPTIONS.length} selecionados</p>}>
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--app-text-tertiary)]"
              aria-hidden="true"
            />
            <Input
              value={columnSearch}
              disabled={isExporting}
              onChange={(event) => setColumnSearch(event.target.value)}
              placeholder="Buscar campo"
              aria-label="Buscar coluna para exportar"
              className={cn(TRANSFER_INPUT, 'pl-8 focus-visible:ring-1 focus-visible:ring-primary/30')}
            />
          </div>

            <div className="space-y-2">
              {groupedColumns.map((group) => (
                <details key={group.key} open={Boolean(normalizedColumnSearch) || group.key === 'essential'} className="rounded-[6px] bg-[var(--app-surface-solid)] p-3">
                  <summary className="cursor-pointer text-[12px] font-normal">
                    {group.label}
                    <span className="ml-2 inline-block text-[10px] font-light text-[var(--app-text-secondary)]">{CONTACT_EXPORT_COLUMN_OPTIONS.filter((column) => column.group === group.key && selectedColumns.has(column.key)).length} de {CONTACT_EXPORT_COLUMN_OPTIONS.filter((column) => column.group === group.key).length} selecionados</span>
                  </summary>
                  <p className="mt-2 text-[10px] font-light text-[var(--app-text-tertiary)]">{normalizedColumnSearch ? `${group.columns.length} campo(s) encontrado(s)` : group.description}</p>
                  <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                    {group.columns.map((column) => {
                      const checkboxId = `contact-export-${column.key}`;
                      return (
                        <label
                          key={column.key}
                          htmlFor={checkboxId}
                          className={cn('flex min-h-9 min-w-0 cursor-pointer items-start gap-2 rounded-[5px] px-2.5 py-2 text-[11px] font-light transition-colors', selectedColumns.has(column.key) ? 'bg-primary/50 text-white' : 'bg-[var(--app-surface-soft)] text-[var(--app-text-secondary)] hover:bg-[var(--app-surface-hover)]')}
                        >
                          <Checkbox
                            id={checkboxId}
                            checked={selectedColumns.has(column.key)}
                            disabled={isExporting}
                            onCheckedChange={(checked) =>
                              toggleColumn(column.key, checked === true)
                            }
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded-[3px] data-[state=checked]:border-white/60 data-[state=checked]:bg-white/20 data-[state=checked]:text-white"
                          />
                          <span className="min-w-0 break-words [overflow-wrap:anywhere]" title={column.label}>
                            {column.label}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </details>
              ))}
              {groupedColumns.length === 0 && (
                <p className="py-6 text-center text-[11px] font-light text-[var(--app-text-secondary)]">
                  Nenhum campo encontrado. A seleção foi mantida.
                </p>
              )}
            </div>
          {selectedColumns.size === 0 && <p role="alert" className="text-[11px] font-light text-destructive">Selecione ao menos um campo fixo para continuar.</p>}
          <div className="rounded-[6px] bg-[var(--app-surface-solid)] p-3">
          <label className="flex cursor-pointer items-start gap-2">
            <Checkbox
              checked={includeDynamicFields}
              aria-label="Incluir campos personalizados e metadados expandidos"
              disabled={isExporting}
              onCheckedChange={(checked) => {
                clearRunFeedback();
                setIncludeDynamicFields(checked === true);
              }}
              className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded-[3px] data-[state=checked]:border-primary/50 data-[state=checked]:bg-primary/50 data-[state=checked]:text-white"
            />
            <span>
              <span className="block text-[12px] font-normal text-[var(--app-text-primary)]">
                Expandir campos personalizados e metadados
              </span>
              <span className="block text-[10px] font-light leading-4 text-[var(--app-text-tertiary)]">
                {includeDynamicFields ? 'Ativado · Adiciona colunas conforme os contatos.' : 'Desativado'}
              </span>
            </span>
          </label>
          <details className="mt-2 text-[10px] font-light leading-4 text-[var(--app-text-tertiary)]">
            <summary className="cursor-pointer">Sobre a expansão</summary>
            <p className="mt-2">Pode acrescentar muitas colunas ao relatório. Se exceder os limites, use as colunas JSON sem expansão ou reduza os filtros. Nenhum campo será cortado. A importação não restaura todos esses campos.</p>
          </details>
          </div>
          </EditorSection>
          </div>

          {activeStep === 'review' && <EditorSection icon={CheckCircle2} title="Revisar exportação" description="Confira antes de preparar o arquivo"><section className="space-y-[10px] text-[12px] font-light" aria-label="Revisar exportação">
            <p className="rounded-[6px] bg-[var(--app-surface-solid)] px-[11px] py-2.5">{formatPtBRNumber(totalCount)} contato(s) nos filtros atuais · {format === 'xlsx' ? 'Excel' : 'CSV'} · {selectedColumns.size} coluna(s) selecionada(s).</p>
            <p className={TRANSFER_HINT}>As colunas escolhidas aparecem na prévia. Os filtros atuais e as permissões de acesso serão mantidos ao carregar os contatos.</p>
            {includeDynamicFields && <p className={TRANSFER_HINT}>Campos personalizados e metadados podem acrescentar colunas ao arquivo.</p>}
          </section></EditorSection>}

          {(isExporting || completedCount !== null) && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-[6px] bg-[var(--app-surface-soft)] px-3 py-2"
            >
              <div className="mb-1.5 flex items-center gap-2 text-[11px] font-light text-[var(--app-text-secondary)]">
                {completedCount !== null ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                )}
                {progressLabel(progress, completedCount)}
              </div>
              <Progress value={renderedProgress} className="h-1.5" indicatorClassName="bg-primary/50" />
            </div>
          )}

          {errorMessage && (
            <p
              role="alert"
              className="rounded-[6px] bg-destructive/10 px-3 py-2 text-[11px] font-light text-destructive"
            >
              {errorMessage}
            </p>
          )}
        </div>

        </FormWizardLayout>
      </DialogContent>
    </Dialog>
  );
}
