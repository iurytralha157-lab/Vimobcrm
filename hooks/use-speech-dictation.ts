'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Dictation by the browser: the person speaks and the browser's own speech
 * service returns the words. No CRM service and no AI key take part. Chrome,
 * Edge and Safari have it; where it does not exist, `supported` is false and
 * nothing is offered.
 */
type RecognitionAlternative = { transcript: string };
type RecognitionResult = { isFinal: boolean; length: number; [index: number]: RecognitionAlternative };
type RecognitionEvent = { resultIndex: number; results: { length: number; [index: number]: RecognitionResult } };
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type RecognitionConstructor = new () => Recognition;

export type DictationHandlers = {
  /** A finished stretch of speech. */
  onFinal: (text: string) => void;
  /** What is being heard right now; an empty text clears it. */
  onInterim?: (text: string) => void;
  /** The browser cannot listen (no permission, no service). */
  onUnavailable?: () => void;
};

/** Errors after which trying again in this recording would only fail again. */
const FATAL_ERRORS = new Set(['not-allowed', 'service-not-allowed', 'audio-capture', 'language-not-supported']);
const MAX_RESTARTS = 30;

export function speechRecognitionConstructor(scope: unknown = typeof window === 'undefined' ? undefined : window): RecognitionConstructor | null {
  const host = scope as { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor } | undefined;
  return host?.SpeechRecognition ?? host?.webkitSpeechRecognition ?? null;
}

export function useSpeechDictation(language = 'pt-BR') {
  const [supported] = useState(() => speechRecognitionConstructor() !== null);
  const sessionRef = useRef<{ recognition: Recognition; active: boolean; restarts: number; heard: boolean } | null>(null);

  const stop = useCallback(() => {
    const session = sessionRef.current;
    sessionRef.current = null;
    if (!session) return;
    session.active = false;
    session.recognition.onresult = null;
    session.recognition.onerror = null;
    session.recognition.onend = null;
    try { session.recognition.stop(); } catch { /* It was not listening any more. */ }
  }, []);

  const start = useCallback((handlers: DictationHandlers) => {
    const Constructor = speechRecognitionConstructor();
    if (!Constructor) return false;
    stop();
    const recognition = new Constructor();
    const session = { recognition, active: true, restarts: 0, heard: false };
    recognition.lang = language;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      if (!session.active) return;
      let interim = '';
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        const transcript = (result[0]?.transcript ?? '').trim();
        if (!transcript) continue;
        if (result.isFinal) {
          session.heard = true;
          handlers.onFinal(transcript);
        } else {
          interim = `${interim} ${transcript}`.trim();
        }
      }
      handlers.onInterim?.(interim);
    };
    const giveUp = () => {
      if (!session.active) return;
      session.active = false;
      if (sessionRef.current === session) sessionRef.current = null;
      handlers.onInterim?.('');
      handlers.onUnavailable?.();
    };
    recognition.onerror = (event) => {
      // A service that fails before hearing anything will not start working mid-recording.
      if (FATAL_ERRORS.has(event.error ?? '') || (event.error === 'network' && !session.heard)) giveUp();
    };
    // The browser ends a listening after a silence; while the recording goes on, listen again.
    recognition.onend = () => {
      if (!session.active) return;
      handlers.onInterim?.('');
      if (session.restarts >= MAX_RESTARTS) { giveUp(); return; }
      session.restarts += 1;
      try { recognition.start(); } catch { giveUp(); }
    };
    sessionRef.current = session;
    try {
      recognition.start();
    } catch {
      giveUp();
      return false;
    }
    return true;
  }, [language, stop]);

  useEffect(() => stop, [stop]);
  return { supported, start, stop };
}
