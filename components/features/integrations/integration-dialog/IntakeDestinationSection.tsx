"use client";

/**
 * "Destino dos leads" for the generic webhook and for each API key: the funnel
 * and column where the lead enters, and who receives it (the distribution
 * queues of that funnel, or always the same broker). Same look as the portal
 * pop-ups' destination block.
 */

import Link from "next/link";

import { Field, ROW, SELECT, SS, Section, Seg, grid } from "@/components/shared/settings-ui/settings-ui";
import { usePipelines, useStages } from "@/hooks/use-stages";
import { useUsers } from "@/hooks/use-users";
import { INTEGRATION_ICONS } from "./integration-icons";

export type IntakeDestination = {
  /** "filas": the queues of the funnel decide. "fixo": always the same broker. */
  mode: "filas" | "fixo";
  pipelineId: string;
  stageId: string;
  userId: string;
};

export const EMPTY_INTAKE_DESTINATION: IntakeDestination = { mode: "filas", pipelineId: "", stageId: "", userId: "" };

export function intakeDestinationFrom(value?: {
  pipelineId?: string | null;
  stageId?: string | null;
  userId?: string | null;
} | null): IntakeDestination {
  return {
    mode: value?.userId ? "fixo" : "filas",
    pipelineId: value?.pipelineId || "",
    stageId: value?.pipelineId ? value?.stageId || "" : "",
    userId: value?.userId || "",
  };
}

/** What goes to the API: empty strings clear a value (back to the default). */
export function intakeDestinationPayload(destination: IntakeDestination) {
  return {
    pipelineId: destination.pipelineId,
    stageId: destination.pipelineId ? destination.stageId : "",
    userId: destination.mode === "fixo" ? destination.userId : "",
  };
}

export function intakeDestinationError(destination: IntakeDestination) {
  return destination.mode === "fixo" && !destination.userId ? "Escolha o corretor que recebe os leads." : null;
}

export function sameIntakeDestination(first: IntakeDestination, second: IntakeDestination) {
  const a = intakeDestinationPayload(first);
  const b = intakeDestinationPayload(second);
  return a.pipelineId === b.pipelineId && a.stageId === b.stageId && a.userId === b.userId;
}

export function IntakeDestinationSection({
  value,
  onChange,
  disabled,
  sub = "Em qual funil e coluna o lead entra e quem recebe",
}: Readonly<{
  value: IntakeDestination;
  onChange: (next: IntakeDestination) => void;
  disabled?: boolean;
  sub?: string;
}>) {
  const { data: pipelines = [] } = usePipelines();
  const { data: stages = [] } = useStages(value.pipelineId || undefined);
  const { data: users = [] } = useUsers();
  const fixed = value.mode === "fixo";

  return (
    <Section icon={INTEGRATION_ICONS.list} title="Destino dos leads" sub={sub}>
      <div style={grid(220)}>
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
        <Field label="Coluna de entrada">
          {(id) => (
            <select id={id} className={SELECT} disabled={disabled || !value.pipelineId} value={value.stageId}
              onChange={(event) => onChange({ ...value, stageId: event.target.value })}>
              <option value="">Primeira coluna do funil</option>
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
          options={[["filas", "Filas de distribuição"], ["fixo", "Corretor fixo"]]}
          onChange={(mode) => onChange({ ...value, mode, userId: mode === "filas" ? "" : value.userId })}
        />
      </div>
      {fixed ? (
        <Field label="Corretor" required help="Todo lead vai direto para esta pessoa, sem passar pelas filas.">
          {(id) => (
            <select id={id} className={SELECT} disabled={disabled} value={value.userId}
              onChange={(event) => onChange({ ...value, userId: event.target.value })}>
              <option value="">Escolha um corretor</option>
              {users.filter((user) => user.is_active).map((user) => (
                <option key={user.id} value={user.id}>{user.name}</option>
              ))}
            </select>
          )}
        </Field>
      ) : (
        <div className={ROW}>
          <p className={SS}>
            As filas do funil escolhido decidem o corretor. Uma fila pode filtrar por venda ou locação com a condição
            &quot;Portal imobiliário&quot;, opção &quot;Webhook e API&quot;. Configure em{" "}
            <Link href="/crm/management?tab=distribution" className="text-primary underline-offset-2 hover:underline">
              Gestão › Distribuição
            </Link>
            .
          </p>
        </div>
      )}
    </Section>
  );
}
