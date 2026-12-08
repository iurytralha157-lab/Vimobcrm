import { useId } from "react";
import { Funnel, IdCard } from "lucide-react";

import { EDITOR_FIELD_LABEL_CLASS_NAME, EDITOR_HINT_CLASS_NAME, EDITOR_INPUT_CLASS_NAME, EditorSection } from "@/components/shared/forms/EditorSection";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  isDistributionQueueStrategy,
  type DistributionQueueStrategy,
} from "@/lib/round-robin/distribution-queue-form";
import { cn } from "@/lib/utils";
import { DISTRIBUTION_QUEUE_NAME_ERROR, isValidDistributionQueueName } from "@/lib/round-robin/queue-name";

interface PipelineOption {
  id: string;
  name: string;
  is_active?: boolean | null;
  deleted_at?: string | null;
}

interface StageOption {
  id: string;
  name: string;
  color?: string | null;
  is_active?: boolean | null;
  deleted_at?: string | null;
  pipeline_id?: string | null;
}

const selectViewportClassName =
  "max-h-[min(24rem,var(--radix-select-content-available-height))] max-w-[var(--radix-select-content-available-width)] [&_[role=option]>span:last-child]:min-w-0 [&_[role=option]>span:last-child]:break-words";

interface DistributionQueueBasicSectionProps {
  name: string;
  strategy: DistributionQueueStrategy;
  targetPipelineId: string;
  targetStageId: string;
  pipelines: PipelineOption[];
  stages: StageOption[];
  onNameChange: (name: string) => void;
  onStrategyChange: (strategy: DistributionQueueStrategy) => void;
  onPipelineChange: (pipelineId: string) => void;
  onStageChange: (stageId: string) => void;
}

