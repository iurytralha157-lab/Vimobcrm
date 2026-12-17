"use client";

import { Field, SELECT, Section, Seg, grid } from "@/components/shared/settings-ui/settings-ui";
import { usePipelines, useStages } from "@/hooks/use-stages";
import { useRoundRobins } from "@/hooks/use-round-robins";
import { useUsers } from "@/hooks/use-users";
import { ICONS } from "./portal-dialog-ui";

export type LeadDestination = {
  pipelineId: string;
  stageId: string;
  /** "roleta" sends to a distribution queue; "fixo" always to the same broker. */
  mode: "roleta" | "fixo";
  roundRobinId: string;
  assignedUserId: string;
};

export function leadDestinationFrom(integration?: {
  default_pipeline_id?: string | null;
  default_stage_id?: string | null;
  default_assigned_user_id?: string | null;
  default_round_robin_id?: string | null;
} | null): LeadDestination {
  return {
    pipelineId: integration?.default_pipeline_id || "",
    stageId: integration?.default_stage_id || "",
    mode: integration?.default_assigned_user_id ? "fixo" : "roleta",
    roundRobinId: integration?.default_round_robin_id || "",
    assignedUserId: integration?.default_assigned_user_id || "",
  };
}

/** API fields: only the chosen mode keeps its id, so a lead never has two destinations. */
export function leadDestinationInput(destination: LeadDestination) {
  return {
    defaultPipelineId: destination.pipelineId || null,
    defaultStageId: destination.pipelineId ? destination.stageId || null : null,
    defaultRoundRobinId: destination.mode === "roleta" ? destination.roundRobinId || null : null,
    defaultAssignedUserId: destination.mode === "fixo" ? destination.assignedUserId || null : null,
  };
}

export function PortalLeadDestination({
  domId,
  sub,
  value,
  onChange,
  disabled,
}: Readonly<{
  domId: string;
  sub: string;
  value: LeadDestination;
  onChange: (next: LeadDestination) => void;
  disabled?: boolean;
}>) {
  const { data: pipelines = [] } = usePipelines();
  const { data: stages = [] } = useStages(value.pipelineId || undefined);
  const { data: users = [] } = useUsers();
  const { data: roundRobins = [] } = useRoundRobins();
  const roleta = value.mode === "roleta";

  return (
    <div id={domId} className="scroll-mt-2">
      <Section icon={ICONS.funnel} title="Destino dos leads" sub={sub}>
        <div style={grid(240)}>
          <Field label="Funil">
            {(id) => (
              <select id={id} className={SELECT} disabled={disabled} value={value.pipelineId}
                onChange={(event) => onChange({ ...value, pipelineId: event.target.value, stageId: "" })}>
                <option value="">Funil padrão da conta</option>
                {pipelines.filter((pipeline) => pipeline.is_active !== false).map((pipeline) => (
                  <option key={pipeline.id} value={pipeline.id}>{pipeline.name}</option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Etapa de entrada">
            {(id) => (
              <select id={id} className={SELECT} disabled={disabled || !value.pipelineId} value={value.stageId}
                onChange={(event) => onChange({ ...value, stageId: event.target.value })}>
                <option value="">Primeira etapa do funil</option>
                {stages.filter((stage) => stage.is_active !== false).map((stage) => (
                  <option key={stage.id} value={stage.id}>{stage.name}</option>
                ))}
              </select>
            )}
          </Field>
        </div>
        <div className="flex min-w-0 flex-col gap-[5px]">
          <span className="!text-[11px] text-[#5c5c5c] dark:text-[var(--app-text-secondary)]">Quem recebe</span>
          <Seg
            label="Quem recebe"
            value={value.mode}
            disabled={disabled}
            options={[["roleta", "Roleta de distribuição"], ["fixo", "Corretor fixo"]]}
            onChange={(mode) => onChange({ ...value, mode })}
          />
        </div>
        <Field label={roleta ? "Roleta" : "Corretor"}>
          {(id) => roleta ? (
            <select id={id} className={SELECT} disabled={disabled} value={value.roundRobinId}
              onChange={(event) => onChange({ ...value, roundRobinId: event.target.value })}>
              <option value="">Distribuição padrão do funil</option>
              {roundRobins.filter((roundRobin) => roundRobin.is_active !== false).map((roundRobin) => (
                <option key={roundRobin.id} value={roundRobin.id}>{roundRobin.name}</option>
              ))}
            </select>
          ) : (
            <select id={id} className={SELECT} disabled={disabled} value={value.assignedUserId}
              onChange={(event) => onChange({ ...value, assignedUserId: event.target.value })}>
              <option value="">Escolha um corretor</option>
              {users.filter((user) => user.is_active).map((user) => (
                <option key={user.id} value={user.id}>{user.name}</option>
              ))}
            </select>
          )}
        </Field>
      </Section>
    </div>
  );
}
