'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from 'react';
import { AtSign, ImagePlus, Mic, Pause, Play, Square, X } from 'lucide-react';
import { toast } from 'sonner';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useAudioRecorder } from '@/hooks/use-audio-recorder';
import { useControlledText } from '@/hooks/use-controlled-text';
import { useSpeechDictation } from '@/hooks/use-speech-dictation';
import { useLeadMentionCandidates } from '@/hooks/leads/use-lead-mention-candidates';
import { createUUID } from '@/lib/client-id';
import {
  LEAD_FEEDBACK_ATTACHMENT_LIMIT, LEAD_FEEDBACK_AUDIO_MAX_SECONDS, LEAD_FEEDBACK_IMAGE_ACCEPT, LEAD_FEEDBACK_MENTION_LIMIT,
  feedbackAudioFileName, feedbackAudioMimeType, feedbackImageProblem, filterMentionCandidates, formatFeedbackDuration,
  insertMention, mentionQueryAt, mentionsInText,
  type LeadFeedbackMention, type LeadFeedbackPendingAttachment,
} from '@/lib/lead-feedback-extras';
import { cn } from '@/lib/utils';

export type LeadFeedbackComposerProps = {
  id: string;
  mobile: boolean;
  value: string;
  onChange: (value: string) => void;
  /** The lead cannot receive a feedback from this person. */
  fieldDisabled: boolean;
  /** Access is being confirmed: what is written stays, nothing changes. */
  readOnly: boolean;
  /** Saving, confirming access or no permission: the tools wait. */
  toolsDisabled: boolean;
  leadId: string;
  organizationId: string | null;
  actorId: string | null;
  attachments: LeadFeedbackPendingAttachment[];
  onAttachmentsChange: (change: (current: LeadFeedbackPendingAttachment[]) => LeadFeedbackPendingAttachment[]) => void;
  mentions: LeadFeedbackMention[];
  onMentionsChange: (change: (current: LeadFeedbackMention[]) => LeadFeedbackMention[]) => void;
  /** The row under the field; it receives the buttons of this composer to place first. */
  children: (tools: ReactNode) => ReactNode;
};

const canRecordAudio = () => typeof window !== 'undefined' && typeof window.MediaRecorder !== 'undefined'
  && typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);

/**
 * The field where a feedback is written, with what goes with it: a recorded
 * audio (the browser types what is said while it records, where it can),
 * images and "@" mentions of colleagues who can open the lead.
 */