export function DistributionQueueBasicSection({
  name,
  strategy,
  targetPipelineId,
  targetStageId,
  pipelines,
  stages,
  onNameChange,
  onStrategyChange,
  onPipelineChange,
  onStageChange,
}: DistributionQueueBasicSectionProps) {
  const fieldId = useId();
  const nameInvalid = name.length > 0 && !isValidDistributionQueueName(name);
  const activePipelines = pipelines.filter((pipeline) => pipeline.is_active !== false && !pipeline.deleted_at);
  const activeStages = stages.filter((stage) => stage.is_active !== false && !stage.deleted_at && (!stage.pipeline_id || stage.pipeline_id === targetPipelineId));
  const currentPipeline = pipelines.find((pipeline) => pipeline.id === targetPipelineId);
  const currentStage = stages.find((stage) => stage.id === targetStageId);
  const pipelineUnavailable = Boolean(targetPipelineId) && !activePipelines.some((pipeline) => pipeline.id === targetPipelineId);
  const stageUnavailable = Boolean(targetStageId) && !activeStages.some((stage) => stage.id === targetStageId);
  const selectClassName = cn(EDITOR_INPUT_CLASS_NAME, "w-full");
  return (
    <div data-tour="distribution-queue-basic" className="flex min-w-0 flex-col gap-3.5">
      <EditorSection icon={IdCard} title="Nome e estratégia" description="Como a fila aparece na Gestão e como ela escolhe quem recebe">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1.5">
          <Label htmlFor={`${fieldId}-name`} className={EDITOR_FIELD_LABEL_CLASS_NAME}>Nome da fila *</Label>
          <Input
            id={`${fieldId}-name`}
            placeholder="Ex: Leads Facebook"
            value={name}
            aria-invalid={nameInvalid || undefined}
            aria-describedby={nameInvalid ? `${fieldId}-name-error` : undefined}
            onChange={(event) => onNameChange(event.target.value)}
            className={EDITOR_INPUT_CLASS_NAME}
          />
          {nameInvalid && <p id={`${fieldId}-name-error`} role="alert" className="text-[11px] text-destructive">{DISTRIBUTION_QUEUE_NAME_ERROR}</p>}
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <Label htmlFor={`${fieldId}-strategy`} className={EDITOR_FIELD_LABEL_CLASS_NAME}>Estrategia</Label>
          <Select
            value={strategy}
            onValueChange={(value) => {
              if (isDistributionQueueStrategy(value)) {
                onStrategyChange(value);
              }
            }}
          >
            <SelectTrigger id={`${fieldId}-strategy`} className={selectClassName}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent className={selectViewportClassName}>
              <SelectItem value="simple">Sequencial</SelectItem>
              <SelectItem value="weighted">Ponderada</SelectItem>
            </SelectContent>
          </Select>
        </div>
        </div>
        <p className={EDITOR_HINT_CLASS_NAME}>
          {strategy === "weighted"
            ? "Cada participante recebe conforme o peso. Peso 2 recebe o dobro de quem tem peso 1."
            : "Um lead para cada participante, na ordem da lista, e volta para o primeiro."}
        </p>
      </EditorSection>

      <EditorSection icon={Funnel} title="Destino" description="Funil e etapa em que o lead entra">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor={`${fieldId}-pipeline`} className={EDITOR_FIELD_LABEL_CLASS_NAME}>Pipeline de destino *</Label>
            <Select
              value={targetPipelineId || ""}
              onValueChange={onPipelineChange}
            >
              <SelectTrigger
                id={`${fieldId}-pipeline`}
                aria-invalid={pipelineUnavailable || !targetPipelineId}
                aria-describedby={pipelineUnavailable ? `${fieldId}-pipeline-status` : undefined}
                className={cn(selectClassName, !targetPipelineId && "ring-1 ring-primary/40")}
              >
                <SelectValue placeholder="Selecione um pipeline..." />
              </SelectTrigger>
              <SelectContent className={selectViewportClassName}>
                {pipelineUnavailable && (
                  <SelectItem value={targetPipelineId} disabled>
                    {currentPipeline?.name || "Pipeline selecionado"} (indisponível)
                  </SelectItem>
                )}
                {activePipelines.map((pipeline) => (
                  <SelectItem key={pipeline.id} value={pipeline.id}>
                    {pipeline.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {pipelineUnavailable && <p id={`${fieldId}-pipeline-status`} role="status" className={EDITOR_HINT_CLASS_NAME}>O pipeline selecionado está inativo ou indisponível nos dados carregados. O destino atual foi preservado; escolha um pipeline ativo para alterá-lo.</p>}
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor={`${fieldId}-stage`} className={EDITOR_FIELD_LABEL_CLASS_NAME}>Estagio inicial *</Label>
            <Select
              value={targetStageId || ""}
              onValueChange={onStageChange}
              disabled={!targetPipelineId || pipelineUnavailable}
            >
              <SelectTrigger id={`${fieldId}-stage`} aria-invalid={stageUnavailable} aria-describedby={stageUnavailable ? `${fieldId}-stage-status` : undefined} className={selectClassName}>
                <SelectValue placeholder="Selecione um estágio..." />
              </SelectTrigger>
              <SelectContent className={selectViewportClassName}>
                {stageUnavailable && (
                  <SelectItem value={targetStageId} disabled>
                    {currentStage?.name || "Estágio selecionado"} (indisponível)
                  </SelectItem>
                )}
                {activeStages.map((stage) => (
                  <SelectItem key={stage.id} value={stage.id}>
                    <div className="flex min-w-0 items-center gap-2">
                      <div
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: stage.color ?? undefined }}
                      />
                      {stage.name}
                    </div>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {stageUnavailable && <p id={`${fieldId}-stage-status`} role="status" className={EDITOR_HINT_CLASS_NAME}>O estágio selecionado está inativo ou indisponível nos dados carregados. A referência atual foi preservada; escolha um estágio ativo para alterá-la.</p>}
          </div>
        </div>
      </EditorSection>

    </div>
  );
}
