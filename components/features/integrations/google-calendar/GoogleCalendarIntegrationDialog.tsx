"use client";

/**
 * Google Agenda pop-up of the integrations page (narrow, settings standard Modelo 2).
 * Connection, Google Tasks authorization and how the sync works. The Agenda screen keeps
 * its own compact card (GoogleCalendarConnect); both use the same hooks.
 */

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";

import { B, B_P, B_SM, ROW, SS, Section, useConfirm } from "@/components/shared/settings-ui/settings-ui";
import { IntegrationDialogShell } from "@/components/features/integrations/integration-dialog/IntegrationDialogShell";
import { INTEGRATION_ICONS } from "@/components/features/integrations/integration-dialog/integration-icons";
import { ICONS, PortalState, WarningRow } from "@/components/features/integrations/portal-dialog/portal-dialog-ui";
import { FEATURES } from "@/config/constants";
import {
  useConnectGoogleCalendar,
  useDisconnectGoogleCalendar,
  useGoogleCalendarStatus,
} from "@/hooks/use-google-calendar";
import { isGoogleCalendarServiceUnavailable } from "@/lib/api/google-calendar";
import { cn } from "@/lib/utils";

/** Same text as the Agenda (schedule/google-sync-presentation); kept here so integrations does not reach into schedule internals. */
const GOOGLE_TASKS_DATE_ONLY_NOTICE = "No Google Tasks aparece apenas a data. Os horários e lembretes continuam no Vimob.";

function InfoRow({ title, sub }: Readonly<{ title: string; sub: string }>) {
  return (
    <div className={ROW}>
      <div className="min-w-0 flex-1">
        <div>{title}</div>
        <p className={SS}>{sub}</p>
      </div>
    </div>
  );
}

/** Shows the result of the Google OAuth callback once (?google_calendar_connected / _error / _warning). */
function useGoogleCalendarCallbackToast(refetch: () => unknown) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const handledRef = useRef(false);

  useEffect(() => {
    if (!pathname.startsWith("/settings") || handledRef.current) return;
    const connected = searchParams.get("google_calendar_connected") === "1";
    const callbackError = searchParams.get("google_calendar_error");
    const callbackWarning = searchParams.get("google_calendar_warning");
    if (!connected && !callbackError && !callbackWarning) return;
    handledRef.current = true;
    if (callbackError) {
      toast.error(`Não foi possível conectar o Google Agenda: ${callbackError.slice(0, 300)}`);
    } else if (callbackWarning) {
      toast.warning(`Google Agenda conectada, mas o envio precisa de atenção: ${callbackWarning.slice(0, 300)}`);
    } else {
      toast.success("Google Agenda conectada.");
    }
    void refetch();
    const cleanParams = new URLSearchParams(searchParams.toString());
    cleanParams.delete("google_calendar_connected");
    cleanParams.delete("google_calendar_error");
    cleanParams.delete("google_calendar_warning");
    const cleanSearch = cleanParams.toString();
    router.replace(`${pathname}${cleanSearch ? `?${cleanSearch}` : ""}`, { scroll: false });
  }, [pathname, refetch, router, searchParams]);
}

