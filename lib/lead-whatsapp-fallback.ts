import { normalizePhoneToE164 } from '@/lib/phone-utils';

type SessionStatus = {
  id: string;
  status: string;
  can_send?: boolean;
};

type VerifiedSessionList = readonly SessionStatus[] & {
  meta?: { currentSessions: number };
};

export type LeadWhatsAppFallbackLinks = {
  mobile: string;
  web: string;
  desktop: string;
};

type WhatsAppDevice = {
  userAgent?: string;
  userAgentData?: { mobile?: boolean };
  platform?: string;
  maxTouchPoints?: number;
};

export function isWhatsAppMobileDevice(device: WhatsAppDevice | undefined): boolean {
  if (!device) return false;

  return device.userAgentData?.mobile === true
    || /Android|iPhone|iPad|iPod/i.test(device.userAgent ?? '')
    || (device.platform === 'MacIntel' && (device.maxTouchPoints ?? 0) > 1);
}
export function resolveLeadWhatsAppFallback(
  phone: string | null | undefined,
  canContact: boolean,
  verified: boolean,
  sessions?: VerifiedSessionList,
): LeadWhatsAppFallbackLinks | null {
  if (!canContact || !verified || !sessions) return null;

  // The list is filtered by user access. Its organization-wide quota count
  // includes all active, nondeleted sessions, so compare it to unique IDs.
  const uniqueIds = new Set(sessions.map((session) => session.id));
  if (sessions.length !== sessions.meta?.currentSessions || uniqueIds.size !== sessions.length) return null;
  if (sessions.some((session) => !session.id || session.can_send === true
    || !['disconnected', 'offline'].includes(session.status))) return null;

  const digits = normalizePhoneToE164(phone)?.slice(1);
  if (!digits) return null;

  return {
    mobile: `https://wa.me/${digits}`,
    web: `https://web.whatsapp.com/send?phone=${digits}`,
    desktop: `whatsapp://send?phone=${digits}`,
  };
}
