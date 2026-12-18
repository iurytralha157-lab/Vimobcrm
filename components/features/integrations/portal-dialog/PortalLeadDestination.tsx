"use client";

import Link from "next/link";

import { Field, ROW, SELECT, SS, Section, Seg, grid } from "@/components/shared/settings-ui/settings-ui";
import { usePipelines, useStages } from "@/hooks/use-stages";
import { useUsers } from "@/hooks/use-users";
import { ICONS } from "./portal-dialog-ui";

export type LeadDestination = {
  pipelineId: string;
  stageId: string;
  /**
   * "filas": the distribution queues decide (each queue can filter by portal
   * and by sale or rent, and sets the pipeline). "fixo": always the same
   * broker, in the chosen pipeline.
   */
  mode: "filas" | "fixo";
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
    mode: integration?.default_assigned_user_id ? "fixo" : "filas",
    assignedUserId: integration?.default_assigned_user_id || "",
  };
}

/**
 * API fields. "filas" sends no pipeline, stage or queue, so the queues decide
 * everything (a queue of any pipeline can take the lead through its portal
 * condition). Only "fixo" keeps a pipeline, a stage and the broker.
 */
export function leadDestinationInput(destination: LeadDestination) {
  const fixed = destination.mode === "fixo";
  return {
    defaultPipelineId: fixed ? destination.pipelineId || null : null,
    defaultStageId: fixed && destination.pipelineId ? destination.stageId || null : null,
    defaultRoundRobinId: null,
    defaultAssignedUserId: fixed ? destination.assignedUserId || null : null,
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
  const fixed = value.mode === "fixo";

  return (
    <div id={domId} className="scroll-mt-2">
      <Section icon={ICONS.funnel} title="Destino dos leads" sub={sub}>
        <div className="flex min-w-0 flex-col gap-[5px]">
          <span className="!text-[11px] text-[#5c5c5c] dark:text-[var(--app-text-secondary)]">Quem recebe</span>
          <Seg
            label="Quem recebe"
            value={value.mode}
            disabled={disabled}
            options={[["filas", "Filas de distribuição"], ["fixo", "Corretor fixo"]]}
            onChange={(mode) => onChange({ ...value, mode })}
          />
        </div>
        {fixed ? (
          <>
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
            <Field label="Corretor">
              {(id) => (
                <select id={id} className={SELECT} disabled={disabled} value={value.assignedUserId}
                  onChange={(event) => onChange({ ...value, assignedUserId: event.target.value })}>
                  <option value="">Escolha um corretor</option>
                  {users.filter((user) => user.is_active).map((user) => (
                    <option key={user.id} value={user.id}>{user.name}</option>
                  ))}
                </select>
              )}
            </Field>
          </>
        ) : (
          <div className={ROW}>
            <p className={SS}>
              Cada fila escolhe os leads deste portal e se quer venda, locação ou todos. O funil e a etapa saem da fila.
              Configure em{" "}
              <Link href="/crm/management?tab=distribution" className="text-primary underline-offset-2 hover:underline">
                Gestão › Distribuição
              </Link>
              , na condição &quot;Portal imobiliário&quot;. Lead que não combina com nenhuma fila vai para a distribuição padrão do funil principal.
            </p>
          </div>
        )}
      </Section>
    </div>
  );
}
