import { Filter, Plus, X } from "lucide-react";

import type { PropertyPickerProperty } from "@/components/features/properties/PropertyPickerDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EDITOR_HINT_CLASS_NAME, EDITOR_ROW_CLASS_NAME, EDITOR_SECONDARY_BUTTON_CLASS_NAME, EditorSection } from "@/components/shared/forms/EditorSection";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { Tag } from "@/hooks/use-tags";
import type {
  RoundRobinMetaFormOption,
  RoundRobinWhatsAppSessionOption,
} from "@/lib/api/round-robins";
import type { WebhookIntegration } from "@/lib/api/webhooks";
import {
  isDistributionQueueConditionType,
  type DistributionQueueCondition,
  type DistributionQueueConditionType,
} from "@/lib/round-robin/distribution-queue-form";
import { queueIgnoresAvailability } from "@/lib/round-robin/member-context";
import { cn } from "@/lib/utils";

import { DistributionQueueConditionValueEditor } from "@/components/features/round-robin/distribution-queue-editor/DistributionQueueConditionValueEditor";

interface DistributionQueueRulesSectionProps {
  conditions: DistributionQueueCondition[];
  availableConditionTypes: readonly {
    value: DistributionQueueConditionType;
    label: string;
  }[];
  hasWhatsAppMessageCondition: boolean;
  hasValidCriteria: boolean;
  ignoreAvailability: boolean | undefined;
  managedSchedule?: boolean;
  incomingWebhooks: WebhookIntegration[];
  whatsappSessions: RoundRobinWhatsAppSessionOption[];
  activeWhatsAppSessions: RoundRobinWhatsAppSessionOption[];
  campaignWhatsAppSessions: RoundRobinWhatsAppSessionOption[];
  metaForms: RoundRobinMetaFormOption[];
  metaFormsLoading: boolean;
  metaFormsFetching: boolean;
  metaFormsError: boolean;
  queueId?: string;
  tags: Tag[];
  tagsLoading: boolean;
  tagsError: boolean;
  properties: PropertyPickerProperty[];
  hasPropertiesModule: boolean;
  onAddCondition: () => void;
  onUpdateCondition: (
    conditionId: string,
    updates: Partial<DistributionQueueCondition>,
  ) => void;
  onRemoveCondition: (conditionId: string) => void;
  onIgnoreAvailabilityChange: (checked: boolean) => void;
}

