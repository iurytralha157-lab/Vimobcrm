import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  LEAD_FEEDBACK_FILE_MAX_BYTES,
  feedbackAudioFileName, feedbackAudioMimeType, feedbackHistoryAttachmentIds, feedbackHistoryAttachments, feedbackHistoryMentions,
  feedbackHistoryTextIsGenerated, feedbackImageProblem, filterMentionCandidates, formatFeedbackDuration, insertMention,
  isDocumentShownInFeedback, mentionQueryAt, mentionsInText, splitMentionText, uploadLeadFeedbackAttachments,
  type LeadFeedbackPendingAttachment,
} from './lead-feedback-extras';

test('only pictures the lead documents accept go with a feedback', () => {
  assert.equal(feedbackImageProblem({ type: 'image/png', size: 10 }), null);
  assert.equal(feedbackImageProblem({ type: 'IMAGE/JPEG; charset=binary', size: LEAD_FEEDBACK_FILE_MAX_BYTES }), null);
  assert.equal(feedbackImageProblem({ type: 'image/svg+xml', size: 10 }), 'Use uma imagem JPG, PNG, WebP ou GIF.');
  assert.equal(feedbackImageProblem({ type: 'application/pdf', size: 10 }), 'Use uma imagem JPG, PNG, WebP ou GIF.');
  assert.equal(feedbackImageProblem({ type: 'image/png', size: 0 }), 'A imagem está vazia.');
  assert.equal(feedbackImageProblem({ type: 'image/png', size: LEAD_FEEDBACK_FILE_MAX_BYTES + 1 }), 'A imagem passa de 25 MB.');
});

test('a recording becomes a named audio file of its own container', () => {
  const at = new Date(2026, 11, 15, 14, 5, 9);
  assert.equal(feedbackAudioFileName('audio/webm;codecs=opus', at), 'audio-feedback-20261215-140509.webm');
  assert.equal(feedbackAudioFileName('audio/mp4', at), 'audio-feedback-20261215-140509.m4a');
  assert.equal(feedbackAudioFileName('audio/ogg; codecs=opus', at), 'audio-feedback-20261215-140509.ogg');
  assert.equal(feedbackAudioFileName(null, at), 'audio-feedback-20261215-140509.webm');
  assert.equal(feedbackAudioMimeType('audio/webm;codecs=opus'), 'audio/webm');
  assert.equal(feedbackAudioMimeType('application/octet-stream'), 'audio/webm');
  assert.equal(formatFeedbackDuration(0), '0:00');
  assert.equal(formatFeedbackDuration(75.9), '1:15');
});

test('a mention starts with @ at the beginning or after a space, right before the caret', () => {
  assert.deepEqual(mentionQueryAt('@', 1), { start: 0, query: '' });
  assert.deepEqual(mentionQueryAt('Fale com @Bru', 13), { start: 9, query: 'Bru' });
  assert.deepEqual(mentionQueryAt('linha\n@jo', 9), { start: 6, query: 'jo' });
  // The caret is what counts: text after it does not close the mention being typed.
  assert.deepEqual(mentionQueryAt('oi @ma depois', 6), { start: 3, query: 'ma' });
  assert.equal(mentionQueryAt('contato@imobiliaria.com', 23), null, 'an e-mail is not a mention');
  assert.equal(mentionQueryAt('@Bruno Corretor ', 16), null, 'a finished mention is closed by the space after it');
  assert.equal(mentionQueryAt('sem arroba', 5), null);
});

test('people are found by any part of the name, ignoring accents, and nobody is offered twice', () => {
  const team = [{ id: '1', name: 'Márcia Lima' }, { id: '2', name: 'Bruno Marques' }, { id: '3', name: 'Ana' }, { id: '4', name: 'Marcos' }];
  assert.deepEqual(filterMentionCandidates(team, 'mar').map((person) => person.name), ['Márcia Lima', 'Marcos', 'Bruno Marques']);
  assert.deepEqual(filterMentionCandidates(team, 'MÁR', [{ id: '1', name: 'Márcia Lima' }]).map((person) => person.name), ['Marcos', 'Bruno Marques']);
  assert.deepEqual(filterMentionCandidates(team, '').map((person) => person.name), ['Ana', 'Bruno Marques', 'Márcia Lima', 'Marcos']);
  assert.deepEqual(filterMentionCandidates(team, '', [], 2).length, 2);
  assert.deepEqual(filterMentionCandidates(team, 'zeca'), []);
});

test('choosing a person replaces what was typed after @ and leaves the caret after the name', () => {
  assert.deepEqual(insertMention('Fale com @Bru sobre a visita', 13, 'Bruno Corretor'), { text: 'Fale com @Bruno Corretor sobre a visita', caret: 25 });
  assert.deepEqual(insertMention('@', 1, 'Ana'), { text: '@Ana ', caret: 5 });
  // Without a mention being typed the name goes where the caret is.
  assert.deepEqual(insertMention('Avise', 5, 'Ana'), { text: 'Avise @Ana ', caret: 11 });
  assert.deepEqual(insertMention('Avise  depois', 6, 'Ana'), { text: 'Avise @Ana depois', caret: 11 });
});

