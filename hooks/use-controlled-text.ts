import { useCallback, useState } from 'react';

export type ControlledText = { text: string; source: string; pending: string[] };

export const startControlledText = (value: string): ControlledText => ({ text: value, source: value, pending: [] });

/** The field typed `next`; the store has not answered yet. */
export function typeControlledText(state: ControlledText, next: string): ControlledText {
  return { text: next, source: state.source, pending: [...state.pending, next].slice(-64) };
}

/** The store now says `value`: its own echo keeps the typed text, anything else replaces it. */
export function reconcileControlledText(state: ControlledText, value: string): ControlledText {
  if (state.source !== value) {
    const echo = state.pending.indexOf(value);
    return echo >= 0
      ? { text: state.text, source: value, pending: state.pending.slice(echo + 1) }
      : startControlledText(value);
  }
  if (state.pending.length > 0 && state.text === value) return { text: state.text, source: value, pending: [] };
  return state;
}

/**
 * Keeps a text field's caret steady when its value lives in a store that
 * notifies late (the query cache, for one). The field renders the text typed
 * in the same tick, so editing in the middle no longer throws the caret to the
 * end. The store's own echoes are ignored; any other change it makes (cleared
 * after saving, another record) replaces the text.
 */
export function useControlledText(value: string, onChange: (value: string) => void) {
  const [state, setState] = useState(() => startControlledText(value));
  const current = reconcileControlledText(state, value);
  if (current !== state) setState(current);
  const change = useCallback((next: string) => {
    setState((previous) => typeControlledText(previous, next));
    onChange(next);
  }, [onChange]);
  return [current.text, change] as const;
}
