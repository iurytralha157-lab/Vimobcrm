/**
 * What a lead feedback can carry besides its text: a recorded audio, images
 * and the colleagues it mentions. Pure rules shared by the field where the
 * feedback is written and by the lead history that shows it.
 */

export const LEAD_FEEDBACK_ATTACHMENT_LIMIT = 6;
export const LEAD_FEEDBACK_MENTION_LIMIT = 10;
/** The same limit the lead documents have. */
export const LEAD_FEEDBACK_FILE_MAX_BYTES = 25 * 1024 * 1024;
/** A recording stops by itself here, so nobody leaves the microphone on. */
export const LEAD_FEEDBACK_AUDIO_MAX_SECONDS = 300;
export const LEAD_FEEDBACK_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const;
export const LEAD_FEEDBACK_IMAGE_ACCEPT = LEAD_FEEDBACK_IMAGE_TYPES.join(',');

export type LeadFeedbackAttachmentKind = 'image' | 'audio';

/** A file chosen or recorded for the feedback that is still only in this browser. */
export type LeadFeedbackPendingAttachment = {
  key: string;
  file: File;
  kind: LeadFeedbackAttachmentKind;
  /** Length of a recording, in seconds. */
  durationSeconds?: number;
};

export type LeadFeedbackMention = { id: string; name: string };

/** A file of the feedback as the lead history describes it. */
export type LeadFeedbackHistoryAttachment = { id: string; fileName: string; kind: LeadFeedbackAttachmentKind | 'document' };

const normalizedMime = (value: string | null | undefined) => (value || '').split(';')[0].trim().toLowerCase();

/** Null when the file is not something a feedback carries. */
export function feedbackImageProblem(file: { type: string; size: number }): string | null {
  if (!(LEAD_FEEDBACK_IMAGE_TYPES as readonly string[]).includes(normalizedMime(file.type))) {
    return 'Use uma imagem JPG, PNG, WebP ou GIF.';
  }
  if (file.size <= 0) return 'A imagem está vazia.';
  if (file.size > LEAD_FEEDBACK_FILE_MAX_BYTES) return 'A imagem passa de 25 MB.';
  return null;
}

const twoDigits = (value: number) => String(value).padStart(2, '0');

/** The recording as a file with a name a person recognizes in the lead documents. */
export function feedbackAudioFileName(mimeType: string | null | undefined, now: Date): string {
  const mime = normalizedMime(mimeType);
  const extension = mime === 'audio/ogg' ? 'ogg' : mime === 'audio/mp4' ? 'm4a' : mime === 'audio/mpeg' ? 'mp3' : 'webm';
  const stamp = `${now.getFullYear()}${twoDigits(now.getMonth() + 1)}${twoDigits(now.getDate())}-${twoDigits(now.getHours())}${twoDigits(now.getMinutes())}${twoDigits(now.getSeconds())}`;
  return `audio-feedback-${stamp}.${extension}`;
}

/** The type sent with a recording: the audio of its container, without codec details. */
export function feedbackAudioMimeType(mimeType: string | null | undefined): string {
  const mime = normalizedMime(mimeType);
  return mime.startsWith('audio/') ? mime : 'audio/webm';
}

export function formatFeedbackDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  return `${Math.floor(total / 60)}:${twoDigits(total % 60)}`;
}

const plain = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * The "@text" being typed right before the caret, if any. A mention starts at
 * the beginning or after a space, so an e-mail address is not one.
 */
export function mentionQueryAt(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, Math.max(0, Math.min(caret, text.length)));
  const match = /(^|\s)@([^\s@]{0,40})$/.exec(before);
  if (!match) return null;
  return { start: before.length - match[2].length - 1, query: match[2] };
}

/** People whose name matches what was typed after "@", ignoring accents and case. */
export function filterMentionCandidates<T extends { id: string; name: string }>(candidates: readonly T[], query: string, picked: readonly LeadFeedbackMention[] = [], limit = 6): T[] {
  const wanted = plain(query.trim());
  const taken = new Set(picked.map((mention) => mention.id));
  const matches = candidates.filter((candidate) => !taken.has(candidate.id) && plain(candidate.name).includes(wanted));
  // Names that start with what was typed come first.
  matches.sort((a, b) => Number(plain(b.name).startsWith(wanted)) - Number(plain(a.name).startsWith(wanted)) || a.name.localeCompare(b.name, 'pt-BR'));
  return matches.slice(0, limit);
}

/** Replaces the "@text" being typed by the chosen name and says where the caret goes. */
export function insertMention(text: string, caret: number, name: string): { text: string; caret: number } {
  const active = mentionQueryAt(text, caret);
  const start = active ? active.start : caret;
  const needsSpace = !active && start > 0 && !/\s/.test(text[start - 1]);
  const inserted = `${needsSpace ? ' ' : ''}@${name} `;
  const rest = text.slice(caret).replace(/^ /, '');
  return { text: text.slice(0, start) + inserted + rest, caret: start + inserted.length };
}

