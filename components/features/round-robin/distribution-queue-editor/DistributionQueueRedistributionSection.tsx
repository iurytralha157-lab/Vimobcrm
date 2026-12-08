import { Repeat, Zap } from "lucide-react";

import { EDITOR_CAPTION_CLASS_NAME, EDITOR_HINT_CLASS_NAME, EditorSection } from "@/components/shared/forms/EditorSection";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { DistributionQueueSettings } from "@/lib/round-robin/distribution-queue-form";
import { queueWarningMinutes } from "@/lib/round-robin/operating-schedule";
import { cn } from "@/lib/utils";

interface DistributionQueueRedistributionSectionProps {
  settings: DistributionQueueSettings;
  eligibleUserCount: number | null;
  managedSchedule?: boolean;
  onEnabledChange: (checked: boolean) => void;
  onTimeoutChange: (minutes: number) => void;
  onWarningChange: (minutes: number) => void;
  onMaxAttemptsChange: (attempts: number) => void;
  onReentryBehaviorChange: (behavior: "redistribute" | "keep_assignee") => void;
}

export function DistributionQueueRedistributionSection({
  settings,
  eligibleUserCount,
  managedSchedule = false,
  onEnabledChange,
  onTimeoutChange,
  onWarningChange,
  onMaxAttemptsChange,
  onReentryBehaviorChange,
}: DistributionQueueRedistributionSectionProps) {
  const timeout = settings.redistribution_timeout_minutes ?? 20;
  const warningBlocked = managedSchedule && timeout <= 5;
  const numberInput = "h-8 rounded-[6px] border-0 bg-[var(--app-surface-soft)] text-[13px] font-light tabular-nums shadow-none focus-visible:ring-1 focus-visible:ring-primary/40";
  const tile = "flex min-w-0 flex-col gap-1.5 rounded-[6px] bg-[var(--app-surface-solid)] p-3";
  return (
    <div data-tour="distribution-queue-redistribution" className="flex min-w-0 flex-1 flex-col gap-3.5">
      <EditorSection icon={Repeat} title="Quando o mesmo lead volta" description="Escolha se uma nova entrada mantém o responsável atual ou volta para a ordem da fila.">
        <Select
          value={settings.reentry_behavior ?? "redistribute"}
          onValueChange={(value) => {
            if (value === "redistribute" || value === "keep_assignee") {
              onReentryBehaviorChange(value);
            }
          }}
        >
          <SelectTrigger
            aria-label="Comportamento quando o mesmo lead retornar"
            className="h-9 max-w-[360px] rounded-[6px] border-0 bg-[var(--app-surface-solid)] text-[12px] font-light shadow-none"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="redistribute">
              Redistribuir pela fila
            </SelectItem>
            <SelectItem value="keep_assignee">
              Manter o responsável atual
            </SelectItem>
          </SelectContent>
        </Select>
      </EditorSection>

      <EditorSection
        icon={Zap}
        className="flex-1"
        title={<Label htmlFor="distribution-inactivity-redistribution" className="text-[13px] font-normal">Redistribuição por inatividade</Label>}
        description="Se ninguém atender ou movimentar o lead no prazo, ele segue para outro corretor elegível, na ordem da fila."
        actions={(
          <Switch
            id="distribution-inactivity-redistribution"
            aria-label="Ativar redistribuição por inatividade"
            checked={Boolean(settings.enable_redistribution)}
            onCheckedChange={onEnabledChange}
          />
        )}
      >
          {settings.enable_redistribution && (
            <>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <div className={tile}>
                  <Label htmlFor="distribution-timeout" className={EDITOR_CAPTION_CLASS_NAME}>
                    Prazo sem atendimento
                  </Label>
                  <Input
                    id="distribution-timeout"
                    aria-label="Prazo sem atendimento em minutos"
                    type="number"
                    min={1} max={10080} step={1}
                    value={timeout}
                    onChange={(event) =>
                      onTimeoutChange(
                        Math.min(10080, Math.max(1, Math.trunc(Number(event.target.value)) || 1)),
                      )
                    }
                    className={numberInput}
                  />
                  <p className={EDITOR_HINT_CLASS_NAME}>Minutos</p>
                </div>

                <div className={tile}>
                  <Label htmlFor="distribution-warning" className={EDITOR_CAPTION_CLASS_NAME}>Avisar antes</Label>
                  <Input
                    id="distribution-warning"
                    aria-label="Antecedência do aviso em minutos"
                    type="number"
                    min={0} max={Math.max(0, timeout - 1)} step={1}
                    disabled={warningBlocked}
                    value={queueWarningMinutes(timeout, settings.redistribution_warning_minutes, managedSchedule)}
                    onChange={(event) =>
                      onWarningChange(
                        Math.min(10079, Math.max(0, Math.trunc(Number(event.target.value)) || 0)),
                      )
                    }
                    className={numberInput}
                  />
                  <p className={EDITOR_HINT_CLASS_NAME}>{warningBlocked ? 'Prazos de até 5 minutos não enviam aviso prévio.' : 'Minutos; use 0 para desativar o aviso.'}</p>
                </div>

                <div className={tile}>
                  <Label htmlFor="distribution-attempts" className={EDITOR_CAPTION_CLASS_NAME}>
                    Máximo de tentativas
                  </Label>
                  <Input
                    id="distribution-attempts"
                    aria-label="Máximo de tentativas de redistribuição"
                    type="number"
                    min={0} max={1000} step={1}
                    value={settings.redistribution_max_attempts ?? 10}
                    onChange={(event) =>
                      onMaxAttemptsChange(
                        Math.min(1000, Math.max(0, Math.trunc(Number(event.target.value)) || 0)),
                      )
                    }
                    className={numberInput}
                  />
                  <p className={EDITOR_HINT_CLASS_NAME}>
                    Use 0 para não limitar
                  </p>
                </div>
              </div>
              <p
                role={!managedSchedule && eligibleUserCount !== null && eligibleUserCount < 2 ? "alert" : "status"}
                className={cn(
                  "rounded-[6px] px-3 py-2 text-[11px] leading-4",
                  !managedSchedule && eligibleUserCount !== null && eligibleUserCount < 2
                    ? "bg-destructive/10 text-destructive"
                    : "bg-[var(--app-surface-solid)] text-[var(--app-text-tertiary)]",
                )}
              >
                {eligibleUserCount === null
                  ? "Validado ao salvar. Os participantes preservados serão considerados pelo servidor."
                  : managedSchedule && eligibleUserCount === 0
                  ? "Sem corretores elegíveis, os leads aguardam no bolsão desta fila."
                  : managedSchedule && eligibleUserCount === 1
                  ? "Há um corretor elegível. A fila aguarda uma alternativa, sem repetir a atribuição na mesma janela."
                  : eligibleUserCount < 2
                  ? `Adicione pelo menos dois corretores ativos. Esta fila possui ${eligibleUserCount}.`
                  : `${eligibleUserCount} corretores ativos podem receber a redistribuição.`}{" "}
                Equipes inativas e usuários sem acesso são ignorados.
              </p>
            </>
          )}
      </EditorSection>
    </div>
  );
}
