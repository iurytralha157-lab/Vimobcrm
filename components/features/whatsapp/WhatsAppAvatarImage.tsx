"use client";

import { useEffect, useState } from "react";
import { AvatarImage } from "@/components/ui/avatar";
import { getWhatsAppAvatarCandidates } from "@/lib/whatsapp-avatar";

/** Signed storage URLs get a new token on every read; the photo itself is the origin + path. */
function avatarIdentity(url: string) {
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return url;
  }
}

/** Try the authorized candidates, then one bounded retry; geometry never changes. */
export function WhatsAppAvatarImage({ src, fallbackSrc, fallbackSources = [], alt, className }: {
  src?: string | null; fallbackSrc?: string | null; fallbackSources?: readonly (string | null | undefined)[];
  alt?: string; className?: string;
}) {
  const fresh = getWhatsAppAvatarCandidates(src, fallbackSrc, ...fallbackSources);
  const freshSignature = JSON.stringify(fresh);
  const identity = JSON.stringify(fresh.map(avatarIdentity));
  // A refetch re-signs the same photo. Keep the URLs already on screen so the
  // image is not torn down and reloaded (the list blinked on every refresh);
  // adopt the fresh ones when the photo changes or the pinned ones stop loading.
  const [pinned, setPinned] = useState({ identity, signature: freshSignature, candidates: fresh });
  const [attempt, setAttempt] = useState({ signature: freshSignature, index: 0, retry: 0, exhausted: false });
  let active = pinned;
  if (pinned.identity !== identity
    || (pinned.signature !== freshSignature && attempt.signature === pinned.signature && attempt.exhausted)) {
    active = { identity, signature: freshSignature, candidates: fresh };
    setPinned(active);
  }
  const candidates = active.candidates;
  const signature = active.signature;
  const current = attempt.signature === signature ? attempt : { signature, index: 0, retry: 0, exhausted: false };
  if (attempt.signature !== signature) setAttempt(current);
  useEffect(() => {
    if (!current.exhausted || current.retry > 0 || candidates.length === 0) return;
    const timer = window.setTimeout(() => setAttempt(previous => previous.signature === signature
      ? { signature, index: 0, retry: 1, exhausted: false } : previous), 750);
    return () => window.clearTimeout(timer);
  }, [candidates.length, current.exhausted, current.retry, signature]);
  const selected = current.exhausted ? undefined : candidates[current.index];
  return <AvatarImage key={`${signature}:${current.index}:${current.retry}`} src={selected} alt={alt}
    className={className} onLoadingStatusChange={status => {
      if (status !== "error" || !selected) return;
      setAttempt(previous => {
        if (previous.signature !== signature || previous.index !== current.index || previous.retry !== current.retry) return previous;
        return previous.index + 1 < candidates.length ? { ...previous, index: previous.index + 1 }
          : { ...previous, exhausted: true };
      });
    }} />;
}
