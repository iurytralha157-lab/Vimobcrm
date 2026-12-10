import { FileText, Paperclip, Trash2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { UpdateLeadFormField } from '@/components/features/leads/lead-form/lead-form-data';

type LeadNotesFieldsProps = {
  feedback: string;
  fieldIdPrefix: string;
  isEditMode: boolean;
  isSubmitting: boolean;
  canUploadAttachments: boolean;
  pendingAttachments: File[];
  updateField: UpdateLeadFormField;
  onSelectAttachments: (files: FileList | null) => void;
  onRemoveAttachment: (file: File) => void;
};

/** First note of the lead and the documents sent with it; both end up in the card's history. */
export function LeadNotesFields({
  feedback, fieldIdPrefix, isEditMode, isSubmitting, canUploadAttachments, pendingAttachments,
  updateField, onSelectAttachments, onRemoveAttachment,
}: LeadNotesFieldsProps) {
  const feedbackId = `${fieldIdPrefix}-lead-feedback`;
  const attachmentsId = `${fieldIdPrefix}-lead-attachments`;
  return (
    <div className="space-y-2.5">
      <div className="space-y-1.5">
        <Label htmlFor={feedbackId}>{isEditMode ? 'Observação' : 'Observação inicial'}</Label>
        <Textarea id={feedbackId} value={feedback} rows={3} placeholder="Contexto do atendimento, o que o cliente quer, próximos passos…"
          onChange={(event) => updateField('feedback', event.target.value)} />
      </div>
      {!isEditMode && (
        // `relative` keeps the hidden file input inside the scrolling form. Without it the input is laid out against
        // the dialog, below its visible area, and focusing it (a click on the label) scrolls the whole dialog up.
        <div className="relative space-y-2">
          <Input id={attachmentsId} type="file" multiple disabled={isSubmitting || !canUploadAttachments}
            accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,.webp" className="sr-only"
            onChange={(event) => { onSelectAttachments(event.target.files); event.currentTarget.value = ''; }} />
          {canUploadAttachments ? (
            <label htmlFor={attachmentsId}
              className="flex h-[34px] cursor-pointer items-center justify-center gap-2 rounded-[6px] bg-[var(--app-surface-solid)] text-xs font-light text-[var(--app-text-secondary)] hover:text-[var(--app-text-primary)]">
              <Paperclip strokeWidth={1.5} className="h-3.5 w-3.5" />Anexar documentos · até 10 arquivos de 25 MB
            </label>
          ) : (
            <p className="text-xs font-light text-[var(--app-text-tertiary)]">Seu perfil pode criar o contato, mas não pode anexar documentos.</p>
          )}
          {pendingAttachments.map((file) => (
            <div key={`${file.name}:${file.size}:${file.lastModified}`} className="flex items-center gap-2.5 rounded-[6px] bg-[var(--app-surface-solid)] px-3 py-2">
              <FileText strokeWidth={1.5} className="h-4 w-4 shrink-0 text-primary" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-normal text-[var(--app-text-primary)]">{file.name}</p>
                <p className="text-[11px] font-light text-[var(--app-text-tertiary)]">{(file.size / 1024 / 1024).toFixed(1)} MB</p>
              </div>
              <button type="button" aria-label={`Remover ${file.name}`} onClick={() => onRemoveAttachment(file)}
                className="grid h-8 w-8 place-items-center rounded-[6px] text-[var(--app-text-tertiary)] hover:bg-destructive/10 hover:text-destructive">
                <Trash2 strokeWidth={1.5} className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
