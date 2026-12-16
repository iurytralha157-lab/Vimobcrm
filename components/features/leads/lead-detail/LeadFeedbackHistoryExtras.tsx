'use client';

import { useState } from 'react';
import { FileText, Image as ImageIcon, Mic } from 'lucide-react';
import { useLeadAttachmentAccess, type LeadAttachment } from '@/hooks/use-lead-attachments';
import { splitMentionText, type LeadFeedbackHistoryAttachment, type LeadFeedbackMention } from '@/lib/lead-feedback-extras';

/** The text of a feedback with each "@Name" of a mentioned colleague highlighted. */
export function FeedbackMentionText({ content, mentions }: { content: string; mentions: readonly LeadFeedbackMention[] }) {
  const parts = splitMentionText(content, mentions.map((mention) => mention.name));
  return (
    <>
      {parts.map((part, index) => (part.mention
        ? <span key={index} data-feedback-mention="" className="rounded-[4px] bg-primary/15 px-0.5 font-normal text-[var(--vimob-accent)]">{part.text}</span>
        : <span key={index}>{part.text}</span>))}
    </>
  );
}

/** The audio and the images that went with a feedback. Each one is opened on request. */
export function FeedbackAttachments({ leadId, attachments }: { leadId: string; attachments: readonly LeadFeedbackHistoryAttachment[] }) {
  if (attachments.length === 0) return null;
  return (
    <ul aria-label="Anexos do feedback" className="mt-1.5 flex flex-col gap-1.5">
      {attachments.map((attachment) => <FeedbackAttachment key={attachment.id} leadId={leadId} attachment={attachment} />)}
    </ul>
  );
}

const ICONS = { audio: Mic, image: ImageIcon, document: FileText } as const;
const OPEN_LABELS = { audio: 'Ouvir', image: 'Ver', document: 'Abrir' } as const;
const KIND_LABELS = { audio: 'Áudio', image: 'Imagem', document: 'Arquivo' } as const;

function FeedbackAttachment({ leadId, attachment }: { leadId: string; attachment: LeadFeedbackHistoryAttachment }) {
  const [open, setOpen] = useState(false);
  // The address of the file is asked for only when the person opens it, and confirmed against the lead each time.
  const target: LeadAttachment = { id: attachment.id, lead_id: leadId, file_name: attachment.fileName, file_url: null,
    file_type: attachment.kind, file_size: null, created_at: '', created_by: null, message_id: null };
  const access = useLeadAttachmentAccess(target, open);
  const url = access.authorizedAttachment?.file_url || null;
  const unavailable = open && !access.isFetching && (access.isError || (access.isSuccess && !url));
  const Icon = ICONS[attachment.kind];
  const name = attachment.kind === 'audio' ? 'Áudio gravado' : attachment.fileName;

  return (
    <li data-feedback-history-attachment={attachment.kind} className="rounded-[6px] bg-[var(--app-surface-soft)] p-1.5">
      <div className="flex items-center gap-2">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[5px] bg-primary/50 text-white">
          <Icon strokeWidth={1.6} className="size-3" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1 truncate text-[11px] font-light" title={attachment.fileName}>{name}</span>
        {!url && (
          <button
            type="button"
            disabled={open && access.isFetching}
            onClick={() => { if (open) void access.refetch(); else setOpen(true); }}
            aria-label={`${OPEN_LABELS[attachment.kind]} ${KIND_LABELS[attachment.kind].toLowerCase()} ${attachment.fileName}`}
            className="h-6 shrink-0 rounded-[6px] bg-[var(--app-surface-solid)] px-2 text-[11px] font-light hover:bg-[var(--app-surface-hover)] disabled:cursor-default"
          >
            {open && access.isFetching ? 'Abrindo…' : unavailable ? 'Tentar de novo' : OPEN_LABELS[attachment.kind]}
          </button>
        )}
        {url && attachment.kind !== 'audio' && (
          <a href={url} target="_blank" rel="noopener noreferrer" className="flex h-6 shrink-0 items-center rounded-[6px] bg-[var(--app-surface-solid)] px-2 text-[11px] font-light hover:bg-[var(--app-surface-hover)]">
            Abrir em outra aba
          </a>
        )}
      </div>
      {unavailable && (
        <p role="alert" className="mt-1 text-[10px] font-light leading-[14px] text-[var(--app-text-tertiary)]">
          Não foi possível abrir este anexo agora. Ele continua nos Arquivos do lead.
        </p>
      )}
      {url && attachment.kind === 'audio' && (
        // A voice note recorded by a colleague; what the browser transcribed of it is the text of the feedback.
        <audio controls autoPlay src={url} className="mt-1.5 h-8 w-full dark:[color-scheme:dark]" />
      )}
      {url && attachment.kind === 'image' && (
        // eslint-disable-next-line @next/next/no-img-element -- A signed, short-lived address outside the Next image configuration.
        <img src={url} alt={`Imagem anexada ao feedback: ${attachment.fileName}`} className="mt-1.5 max-h-[220px] w-auto max-w-full rounded-[6px] object-contain" />
      )}
    </li>
  );
}