/** A mention only counts while "@Name" is still written in the text. */
export function mentionsInText(text: string, mentions: readonly LeadFeedbackMention[]): LeadFeedbackMention[] {
  const seen = new Set<string>();
  return mentions.filter((mention) => {
    if (!mention.name.trim() || seen.has(mention.id) || !text.includes(`@${mention.name}`)) return false;
    seen.add(mention.id);
    return true;
  });
}

export type MentionTextPart = { text: string; mention: boolean };

/** Splits the feedback so "@Name" of each mentioned person can be highlighted. */
export function splitMentionText(content: string, names: readonly string[]): MentionTextPart[] {
  const tokens = [...new Set(names.map((name) => name.trim()).filter(Boolean))]
    .sort((a, b) => b.length - a.length).map((name) => `@${name}`);
  if (!content || tokens.length === 0) return content ? [{ text: content, mention: false }] : [];
  const parts: MentionTextPart[] = [];
  let index = 0, plainStart = 0;
  while (index < content.length) {
    const token = content[index] === '@' ? tokens.find((candidate) => content.startsWith(candidate, index)) : undefined;
    if (!token) { index += 1; continue; }
    if (index > plainStart) parts.push({ text: content.slice(plainStart, index), mention: false });
    parts.push({ text: token, mention: true });
    index += token.length;
    plainStart = index;
  }
  if (plainStart < content.length) parts.push({ text: content.slice(plainStart), mention: false });
  return parts;
}

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

/** Only the activity a feedback recorded describes files and mentions this way. */
const feedbackRecord = (metadata: unknown) => {
  const entry = record(metadata);
  return entry && text(entry.kind).toLowerCase() === 'feedback' ? entry : null;
};

/** The files a feedback of the lead history carries. */
export function feedbackHistoryAttachments(metadata: unknown): LeadFeedbackHistoryAttachment[] {
  const list = feedbackRecord(metadata)?.attachments;
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  return list.flatMap((item) => {
    const entry = record(item);
    const id = text(entry?.id);
    if (!entry || !id || seen.has(id)) return [];
    seen.add(id);
    const type = text(entry.file_type).toLowerCase();
    const kind = type === 'image' || type === 'audio' ? type : 'document';
    return [{ id, fileName: text(entry.file_name) || 'arquivo', kind }];
  });
}

/** The people a feedback of the lead history mentions. */
export function feedbackHistoryMentions(metadata: unknown): LeadFeedbackMention[] {
  const list = feedbackRecord(metadata)?.mentions;
  if (!Array.isArray(list)) return [];
  return list.flatMap((item) => {
    const entry = record(item);
    const id = text(entry?.user_id), name = text(entry?.name);
    return id && name ? [{ id, name }] : [];
  });
}

/** Ids of the lead documents that are shown inside a feedback of this history. */
export function feedbackHistoryAttachmentIds(events: readonly { metadata?: unknown }[]): Set<string> {
  return new Set(events.flatMap((event) => feedbackHistoryAttachments(event.metadata).map((attachment) => attachment.id)));
}

/**
 * The "document attached" record of a file that a feedback of the same history
 * already shows. The file appears once, inside its feedback.
 */
export function isDocumentShownInFeedback(event: { metadata?: unknown }, shown: ReadonlySet<string>): boolean {
  if (feedbackRecord(event.metadata)) return false;
  const id = text(record(event.metadata)?.attachment_id);
  return Boolean(id) && shown.has(id);
}

/** True when the text of the feedback was written by the CRM to describe its files. */
export function feedbackHistoryTextIsGenerated(metadata: unknown): boolean {
  return feedbackRecord(metadata)?.content_generated === true;
}

type UploadPacing = { now?: () => number; wait?: (milliseconds: number) => Promise<void> };

/**
 * Sends the files of the feedback through the lead documents upload, one at a
 * time and in order, and returns the ids the feedback points at. Sending the
 * same file again (a retry) reuses its upload instead of duplicating it. The
 * documents upload accepts two files per second, so the third waits its turn.
 */
export async function uploadLeadFeedbackAttachments(
  attachments: readonly LeadFeedbackPendingAttachment[],
  upload: (file: File) => Promise<{ id: string }>,
  { now = () => Date.now(), wait = (milliseconds) => new Promise<void>((resolve) => { setTimeout(resolve, milliseconds); }) }: UploadPacing = {},
): Promise<string[]> {
  const ids: string[] = [];
  const startedAt: number[] = [];
  for (const attachment of attachments) {
    const twoBefore = startedAt[startedAt.length - 2];
    if (twoBefore !== undefined) {
      const remaining = 1100 - (now() - twoBefore);
      if (remaining > 0) await wait(remaining);
    }
    startedAt.push(now());
    try {
      ids.push((await upload(attachment.file)).id);
    } catch (error) {
      const what = attachment.kind === 'audio' ? 'o áudio não foi enviado' : `a imagem "${attachment.file.name}" não foi enviada`;
      const reason = error instanceof Error && error.message ? ` (${error.message})` : '';
      throw new Error(`${what}${reason}. Tente registrar de novo.`);
    }
  }
  return ids;
}