export function GoogleCalendarIntegrationDialog({ open, onClose }: Readonly<{ open: boolean; onClose: () => void }>) {
  const integrationEnabled = FEATURES.ENABLE_GOOGLE_CALENDAR_INTEGRATION;
  const { data: statusResponse, error: statusError, isError: statusLoadFailed, isLoading, refetch } = useGoogleCalendarStatus();
  const connectCalendar = useConnectGoogleCalendar();
  const authorizeTasks = useConnectGoogleCalendar({ enableTasks: true });
  const disconnectCalendar = useDisconnectGoogleCalendar();
  const confirm = useConfirm();
  useGoogleCalendarCallbackToast(refetch);

  const connection = statusResponse?.connection ?? null;
  const isConnected = !!connection;
  const canConnect = statusResponse?.can_connect === true;
  const canUseSchedule = statusResponse?.can_use_schedule ?? canConnect;
  const restriction = statusResponse?.connect_restriction;
  const tasksAvailable = statusResponse?.tasks_available ?? (connection?.tasks_authorized !== undefined);
  const connectWithTasks = statusResponse?.tasks_available === true;
  const routingEnabled = connection?.routing_v2 === true;
  const tasksAuthorized = connection?.tasks_authorized === true;
  const pending = connectCalendar.isPending || authorizeTasks.isPending;
  const hasSyncError = canUseSchedule && connection?.sync_status === "error";
  const title = tasksAvailable ? "Google Agenda e Tasks" : "Google Agenda";

  const unavailableText = restriction === "GOOGLE_CALENDAR_PILOT_ONLY"
    ? "Por enquanto a conexão está liberada só para quem está no teste piloto."
    : restriction === "GOOGLE_CALENDAR_CONNECT_DISABLED"
      ? "Novas conexões estão pausadas no momento. Tente mais tarde."
      : "Seu perfil precisa de permissão para usar a Agenda do Vimob. Peça a um administrador.";

  const connect = () => {
    if (connectWithTasks) authorizeTasks.mutate();
    else connectCalendar.mutate();
  };

  const disconnect = () => {
    if (!connection) return;
    confirm.ask({
      title: `Desconectar ${routingEnabled ? "Google Agenda e Tasks" : "Google Agenda"}?`,
      text: "O que já foi enviado continua no Google. Depois disso, mudanças e exclusões no Vimob não vão mais para essa conta.",
      action: "Desconectar",
      run: () => disconnectCalendar.mutate(connection.id),
    });
  };

  const badge = !integrationEnabled
    ? { tone: "g" as const, text: "Desativado" }
    : isLoading || statusLoadFailed
      ? null
      : !isConnected
        ? { tone: "g" as const, text: "Não conectado" }
        : !canUseSchedule
          ? { tone: "o" as const, text: "Sem permissão" }
          : hasSyncError
            ? { tone: "o" as const, text: "Erro no envio" }
            : { tone: "ok" as const, text: "Conectado" };

  return (
    <IntegrationDialogShell
      open={open}
      onClose={onClose}
      tourId="google-calendar-integration-dialog"
      idPrefix="gcal"
      icon={INTEGRATION_ICONS.calendar}
      title={title}
      subtitle="Envia os compromissos do Vimob para a sua agenda do Google."
      size="narrow"
      badge={badge}
    >
      {!integrationEnabled ? (
        <PortalState icon={INTEGRATION_ICONS.calendar} title="Integração desativada" text="A conexão com o Google Agenda está desligada no momento." />
      ) : isLoading ? (
        <PortalState icon={INTEGRATION_ICONS.calendar} title="Verificando a conexão…" text="Só um instante." />
      ) : statusLoadFailed ? (
        <PortalState
          icon={INTEGRATION_ICONS.calendar}
          title={isGoogleCalendarServiceUnavailable(statusError) ? "Serviço do Google indisponível" : "Não foi possível verificar a conexão"}
          text="Nada foi alterado. Tente de novo em alguns instantes."
          action={<button type="button" className={B} onClick={() => void refetch()}>Tentar de novo</button>}
        />
      ) : (
        <>
          <Section
            icon={ICONS.link}
            title="Conexão"
            sub="Cada pessoa conecta a própria conta Google."
            actions={isConnected ? (
              <button type="button" className={B_SM} disabled={disconnectCalendar.isPending || pending} onClick={disconnect}>
                {disconnectCalendar.isPending ? "Desconectando…" : "Desconectar"}
              </button>
            ) : null}
          >
            {isConnected ? (
              <>
                <div className={ROW}>
                  <div className="min-w-0 flex-1">
                    <div className="truncate">{connection.account_email || "Conta conectada"}</div>
                    <p className={SS}>Agenda: {connection.calendar_summary || "Agenda principal"}</p>
                  </div>
                </div>
                {!canUseSchedule ? <WarningRow title="Sem permissão para a Agenda" sub={unavailableText} /> : null}
                {hasSyncError ? (
                  <WarningRow
                    title="O envio ao Google deu erro"
                    sub={connection.last_error || "Reconecte a conta para voltar a enviar os compromissos."}
                  />
                ) : null}
                {hasSyncError && canConnect ? (
                  <div className="flex gap-[6px] [&>*]:flex-1">
                    <button type="button" className={B} onClick={() => void refetch()}>Atualizar status</button>
                    <button type="button" className={B_P} disabled={pending} onClick={connect}>{pending ? "Conectando…" : "Reconectar Google"}</button>
                  </div>
                ) : null}
              </>
            ) : (
              <>
                {canConnect ? (
                  <p className={SS}>
                    {connectWithTasks
                      ? "Uma autorização só: reuniões e visitas vão para o Google Agenda e as demais atividades para o Google Tasks."
                      : "Você vai entrar na sua conta Google e autorizar o Vimob a criar os compromissos."}{" "}
                    <Link href="/politica-de-privacidade" target="_blank" rel="noopener noreferrer" className="underline">Política de privacidade</Link>
                  </p>
                ) : (
                  <WarningRow title="Conexão indisponível para você" sub={unavailableText} />
                )}
                <button type="button" className={cn(B_P, "w-full")} disabled={!canConnect || pending} onClick={connect}>
                  {pending ? "Abrindo o Google…" : connectWithTasks ? "Conectar Google Agenda e Tasks" : "Conectar Google Agenda"}
                </button>
              </>
            )}
          </Section>

          {isConnected && tasksAvailable && !(tasksAuthorized && routingEnabled) ? (
            <Section icon={ICONS.steps} title="Google Tasks" sub={GOOGLE_TASKS_DATE_ONLY_NOTICE}>
              <div className={ROW}>
                <div className="min-w-0 flex-1">
                  <div>{tasksAuthorized ? "Tasks autorizado" : "Tasks ainda não autorizado"}</div>
                  <p className={SS}>
                    {tasksAuthorized
                      ? "O envio separado das atividades ainda não foi ligado."
                      : "Tarefas, ligações, mensagens e e-mails vão para uma lista do Tasks depois de autorizar."}
                  </p>
                </div>
                {!tasksAuthorized ? (
                  <button type="button" className={B_SM} disabled={!canConnect || !canUseSchedule || pending || disconnectCalendar.isPending} onClick={() => authorizeTasks.mutate()}>
                    {authorizeTasks.isPending ? "Abrindo…" : "Autorizar"}
                  </button>
                ) : null}
              </div>
            </Section>
          ) : null}

          <Section icon={INTEGRATION_ICONS.book} title="Como funciona" sub="O envio é do Vimob para o Google, não o contrário.">
            <div className="flex flex-col gap-[6px]">
              <InfoRow
                title={tasksAvailable ? "Reuniões e visitas vão para o Google Agenda" : "Compromissos vão para o Google Agenda"}
                sub={tasksAvailable ? "As outras atividades vão para o Google Tasks, depois da autorização." : "Tudo o que você cria ou muda na Agenda do Vimob."}
              />
              <InfoRow title="Excluir no Vimob apaga a cópia no Google" sub="Mudanças feitas direto no Google não voltam para o Vimob e podem ser trocadas na próxima edição." />
              <InfoRow title="A autorização fica salva" sub="Só pedimos de novo se for preciso reconectar a conta." />
            </div>
          </Section>
        </>
      )}
      {confirm.dialog}
    </IntegrationDialogShell>
  );
}
