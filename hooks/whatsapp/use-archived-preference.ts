"use client";

import { useCallback, useState, useSyncExternalStore } from "react";

const preferenceChange = "vimob:whatsapp-archived-changed";

function subscribe(listener: () => void) {
  window.addEventListener("storage", listener);
  window.addEventListener(preferenceChange, listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener(preferenceChange, listener);
  };
}

function defaultPreference() {
  return false;
}

export function useArchivedPreference(userId: string | null, organizationId: string | null | undefined) {
  const key = userId && organizationId ? `vimob:whatsapp:archived:${userId}:${organizationId}` : null;
  const [localChoices, setLocalChoices] = useState<Record<string, boolean>>({});

  const read = useCallback(() => {
    if (!key) return false;
    if (Object.hasOwn(localChoices, key)) return localChoices[key];

    try {
      return window.localStorage.getItem(key) === "true";
    } catch {
      return false;
    }
  }, [key, localChoices]);

  const value = useSyncExternalStore(subscribe, read, defaultPreference);
  const change = useCallback((next: boolean) => {
    if (!key) return;
    try {
      window.localStorage.setItem(key, String(next));
    } catch {
      setLocalChoices((choices) => ({ ...choices, [key]: next }));
      return;
    }

    setLocalChoices((choices) => {
      if (!Object.hasOwn(choices, key)) return choices;
      const updated = { ...choices };
      delete updated[key];
      return updated;
    });
    window.dispatchEvent(new Event(preferenceChange));
  }, [key]);

  return [value, change] as const;
}