export function LeadFeedbackComposer({
  id, mobile, value, onChange, fieldDisabled, readOnly, toolsDisabled, leadId, organizationId, actorId,
  attachments, onAttachmentsChange, mentions, onMentionsChange, children,
}: LeadFeedbackComposerProps) {
  // The draft lives in the query cache, which answers a tick later; without this the caret jumps to the end.
  const [text, changeText] = useControlledText(value, onChange);
  const textRef = useRef(text);
  useEffect(() => { textRef.current = text; }, [text]);
  const fieldRef = useRef<HTMLTextAreaElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const listId = useId();

  const placeCaret = useCallback((caret: number) => {
    requestAnimationFrame(() => {
      const field = fieldRef.current;
      if (!field) return;
      field.focus();
      field.setSelectionRange(caret, caret);
    });
  }, []);

  // ── Mentions ────────────────────────────────────────────────────────────
  const [caret, setCaret] = useState(0);
  const [mentionClosedAt, setMentionClosedAt] = useState<number | null>(null);
  const [mentionWanted, setMentionWanted] = useState(false);
  const activeMention = useMemo(() => (fieldDisabled || readOnly || toolsDisabled ? null : mentionQueryAt(text, caret)), [fieldDisabled, readOnly, toolsDisabled, text, caret]);
  const mentionOpen = Boolean(activeMention && mentionClosedAt !== activeMention.start);
  const candidatesQuery = useLeadMentionCandidates(leadId, mentionWanted || mentionOpen);
  const liveMentions = useMemo(() => mentionsInText(text, mentions), [text, mentions]);
  const mentionLimitReached = liveMentions.length >= LEAD_FEEDBACK_MENTION_LIMIT;
  const options = useMemo(() => (mentionOpen && activeMention && candidatesQuery.data && !mentionLimitReached
    ? filterMentionCandidates(candidatesQuery.data, activeMention.query, liveMentions) : []),
  [mentionOpen, activeMention, candidatesQuery.data, liveMentions, mentionLimitReached]);
  const [highlighted, setHighlighted] = useState(0);
  const optionIndex = options.length === 0 ? -1 : Math.min(highlighted, options.length - 1);

  const pickMention = (candidate: { id: string; name: string }) => {
    const next = insertMention(text, caret, candidate.name);
    changeText(next.text);
    textRef.current = next.text;
    onMentionsChange((current) => [...current.filter((mention) => mention.id !== candidate.id), { id: candidate.id, name: candidate.name }]);
    setCaret(next.caret);
    setHighlighted(0);
    placeCaret(next.caret);
  };

  const startMention = () => {
    const field = fieldRef.current;
    const position = field ? field.selectionStart ?? text.length : text.length;
    const needsSpace = position > 0 && !/\s/.test(text[position - 1]);
    const next = `${text.slice(0, position)}${needsSpace ? ' ' : ''}@${text.slice(position)}`;
    const nextCaret = position + (needsSpace ? 2 : 1);
    changeText(next);
    textRef.current = next;
    setCaret(nextCaret);
    setMentionClosedAt(null);
    setMentionWanted(true);
    setHighlighted(0);
    placeCaret(nextCaret);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!mentionOpen) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setMentionClosedAt(activeMention?.start ?? null);
      return;
    }
    if (options.length === 0) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setHighlighted((optionIndex + (event.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length);
    } else if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault();
      pickMention(options[optionIndex]);
    }
  };

  // ── Files ───────────────────────────────────────────────────────────────
  const room = LEAD_FEEDBACK_ATTACHMENT_LIMIT - attachments.length;
  const addImages = (files: File[]) => {
    if (files.length === 0) return;
    const accepted: LeadFeedbackPendingAttachment[] = [];
    let problem: string | null = null;
    for (const file of files) {
      const reason = feedbackImageProblem(file);
      if (reason) { problem = problem ?? reason; continue; }
      if (accepted.length >= room) { problem = problem ?? `Cada feedback leva até ${LEAD_FEEDBACK_ATTACHMENT_LIMIT} anexos.`; break; }
      accepted.push({ key: createUUID(), file, kind: 'image' });
    }
    if (accepted.length > 0) onAttachmentsChange((current) => [...current, ...accepted].slice(0, LEAD_FEEDBACK_ATTACHMENT_LIMIT));
    if (problem) toast.error(problem);
  };

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    if (toolsDisabled) return;
    const images = Array.from(event.clipboardData?.files ?? []).filter((file) => file.type.startsWith('image/'));
    if (images.length === 0) return;
    // A copied picture becomes an attachment; copied text is pasted as usual.
    event.preventDefault();
    addImages(images);
  };

  // ── Audio ───────────────────────────────────────────────────────────────
  const [recordable] = useState(canRecordAudio);
  const recorder = useAudioRecorder(`lead-feedback:${organizationId ?? ''}:${actorId ?? ''}:${leadId}`);
  const { supported: dictationSupported, start: startDictation, stop: stopDictation } = useSpeechDictation();
  // On a phone the keyboard already dictates, and two listeners on one microphone do not get along there.
  const dictates = dictationSupported && !mobile;
  const [interim, setInterim] = useState('');
  const [dictationState, setDictationState] = useState<'idle' | 'listening' | 'unavailable'>('idle');
  const busyRecording = recorder.isAcquiring || recorder.isRecording || recorder.isProcessing;

  const appendSpoken = useCallback((spoken: string) => {
    const current = textRef.current;
    const next = `${current}${current && !/\s$/.test(current) ? ' ' : ''}${spoken}`.slice(0, 2000);
    textRef.current = next;
    changeText(next);
  }, [changeText]);

  const stopListening = useCallback(() => {
    stopDictation();
    setInterim('');
  }, [stopDictation]);

  const startRecording = async () => {
    if (toolsDisabled || busyRecording || room <= 0) return;
    try {
      const started = await recorder.startRecording();
      if (!started) return;
    } catch {
      toast.error('Não foi possível usar o microfone. Permita o microfone para este site no navegador e tente de novo.');
      return;
    }
    if (!dictates) return;
    const listening = startDictation({
      onFinal: appendSpoken,
      onInterim: setInterim,
      onUnavailable: () => setDictationState('unavailable'),
    });
    setDictationState(listening ? 'listening' : 'unavailable');
  };

  const stopRecording = () => {
    stopListening();
    recorder.stopRecording();
  };

  const discardRecording = () => {
    stopListening();
    setDictationState('idle');
    recorder.cancelRecording();
  };

  // A recording does not run forever.
  const { isRecording, duration, stopRecording: stopRecorder } = recorder;
  useEffect(() => {
    if (!isRecording || duration < LEAD_FEEDBACK_AUDIO_MAX_SECONDS) return;
    stopDictation();
    stopRecorder();
  }, [isRecording, duration, stopRecorder, stopDictation]);

  // When the recording is ready it becomes an attachment of the feedback.
  const { audioBlob, mimeType, clearRecording } = recorder;
  const handledBlob = useRef<Blob | null>(null);
  useEffect(() => {
    if (!audioBlob || handledBlob.current === audioBlob) return;
    handledBlob.current = audioBlob;
    const type = feedbackAudioMimeType(audioBlob.type || mimeType);
    const file = new File([audioBlob], feedbackAudioFileName(type, new Date()), { type });
    onAttachmentsChange((current) => (current.length >= LEAD_FEEDBACK_ATTACHMENT_LIMIT ? current
      : [...current, { key: createUUID(), file, kind: 'audio', durationSeconds: duration }]));
    clearRecording();
  }, [audioBlob, mimeType, duration, clearRecording, onAttachmentsChange]);

  const recorderError = recorder.error;
  useEffect(() => { if (recorderError) toast.error(recorderError); }, [recorderError]);

  const toolButton = cn('inline-flex shrink-0 items-center justify-center gap-1.5 rounded-[6px] bg-[var(--app-surface-hover)] text-[var(--app-text-secondary)] transition-colors hover:text-[var(--app-text-primary)] disabled:cursor-default disabled:hover:text-[var(--app-text-secondary)]',
    mobile ? 'h-10 px-2 text-xs font-extralight!' : 'h-6 w-6');
  const limitTitle = `Cada feedback leva até ${LEAD_FEEDBACK_ATTACHMENT_LIMIT} anexos`;

  return (
    <div data-feedback-composer="">
      <div className="relative">
        <textarea
          id={id}
          ref={fieldRef}
          placeholder="Como foi o contato? Perfil, objeções, próximos passos…"
          value={text}
          onChange={(event) => { changeText(event.target.value); textRef.current = event.target.value; setCaret(event.target.selectionStart ?? event.target.value.length); setMentionClosedAt(null); }}
          onSelect={(event) => setCaret(event.currentTarget.selectionStart ?? 0)}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          onBlur={() => setMentionClosedAt(activeMention?.start ?? null)}
          disabled={fieldDisabled}
          readOnly={readOnly}
          aria-autocomplete="list"
          aria-controls={mentionOpen ? listId : undefined}
          aria-activedescendant={mentionOpen && optionIndex >= 0 ? `${listId}-${optionIndex}` : undefined}
          className={cn('block w-full resize-none rounded-[6px] border-0 bg-[var(--app-surface-solid)] px-3 py-2.5 font-light outline-none placeholder:text-[var(--app-text-tertiary)] disabled:opacity-60', mobile ? 'h-24 text-base' : 'h-[60px] text-xs')}
        />
        {mentionOpen && (
          <div
            id={listId}
            role="listbox"
            aria-label="Pessoas que podem ser mencionadas"
            // Choosing with the mouse must not take the focus (and the caret) from the field.
            onMouseDown={(event) => event.preventDefault()}
            className="absolute left-0 right-0 top-full z-30 mt-1 max-h-[212px] overflow-y-auto rounded-[6px] bg-[var(--app-surface-solid)] p-1 shadow-[0_8px_24px_rgba(15,23,42,.14)] sm:right-auto sm:min-w-[240px]"
          >
            {candidatesQuery.isPending ? (
              <p className="px-2 py-1.5 text-[10px] font-light text-[var(--app-text-tertiary)]">Carregando quem pode ser mencionado…</p>
            ) : candidatesQuery.isError ? (
              <div className="flex items-center justify-between gap-2 px-2 py-1.5">
                <p role="alert" className="text-[10px] font-light text-[var(--app-text-tertiary)]">Não foi possível carregar as pessoas.</p>
                <button type="button" onClick={() => void candidatesQuery.refetch()} className="rounded-[6px] bg-[var(--app-surface-hover)] px-2 text-[11px] font-light leading-6">Tentar de novo</button>
              </div>
            ) : mentionLimitReached ? (
              <p className="px-2 py-1.5 text-[10px] font-light text-[var(--app-text-tertiary)]">Cada feedback menciona até {LEAD_FEEDBACK_MENTION_LIMIT} pessoas.</p>
            ) : options.length === 0 ? (
              <p className="px-2 py-1.5 text-[10px] font-light text-[var(--app-text-tertiary)]">
                {(candidatesQuery.data?.length ?? 0) === 0 ? 'Só você tem acesso a este lead: não há quem mencionar.' : 'Ninguém com acesso a este lead tem esse nome.'}
              </p>
            ) : options.map((candidate, index) => (
              <button
                key={candidate.id}
                id={`${listId}-${index}`}
                type="button"
                role="option"
                aria-selected={index === optionIndex}
                onMouseEnter={() => setHighlighted(index)}
                onClick={() => pickMention(candidate)}
                className={cn('flex w-full items-center gap-2 rounded-[6px] px-2 text-left text-[12px] font-light', mobile ? 'h-11' : 'h-8', index === optionIndex && 'bg-[var(--app-surface-hover)]')}
              >
                <Avatar className="h-5 w-5 shrink-0 border-0">
                  <AvatarImage src={candidate.avatar_url || undefined} alt="" />
                  <AvatarFallback className="bg-primary/50 text-[9px] text-primary-foreground">{candidate.name[0]?.toUpperCase() || '?'}</AvatarFallback>
                </Avatar>
                <span className="min-w-0 truncate">{candidate.name}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {busyRecording && (
        <div role="status" className="mt-2 flex flex-wrap items-center gap-2 rounded-[6px] bg-[var(--app-surface-solid)] px-3 py-2">
          <span aria-hidden="true" className={cn('h-2 w-2 shrink-0 rounded-full bg-[#d6331a]', recorder.isRecording && 'animate-pulse')} />
          <span className="text-[12px] font-light tabular-nums">
            {recorder.isAcquiring ? 'Abrindo o microfone…' : recorder.isProcessing ? 'Preparando o áudio…' : `Gravando ${formatFeedbackDuration(recorder.duration)}`}
          </span>
          {recorder.isRecording && (
            <span className="min-w-0 flex-1 basis-[160px] text-[10px] font-light leading-[14px] text-[var(--app-text-tertiary)]">
              {dictationState === 'listening'
                ? (interim ? `Ouvindo: ${interim}` : 'O que você falar também é escrito no campo.')
                : dictationState === 'unavailable'
                  ? 'Este navegador não conseguiu transcrever agora. O áudio vai anexado mesmo assim.'
                  : 'O áudio vai anexado ao feedback.'}
            </span>
          )}
          {!recorder.isRecording && <span className="flex-1" />}
          <button type="button" onClick={discardRecording} className={cn('rounded-[6px] bg-[var(--app-surface-hover)] px-2.5 text-[11px] font-light text-[var(--app-text-secondary)] hover:text-[var(--app-text-primary)]', mobile ? 'h-10' : 'h-7')}>
            Descartar
          </button>
          {recorder.isRecording && (
            <button type="button" onClick={stopRecording} className={cn('inline-flex items-center gap-1.5 rounded-[6px] bg-primary px-2.5 text-[11px] font-light text-primary-foreground hover:bg-primary/90', mobile ? 'h-10' : 'h-7')}>
              <Square strokeWidth={1.6} className="size-3" aria-hidden="true" />
              Parar e anexar
            </button>
          )}
        </div>
      )}

      {attachments.length > 0 && (
        <ul aria-label="Anexos deste feedback" className="mt-2 flex flex-wrap gap-1.5">
          {attachments.map((attachment) => (
            <PendingAttachment
              key={attachment.key}
              attachment={attachment}
              mobile={mobile}
              locked={toolsDisabled}
              onRemove={() => onAttachmentsChange((current) => current.filter((item) => item.key !== attachment.key))}
            />
          ))}
        </ul>
      )}

      <input
        ref={fileRef}
        type="file"
        accept={LEAD_FEEDBACK_IMAGE_ACCEPT}
        multiple
        hidden
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => { addImages(Array.from(event.target.files ?? [])); event.target.value = ''; }}
      />
      {children(
      <div role="group" aria-label="Incluir no feedback" className={mobile ? 'col-span-3 grid grid-cols-3 gap-1.5' : 'mr-1 flex gap-1.5'} data-feedback-tools="">
        <button type="button" className={toolButton} disabled={toolsDisabled} onClick={startMention} aria-label="Mencionar alguém" title="Mencionar alguém (@)">
          <AtSign strokeWidth={1.6} className="size-3.5" aria-hidden="true" />
          {mobile && <span>Mencionar</span>}
        </button>
        <button type="button" className={toolButton} disabled={toolsDisabled || room <= 0} onClick={() => fileRef.current?.click()} aria-label="Anexar imagem" title={room <= 0 ? limitTitle : 'Anexar imagem'}>
          <ImagePlus strokeWidth={1.6} className="size-3.5" aria-hidden="true" />
          {mobile && <span>Imagem</span>}
        </button>
        {recordable && (
          <button type="button" className={toolButton} disabled={toolsDisabled || busyRecording || room <= 0} onClick={() => void startRecording()} aria-label="Gravar áudio"
            title={room <= 0 ? limitTitle : dictates ? 'Gravar áudio (o que você falar também é escrito)' : 'Gravar áudio'}>
            <Mic strokeWidth={1.6} className="size-3.5" aria-hidden="true" />
            {mobile && <span>Áudio</span>}
          </button>
        )}
      </div>,
      )}
    </div>
  );
}

function formatFileSize(bytes: number) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`;
  return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString('pt-BR')} KB`;
}

function PendingAttachment({ attachment, mobile, locked, onRemove }: { attachment: LeadFeedbackPendingAttachment; mobile: boolean; locked: boolean; onRemove: () => void }) {
  // The file is only in this browser until the feedback is registered.
  const url = useMemo(() => URL.createObjectURL(attachment.file), [attachment.file]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const audio = attachment.kind === 'audio';
  const label = audio ? `Áudio ${formatFeedbackDuration(attachment.durationSeconds ?? 0)}` : attachment.file.name;

  const togglePlayback = () => {
    const player = audioRef.current;
    if (!player) return;
    if (playing) { player.pause(); return; }
    void player.play().catch(() => toast.error('Não foi possível tocar o áudio neste navegador.'));
  };

  return (
    <li className={cn('inline-flex max-w-full items-center gap-1.5 rounded-[6px] bg-[var(--app-surface-solid)] pl-1 pr-1 text-[11px] font-light', mobile ? 'h-10' : 'h-7')} data-feedback-attachment={attachment.kind}>
      {audio ? (
        <>
          <audio ref={audioRef} src={url} preload="metadata" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} hidden />
          <button type="button" onClick={togglePlayback} aria-label={playing ? 'Pausar o áudio gravado' : 'Ouvir o áudio gravado'} className={cn('inline-flex shrink-0 items-center justify-center rounded-[5px] bg-primary/50 text-white', mobile ? 'h-8 w-8' : 'h-5 w-5')}>
            {playing ? <Pause strokeWidth={1.6} className="size-3" aria-hidden="true" /> : <Play strokeWidth={1.6} className="size-3" aria-hidden="true" />}
          </button>
        </>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- A local preview of the chosen file, not a remote image.
        <img src={url} alt="" className={cn('shrink-0 rounded-[5px] object-cover', mobile ? 'h-8 w-8' : 'h-5 w-5')} />
      )}
      <span className="min-w-0 max-w-[180px] truncate" title={attachment.file.name}>{label}</span>
      {!audio && <span className="shrink-0 text-[10px] text-[var(--app-text-tertiary)]">{formatFileSize(attachment.file.size)}</span>}
      <button type="button" onClick={onRemove} disabled={locked} aria-label={`Tirar ${audio ? 'o áudio' : attachment.file.name}`} className={cn('inline-flex shrink-0 items-center justify-center rounded-[5px] text-[var(--app-text-tertiary)] hover:bg-[var(--app-surface-hover)] hover:text-[var(--app-text-primary)] disabled:cursor-default', mobile ? 'h-8 w-8' : 'h-5 w-5')}>
        <X strokeWidth={1.6} className="size-3" aria-hidden="true" />
      </button>
    </li>
  );
}
