import { MessageSquare } from "lucide-react";

import { EDITOR_CAPTION_CLASS_NAME, EDITOR_FIELD_LABEL_CLASS_NAME, EDITOR_HINT_CLASS_NAME, EDITOR_ROW_CLASS_NAME, EditorSection } from "@/components/shared/forms/EditorSection";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  DEFAULT_WHATSAPP_DISTRIBUTION_AUTO_REPLY,
  DEFAULT_WHATSAPP_DISTRIBUTION_AUTO_REPLY_DELAY_SECONDS,
  MAX_WHATSAPP_DISTRIBUTION_AUTO_REPLY_DELAY_SECONDS,
  MAX_WHATSAPP_DISTRIBUTION_AUTO_REPLY_LENGTH,
  isValidWhatsAppDistributionAutoReplyDelay,
  type DistributionQueueSettings,
} from "@/lib/round-robin/distribution-queue-form";
import { countDistributionQueueInputCharacters } from "@/lib/round-robin/input-text";
import { cn } from "@/lib/utils";

interface DistributionQueueWhatsAppAutoReplySectionProps {
  settings: DistributionQueueSettings;
  onSettingsChange: (updates: Partial<DistributionQueueSettings>) => void;
}

export function DistributionQueueWhatsAppAutoReplySection({
  settings,
  onSettingsChange,
}: DistributionQueueWhatsAppAutoReplySectionProps) {
  const enabled = settings.whatsapp_distribution_auto_reply_enabled === true;
  const message =
    settings.whatsapp_distribution_auto_reply_message ??
    DEFAULT_WHATSAPP_DISTRIBUTION_AUTO_REPLY;
  const delay =
    settings.whatsapp_distribution_auto_reply_delay_seconds ??
    DEFAULT_WHATSAPP_DISTRIBUTION_AUTO_REPLY_DELAY_SECONDS;
  const messageLength = countDistributionQueueInputCharacters(message);
  const messageInvalid = messageLength < 1 || messageLength > MAX_WHATSAPP_DISTRIBUTION_AUTO_REPLY_LENGTH;

  return (
    <EditorSection
      tourId="distribution-queue-whatsapp-auto-reply"
      icon={MessageSquare}
      title="Resposta no WhatsApp"
      description="Mensagem enviada ao lead depois da distribuição"
      className="flex-1"
    >
          <div className={cn(EDITOR_ROW_CLASS_NAME, "items-start justify-between gap-4 py-3")}>
            <div className="min-w-0 space-y-0.5">
              <Label htmlFor="distribution-whatsapp-auto-reply" className="text-[12px] font-light">
                Enviar resposta automática após distribuir
              </Label>
              <p className={EDITOR_HINT_CLASS_NAME}>
                Recurso opcional. Depois que esta fila distribuir o lead, a
                mesma conexão do WhatsApp enviará a mensagem configurada.
              </p>
            </div>
            <Switch
              id="distribution-whatsapp-auto-reply"
              checked={enabled}
              onCheckedChange={(checked) => {
                const currentMessage = message.trim();
                onSettingsChange({
                  whatsapp_distribution_auto_reply_enabled: checked,
                  whatsapp_distribution_auto_reply_message:
                    currentMessage || DEFAULT_WHATSAPP_DISTRIBUTION_AUTO_REPLY,
                  whatsapp_distribution_auto_reply_delay_seconds:
                    isValidWhatsAppDistributionAutoReplyDelay(delay)
                      ? delay
                      : DEFAULT_WHATSAPP_DISTRIBUTION_AUTO_REPLY_DELAY_SECONDS,
                });
              }}
            />
          </div>

          {enabled && (
            <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(220px,0.8fr)]">
              <div className="flex min-w-0 flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="distribution-whatsapp-auto-reply-message" className={EDITOR_FIELD_LABEL_CLASS_NAME}>
                  Mensagem
                </Label>
                <Textarea
                  id="distribution-whatsapp-auto-reply-message"
                  rows={4}
                  value={message}
                  aria-invalid={messageInvalid || undefined}
                  aria-describedby={messageInvalid ? "distribution-whatsapp-auto-reply-message-error" : undefined}
                  onChange={(event) =>
                    onSettingsChange({
                      whatsapp_distribution_auto_reply_message:
                        event.target.value,
                    })
                  }
                  className="rounded-[6px] border-0 bg-[var(--app-surface-solid)] text-[12px] font-light shadow-none focus-visible:ring-1 focus-visible:ring-primary/40"
                />
                <div className={cn(EDITOR_HINT_CLASS_NAME, "flex items-center justify-between gap-3")}>
                  <span>
                    Use uma mensagem curta e genérica para confirmar o
                    atendimento.
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {messageLength}/
                    {MAX_WHATSAPP_DISTRIBUTION_AUTO_REPLY_LENGTH}
                  </span>
                </div>
                {messageInvalid && (
                  <p id="distribution-whatsapp-auto-reply-message-error" role="alert" className="text-[11px] text-destructive">
                    A mensagem deve conter entre 1 e {MAX_WHATSAPP_DISTRIBUTION_AUTO_REPLY_LENGTH} caracteres.
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-1.5 sm:max-w-xs">
                <Label htmlFor="distribution-whatsapp-auto-reply-delay" className={EDITOR_FIELD_LABEL_CLASS_NAME}>
                  Atraso para envio
                </Label>
                <Input
                  id="distribution-whatsapp-auto-reply-delay"
                  type="number"
                  min={1}
                  max={MAX_WHATSAPP_DISTRIBUTION_AUTO_REPLY_DELAY_SECONDS}
                  step={1}
                  value={delay}
                  onChange={(event) => {
                    const parsed = Number.parseInt(event.target.value, 10);
                    onSettingsChange({
                      whatsapp_distribution_auto_reply_delay_seconds:
                        Number.isFinite(parsed)
                          ? Math.min(
                              MAX_WHATSAPP_DISTRIBUTION_AUTO_REPLY_DELAY_SECONDS,
                              Math.max(1, parsed),
                            )
                          : DEFAULT_WHATSAPP_DISTRIBUTION_AUTO_REPLY_DELAY_SECONDS,
                    });
                  }}
                  className="h-9 rounded-[6px] border-0 bg-[var(--app-surface-solid)] text-[12px] font-light shadow-none focus-visible:ring-1 focus-visible:ring-primary/40"
                />
                <p className={EDITOR_HINT_CLASS_NAME}>
                  Segundos após a distribuição concluída. Padrão:{" "}
                  {DEFAULT_WHATSAPP_DISTRIBUTION_AUTO_REPLY_DELAY_SECONDS}s.
                </p>
              </div>
              </div>
              <div aria-hidden="true" className="flex min-w-0 flex-col gap-2 rounded-[6px] bg-[var(--app-surface-solid)] p-3">
                <span className={EDITOR_CAPTION_CLASS_NAME}>Como o lead vê</span>
                <p className="max-w-[92%] self-start whitespace-pre-wrap break-words rounded-[10px] rounded-bl-[2px] bg-[var(--app-surface-soft)] px-3 py-2 text-[12px] leading-[18px]">{message.trim() || "Sua mensagem aparece aqui."}</p>
                <span className={EDITOR_HINT_CLASS_NAME}>Sai da mesma conexão que recebeu a mensagem, {delay}s depois da distribuição.</span>
              </div>
            </div>
          )}
    </EditorSection>
  );
}
