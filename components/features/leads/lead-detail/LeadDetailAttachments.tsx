import { useState, type ChangeEvent, type DragEvent, type RefObject } from 'react';
import { ptBR } from 'date-fns/locale';
import { Eye, FileText, Loader2, MessageCircle, Upload } from 'lucide-react';
import { LeadAttachmentsStatus } from '@/components/features/leads/LeadAttachmentsStatus';
import { LeadAttachmentUploadRecovery } from '@/components/features/leads/lead-detail/LeadAttachmentUploadRecovery';
import {
  ATTACHMENT_DOCUMENT_TYPES, ATTACHMENT_FILTERS, attachmentDocumentCategory, formatAttachmentSize, namedAttachmentFile,
  type AttachmentDocumentType, type AttachmentFilter,
} from '@/components/features/leads/lead-detail/attachment-documents';
import { formatDateSafely } from '@/components/features/leads/lead-detail/utils';
import type { LeadAttachment } from '@/hooks/use-lead-attachments';
import type { LeadAttachmentUploadDraft } from '@/hooks/leads/use-lead-attachment-upload-draft';
import { cn } from '@/lib/utils';

type LeadDetailAttachmentsProps = {
  mobile: boolean;
  canOperate: boolean;
  attachments: LeadAttachment[];
  loading: boolean;
  error: boolean;
  fetching: boolean;
  uploading: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
  uploadDraft: LeadAttachmentUploadDraft | null;
  onUpload: (event: ChangeEvent<HTMLInputElement> | { target: { files: File[] } }) => void;
  onOpen: (attachment: LeadAttachment) => void;
  onRefetch: () => void;
  onClearDraft: () => void;
};

const TITLE = 'text-[10px]! font-normal uppercase tracking-[0.06em] text-[var(--app-text-tertiary)]';
const SECTION = 'space-y-2 rounded-[8px] bg-[var(--app-surface-soft)] p-3';