test('a picked person is mentioned only while the name is still written', () => {
  const picked = [{ id: '1', name: 'Bruno Corretor' }, { id: '2', name: 'Marta Admin' }, { id: '1', name: 'Bruno Corretor' }];
  assert.deepEqual(mentionsInText('@Bruno Corretor veja. Marta Admin sabe.', picked), [{ id: '1', name: 'Bruno Corretor' }]);
  assert.deepEqual(mentionsInText('@Bruno', picked), []);
  assert.deepEqual(mentionsInText('', picked), []);
});

test('the history highlights each mention, the longest name first', () => {
  assert.deepEqual(splitMentionText('Oi @Ana Paula e @Ana, vejam', ['Ana', 'Ana Paula']), [
    { text: 'Oi ', mention: false }, { text: '@Ana Paula', mention: true }, { text: ' e ', mention: false },
    { text: '@Ana', mention: true }, { text: ', vejam', mention: false },
  ]);
  assert.deepEqual(splitMentionText('email a@b.com sem menção', ['Bruno']), [{ text: 'email a@b.com sem menção', mention: false }]);
  assert.deepEqual(splitMentionText('@Bruno', ['Bruno']), [{ text: '@Bruno', mention: true }]);
  assert.deepEqual(splitMentionText('texto', []), [{ text: 'texto', mention: false }]);
  assert.deepEqual(splitMentionText('', ['Bruno']), []);
});

test('only a feedback describes files and mentions, and each file appears once', () => {
  const feedback = { kind: 'feedback', content_generated: true,
    attachments: [{ id: 'a', file_name: 'planta.png', file_type: 'image' }, { id: 'b', file_name: 'voz.webm', file_type: 'AUDIO' },
      { id: 'a', file_name: 'repetida.png', file_type: 'image' }, { id: 'c', file_type: 'video' }, { file_name: 'sem-id.png' }, 'x'],
    mentions: [{ user_id: 'u1', name: 'Bruno Corretor' }, { user_id: '', name: 'Sem id' }, { user_id: 'u2' }] };
  assert.deepEqual(feedbackHistoryAttachments(feedback), [
    { id: 'a', fileName: 'planta.png', kind: 'image' }, { id: 'b', fileName: 'voz.webm', kind: 'audio' }, { id: 'c', fileName: 'arquivo', kind: 'document' },
  ]);
  assert.deepEqual(feedbackHistoryMentions(feedback), [{ id: 'u1', name: 'Bruno Corretor' }]);
  assert.equal(feedbackHistoryTextIsGenerated(feedback), true);
  // The same keys on another kind of record mean something else.
  const other = { ...feedback, kind: 'whatsapp' };
  assert.deepEqual(feedbackHistoryAttachments(other), []);
  assert.deepEqual(feedbackHistoryMentions(other), []);
  assert.equal(feedbackHistoryTextIsGenerated(other), false);
  for (const nothing of [null, undefined, 'x', [], { kind: 'feedback' }, { kind: 'feedback', attachments: 'a' }]) assert.deepEqual(feedbackHistoryAttachments(nothing), []);
});

test('the document record of a file is hidden only when a feedback of the same history shows it', () => {
  const events = [
    { metadata: { kind: 'feedback', attachments: [{ id: 'a', file_name: 'planta.png', file_type: 'image' }] } },
    { metadata: { attachment_id: 'a', file_name: 'planta.png' } },
    { metadata: { attachment_id: 'z', file_name: 'contrato.pdf' } },
    { metadata: null },
  ];
  const shown = feedbackHistoryAttachmentIds(events);
  assert.deepEqual([...shown], ['a']);
  assert.deepEqual(events.map((event) => isDocumentShownInFeedback(event, shown)), [false, true, false, false]);
});

test('files are sent in order, at most two per second, and a failure names the file', async () => {
  const file = (name: string, kind: 'image' | 'audio'): LeadFeedbackPendingAttachment => ({ key: name, kind, file: new File(['x'], name, { type: kind === 'image' ? 'image/png' : 'audio/webm' }) });
  const files = [file('a.png', 'image'), file('b.png', 'image'), file('c.webm', 'audio'), file('d.png', 'image')];
  let clock = 0;
  const waits: number[] = [], sent: string[] = [];
  const ids = await uploadLeadFeedbackAttachments(files, async (sentFile) => { sent.push(sentFile.name); clock += 100; return { id: `id-${sentFile.name}` }; },
    { now: () => clock, wait: async (milliseconds) => { waits.push(milliseconds); clock += milliseconds; } });
  assert.deepEqual(ids, ['id-a.png', 'id-b.png', 'id-c.webm', 'id-d.png']);
  assert.deepEqual(sent, ['a.png', 'b.png', 'c.webm', 'd.png']);
  // The third waits until 1.1 s after the first started; by then the fourth is already 1.1 s after the second.
  assert.deepEqual(waits, [900]);
  assert.deepEqual(await uploadLeadFeedbackAttachments([], async () => ({ id: 'never' })), []);
  await assert.rejects(uploadLeadFeedbackAttachments([files[2]], async () => { throw new Error('Sem conexão'); }),
    { message: 'o áudio não foi enviado (Sem conexão). Tente registrar de novo.' });
  await assert.rejects(uploadLeadFeedbackAttachments([files[0]], async () => { throw 'falhou'; }),
    { message: 'a imagem "a.png" não foi enviada. Tente registrar de novo.' });
});
