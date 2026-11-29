import type { WhatsAppSession } from "@/lib/api/whatsapp";

export function isWhatsAppCallSessionEnabled(
  session: WhatsAppSession | undefined,
  currentUserId: string | null,
): boolean {
  const settings = session?.advanced_settings;
  return session?.provider === "evolution_go"
    && session.is_active === true
    && Boolean(currentUserId && session.owner_user_id === currentUserId)
    && Boolean(settings && typeof settings === "object" && !Array.isArray(settings)
      && settings.whatsapp_calls_enabled === true);
}
