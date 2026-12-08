import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAutomations, TRIGGER_TYPE_LABELS, TriggerType } from "@/hooks/use-automations";
import { automationsAPI } from "@/lib/api/automations";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { Clock, GitBranch, Loader2, MessageSquare, Play, Tag, UserPlus, Zap } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { useOrganizationModules } from "@/hooks/use-organization-modules";
import { useUserPermissions } from "@/hooks/use-user-permissions";
import { getErrorObjectMessage as getErrorMessage } from "@/lib/api/vimob-error";
import { useWhatsAppMutationIntent } from "@/hooks/integrations/whatsapp/use-whatsapp-mutation-intent";
import { useWhatsAppQueryScope } from "@/hooks/use-whatsapp-query-scope";

interface StartAutomationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  leadId: string;
  conversationId?: string;
  contactName?: string;
}

const getTriggerIcon = (type: TriggerType) => {
  switch (type) {
    case "message_received":
      return MessageSquare;
    case "scheduled":
      return Clock;
    case "lead_stage_changed":
      return GitBranch;
    case "tag_added":
      return Tag;
    case "lead_created":
      return UserPlus;
    case "manual":
      return Play;
    default:
      return Zap;
  }
};

export function StartAutomationDialog(props: StartAutomationDialogProps) {
  const scope = useWhatsAppQueryScope();
  const { profile } = useAuth();
  const { hasPermission } = useUserPermissions();
  const { hasModule } = useOrganizationModules();
  // Changing the card, actor or permission scope also cancels a pending start.
  return props.open ? <StartAutomationDialogContent key={JSON.stringify([
    scope.organizationId, scope.userId, scope.accessScope, profile?.organization_id,
    hasPermission("automations_manage"), hasModule("automations"), props.leadId, props.conversationId,
  ])} {...props} /> : null;
}

function StartAutomationDialogContent({
  open,
  onOpenChange,
  leadId,
  conversationId,
  contactName,
}: StartAutomationDialogProps) {
  const { hasPermission, isLoading: permissionsLoading } = useUserPermissions();
  const { hasModule, isLoading: modulesLoading } = useOrganizationModules();
  const { profile, activeOrganization } = useAuth();
  const organizationId = activeOrganization.organizationId;
  const canStartAutomations = Boolean(organizationId && profile?.organization_id === organizationId)
    && hasModule("automations") && hasPermission("automations_manage");
  const permissionLoading = permissionsLoading || modulesLoading;
  const { data: automations, isLoading, error, refetch } = useAutomations(open && canStartAutomations);
  const { capture } = useWhatsAppMutationIntent();
  const queryClient = useQueryClient();
  const [starting, setStarting] = useState<string | null>(null);

  const activeAutomations = automations?.filter((automation) => automation.is_active) || [];

  const handleStart = async (automationId: string, automationName: string) => {
    if (!organizationId || !canStartAutomations) return;
    const intent = capture();
    setStarting(automationId);

    try {
      intent.assertCurrent();
      const result = await intent.run((transport) => automationsAPI.startAutomation(
        automationId,
        { leadId, conversationId },
        organizationId,
        transport,
      ));
      intent.assertCurrent();

      await queryClient.invalidateQueries({ queryKey: ["automation-executions"] });
      intent.assertCurrent();

      if (result.status === 'completed') {
        toast.success(`Automação "${automationName}" concluída.`);
      } else if (result.status === 'waiting') {
        toast.success(`Automação "${automationName}" iniciada e aguardando a próxima etapa.`);
      } else if (result.status === 'cancelled' || result.status === 'canceled') {
        toast.warning(`A execução de "${automationName}" foi cancelada.`);
      } else if (result.status === 'queued' && result.dispatchPending) {
        toast.info("Automação recebida e adicionada à fila segura de processamento.");
      } else if (result.status === 'queued') {
        toast.info(`Automação "${automationName}" foi enfileirada.`);
      } else {
        toast.success(`Automação "${automationName}" iniciada!`);
      }

      onOpenChange(false);
    } catch (err: unknown) {
      if (intent.isCurrent()) toast.error("Erro ao iniciar automação: " + getErrorMessage(err));
    } finally {
      if (intent.isCurrent()) setStarting(null);
      intent.release();
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-[8px] border-0 bg-[var(--app-surface-solid)] shadow-none sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Zap className="h-5 w-5 text-primary" />
            Iniciar automação
          </DialogTitle>
          <DialogDescription>
            {contactName
              ? `Selecione uma automação para iniciar para ${contactName}`
              : "Selecione uma automação para iniciar para este contato"}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2 max-h-[400px] overflow-y-auto">
          {permissionLoading ? (
            <div className="flex items-center justify-center py-8" role="status">
              <Loader2 className="h-6 w-6 animate-spin motion-reduce:animate-none text-muted-foreground" />
            </div>
          ) : !canStartAutomations ? (
            <div className="py-8 text-center" role="alert">
              <p className="text-[13px] font-normal">Você não possui permissão para iniciar automações.</p>
            </div>
          ) : isLoading ? (
            <div className="flex items-center justify-center py-8" role="status" aria-live="polite">
              <Loader2 className="h-6 w-6 animate-spin motion-reduce:animate-none text-muted-foreground" />
            </div>
          ) : error ? (
            <div className="py-8 text-center" role="alert">
              <p className="text-[13px] font-normal">Não foi possível carregar as automações.</p>
              <p className="mt-1 text-xs text-muted-foreground">{getErrorMessage(error)}</p>
              <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => void refetch()}>
                Tentar novamente
              </Button>
            </div>
          ) : activeAutomations.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <Zap className="h-8 w-8 mx-auto mb-2 opacity-50" />
              <p className="text-sm">Nenhuma automação ativa encontrada</p>
              <p className="text-xs mt-1">Crie automações na página de Automações</p>
            </div>
          ) : (
            activeAutomations.map((automation) => {
              const Icon = getTriggerIcon(automation.trigger_type as TriggerType);
              const isStarting = starting === automation.id;

              return (
                <button
                  key={automation.id}
                  type="button"
                  onClick={() => handleStart(automation.id, automation.name)}
                  disabled={!!starting}
                className="flex w-full items-center gap-3 rounded-[8px] border border-[var(--app-border)] p-3 text-left transition-colors hover:bg-[var(--app-surface-hover)] disabled:opacity-50"
                >
                  <div className="shrink-0 rounded-[6px] bg-primary/15 p-2.5">
                    <Icon className="h-5 w-5 text-primary" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-[13px] font-normal truncate">{automation.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {TRIGGER_TYPE_LABELS[automation.trigger_type as TriggerType] || automation.trigger_type}
                    </p>
                  </div>
                  {isStarting ? (
                    <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none text-primary shrink-0" />
                  ) : (
                    <Play className="h-4 w-4 text-muted-foreground shrink-0" />
                  )}
                </button>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