export function DistributionQueueRulesSection({
  conditions,
  availableConditionTypes,
  hasWhatsAppMessageCondition,
  hasValidCriteria,
  ignoreAvailability,
  managedSchedule = false,
  incomingWebhooks,
  whatsappSessions,
  activeWhatsAppSessions,
  campaignWhatsAppSessions,
  metaForms,
  metaFormsLoading,
  metaFormsFetching,
  metaFormsError,
  queueId,
  tags,
  tagsLoading,
  tagsError,
  properties,
  hasPropertiesModule,
  onAddCondition,
  onUpdateCondition,
  onRemoveCondition,
  onIgnoreAvailabilityChange,
}: DistributionQueueRulesSectionProps) {
  return (
    <EditorSection
      tourId="distribution-queue-rules"
      icon={Filter}
      title="Critérios de entrada"
      description="O lead entra na fila quando bate em qualquer um deles"
      className="flex-1"
      actions={!hasValidCriteria ? (
        <Badge className="h-5 shrink-0 rounded-full border-0 bg-primary/15 px-2 text-[10px] font-normal text-primary shadow-none hover:bg-primary/15">
          Pendente
        </Badge>
      ) : (
        <Badge
          variant="secondary"
          className="h-5 shrink-0 rounded-full border-0 bg-[var(--app-surface-solid)] px-2 text-[10px] font-normal"
        >
          {conditions.length}
        </Badge>
      )}
    >
        <p className={EDITOR_HINT_CLASS_NAME}>Se mais de uma fila corresponder, prevalecem a prioridade dos critérios e o desempate configurado pelo sistema.</p>
        {conditions.map((condition, index) => (
          <div key={condition.id} className="flex min-w-0 flex-col gap-2">
          {index > 0 && <p aria-hidden="true" className="text-center text-[10px] uppercase tracking-[0.06em] text-[var(--app-text-tertiary)]">ou</p>}
          <div
            className={cn(
              "grid min-w-0 gap-3 rounded-[8px] bg-[var(--app-surface-solid)] p-3 sm:items-start",
              condition.type === "meta_form"
                ? "grid-cols-[minmax(0,1fr)_32px]"
                : "sm:grid-cols-[minmax(170px,210px)_minmax(0,1fr)_32px]",
            )}
          >
            {condition.legacyType ? (
              <div className="text-[12px] font-light"><p>Regra legada: {condition.legacyType}</p><p className="mt-1 text-[11px] text-[var(--app-text-secondary)]">{condition.values.join(", ") || "Critério preservado"}. Esta regra será mantida sem alterações.</p></div>
            ) : <Select
              value={condition.type}
              onValueChange={(value) => {
                if (isDistributionQueueConditionType(value)) {
                  onUpdateCondition(condition.id, {
                    type: value,
                    values: [],
                    sessionId: undefined,
                  });
                }
              }}
            >
              <SelectTrigger
                aria-label="Tipo de critério de entrada"
                className={cn(
                  "h-9 w-full min-w-0 rounded-[6px] border-0 bg-[var(--app-surface-soft)] text-[12px] font-light shadow-none",
                  condition.type === "meta_form" && "max-w-[230px]",
                )}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="max-h-[min(24rem,var(--radix-select-content-available-height))] max-w-[var(--radix-select-content-available-width)]">
                {availableConditionTypes.map((conditionType) => (
                  <SelectItem
                    key={conditionType.value}
                    value={conditionType.value}
                  >
                    {conditionType.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>}
            <div
              className={cn(
                "min-w-0",
                condition.type === "meta_form" && "col-span-2 row-start-2",
              )}
            >
              {!condition.legacyType && <DistributionQueueConditionValueEditor
                condition={condition}
                incomingWebhooks={incomingWebhooks}
                whatsappSessions={whatsappSessions}
                activeWhatsAppSessions={activeWhatsAppSessions}
                campaignWhatsAppSessions={campaignWhatsAppSessions}
                metaForms={metaForms}
                metaFormsLoading={metaFormsLoading}
                metaFormsFetching={metaFormsFetching}
                metaFormsError={metaFormsError}
                queueId={queueId}
                tags={tags}
                tagsLoading={tagsLoading}
                tagsError={tagsError}
                properties={properties}
                hasPropertiesModule={hasPropertiesModule}
                onUpdate={onUpdateCondition}
              />}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Remover regra"
              className={cn(
                "h-8 w-8 justify-self-end rounded-[5px] text-muted-foreground hover:bg-destructive/10 hover:text-destructive sm:justify-self-auto",
                condition.type === "meta_form" &&
                  "col-start-2 row-start-1 justify-self-end",
              )}
              onClick={() => onRemoveCondition(condition.id)}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
          </div>
        ))}
        {hasWhatsAppMessageCondition && !managedSchedule && (
          <div className={cn(EDITOR_ROW_CLASS_NAME, "items-start justify-between gap-4")}>
            <div className="space-y-0.5">
              <Label htmlFor="distribution-ignore-availability" className="text-[12px] font-light">
                Ignorar escala dos corretores
              </Label>
              <p className={EDITOR_HINT_CLASS_NAME}>
                Desativado, o lead é distribuído somente para quem está dentro
                da escala. Ative para permitir distribuição fora dos dias e
                horários configurados.
              </p>
            </div>
            <Switch
              id="distribution-ignore-availability"
              checked={queueIgnoresAvailability(ignoreAvailability)}
              onCheckedChange={onIgnoreAvailabilityChange}
            />
          </div>
        )}
        {!hasValidCriteria && (
          <p className="text-[11px] text-destructive">
            Adicione pelo menos um critério preenchido para salvar a fila.
          </p>
        )}
        <Button
          type="button"
          variant="outline"
          onClick={onAddCondition}
          className={cn(EDITOR_SECONDARY_BUTTON_CLASS_NAME, "gap-2 self-start bg-[var(--app-surface-solid)]")}
        >
          <Plus className="h-3.5 w-3.5" /> Novo critério
        </Button>
    </EditorSection>
  );
}