export function LeadDetailAttachments({
  mobile, canOperate, attachments, loading, error, fetching, uploading,
  inputRef, uploadDraft, onUpload, onOpen, onRefetch, onClearDraft,
}: LeadDetailAttachmentsProps) {
  const [documentType, setDocumentType] = useState<AttachmentDocumentType>('outro');
  const [filter, setFilter] = useState<AttachmentFilter>('todos');
  const [dragging, setDragging] = useState(false);
  const busy = uploading || Boolean(uploadDraft);
  const awaitingConfirmation = uploadDraft?.phase === 'unconfirmed';
  const prefix = ATTACHMENT_DOCUMENT_TYPES.find((type) => type.id === documentType)?.prefix;
  const send = (files: FileList | File[] | null | undefined) => {
    const file = files?.[0];
    if (!file || !canOperate || busy) return;
    onUpload({ target: { files: [namedAttachmentFile(file, documentType)] } });
  };
  const handleDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setDragging(false);
    send(event.dataTransfer.files);
  };
  const counts = Object.fromEntries(ATTACHMENT_FILTERS.map(({ id }) => [id, 0])) as Record<AttachmentFilter, number>;
  for (const doc of attachments) {
    counts.todos += 1;
    const category = attachmentDocumentCategory(doc.file_name);
    if (category) counts[category] += 1;
  }
  const visible = filter === 'todos' ? attachments : attachments.filter((doc) => attachmentDocumentCategory(doc.file_name) === filter);

  return (
    <div data-tour={mobile ? undefined : 'lead-detail-documents'} className="flex min-h-full min-w-0 flex-col gap-2.5">
      {canOperate && (
        <section className={SECTION}>
          <h3 className={TITLE}>Tipo do documento</h3>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Tipo do documento">
            {ATTACHMENT_DOCUMENT_TYPES.map((type) => (
              <button key={type.id} type="button" role="radio" aria-checked={documentType === type.id} onClick={() => setDocumentType(type.id)}
                className={cn('rounded-full px-2.5 text-xs font-[200]! transition-colors', mobile ? 'h-10' : 'h-8',
                  documentType === type.id ? 'bg-primary text-primary-foreground' : 'bg-[var(--app-surface-solid)] text-[var(--app-text-secondary)] hover:text-[var(--app-text-primary)]')}>
                {type.label}
              </button>
            ))}
          </div>
          <button type="button" disabled={busy} onClick={() => inputRef.current?.click()}
            onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={handleDrop}
            className={cn('flex w-full flex-col items-center gap-1 rounded-[8px] border border-dashed px-3 py-4 text-center transition-colors disabled:opacity-60',
              dragging ? 'border-primary bg-primary/5' : 'border-[var(--app-border)] bg-[var(--app-surface-solid)] hover:border-primary/50')}>
            {busy && !awaitingConfirmation ? <Loader2 strokeWidth={1.5} className="size-3.5 animate-spin text-primary" /> : <Upload strokeWidth={1.5} className="size-3.5 text-[var(--app-text-tertiary)]" />}
            <span className="text-xs font-extralight!">{awaitingConfirmation ? 'Envio aguardando confirmação' : busy ? 'Enviando documento…' : mobile ? 'Toque para escolher o arquivo' : 'Solte o arquivo aqui ou clique para buscar'}</span>
            <span className="text-[11px] font-light text-[var(--app-text-tertiary)]">PDF, imagens, áudio, vídeo ou documentos · até 25 MB</span>
            {prefix && <span className="text-[11px] font-light text-[var(--app-text-secondary)]">vai como “{prefix} - nome do arquivo”</span>}
          </button>
          <input ref={inputRef} type="file" className="hidden" onChange={(event) => { send(event.target.files); event.target.value = ''; }} />
        </section>
      )}
      <LeadAttachmentUploadRecovery draft={uploadDraft} canRetry={canOperate} checking={fetching}
        onCheck={onRefetch} onRetry={() => { if (uploadDraft) void onUpload({ target: { files: [uploadDraft.file] } }); }} onClear={onClearDraft} />

      <section className={cn(SECTION, 'flex min-h-32 flex-1 flex-col')}>
        <h3 className={TITLE}>Documentos salvos</h3>
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filtrar documentos">
          {ATTACHMENT_FILTERS.map((item) => (
            <button key={item.id} type="button" role="tab" aria-selected={filter === item.id} onClick={() => setFilter(item.id)}
              className={cn('rounded-[6px] px-2 text-xs font-[200]! transition-colors', mobile ? 'h-10' : 'h-8',
                filter === item.id ? 'bg-[var(--app-surface-solid)] text-[var(--app-text-primary)]' : 'text-[var(--app-text-tertiary)] hover:text-[var(--app-text-primary)]')}>
              {item.label}{counts[item.id] ? <span className="ml-1 tabular-nums text-[var(--app-text-tertiary)]">{counts[item.id]}</span> : null}
            </button>
          ))}
        </div>
        {(loading || error) && (
          <LeadAttachmentsStatus loading={loading} error={error} empty={attachments.length === 0} retrying={fetching} onRetry={onRefetch} />
        )}
        {!loading && !error && visible.length === 0 && (
          <div className="flex flex-1 flex-col justify-center py-4 text-center">
            <p className="text-xs font-normal">{attachments.length === 0 ? 'Nenhum documento anexado ainda' : 'Nenhum documento neste filtro'}</p>
            <p className="text-[11px] font-light text-[var(--app-text-tertiary)]">Os arquivos enviados aqui também aparecem no histórico do lead</p>
          </div>
        )}
        {visible.length > 0 && (
          <ul className="space-y-2">
            {visible.map((doc) => (
              <li key={doc.id}>
                <button type="button" onClick={() => void onOpen(doc)}
                  className={cn('flex w-full items-center gap-2 rounded-[6px] bg-[var(--app-surface-solid)] px-2.5 py-1.5 text-left outline-none transition-colors hover:bg-[var(--app-surface-hover)] focus-visible:ring-1 focus-visible:ring-primary/30', mobile && 'min-h-10')}>
                  <FileText strokeWidth={1.5} className="h-3.5 w-3.5 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-normal">{doc.file_name}</span>
                    <span className="block truncate text-[11px] font-light text-[var(--app-text-tertiary)]">
                      {[formatDateSafely(doc.created_at, "dd/MM/yyyy 'às' HH:mm", ptBR, ''), formatAttachmentSize(doc.file_size), doc.message_id ? 'veio do WhatsApp' : null].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1 text-xs font-extralight! text-[var(--app-text-secondary)]">
                    <Eye strokeWidth={1.5} className="h-3.5 w-3.5" /> Ver
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex items-start gap-2 rounded-[8px] bg-[var(--app-surface-soft)] p-3">
        <MessageCircle strokeWidth={1.5} className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--app-text-tertiary)]" />
        <p className="text-[11px] font-light text-[var(--app-text-secondary)]">
          Fotos e documentos que o lead manda no WhatsApp ficam na conversa, em Atividades › WhatsApp.
        </p>
      </section>
    </div>
  );
}
