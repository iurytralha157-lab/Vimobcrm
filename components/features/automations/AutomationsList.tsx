import { useState, useRef, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { useStageAutomations, useDeleteStageAutomation, useToggleStageAutomation, AUTOMATION_TYPE_LABELS, DEAL_STATUS_LABELS, StageAutomation, isInactivityAutomationType, managedInactivityAlert, type DeleteAutomationData } from "@/hooks/use-stage-automations";
import { useOrganizationUsers } from "@/hooks/use-users";
import { Pencil, Trash2, Zap, Clock, Bell, User, Trophy, XCircle, Circle, Loader2, ArrowRight, Shuffle } from "lucide-react";
import { getStructuredErrorMessage } from '@/lib/api/vimob-error';
import { useStageInactivityAutomation } from '@/hooks/use-stage-inactivity-automation';

interface AutomationsListProps {
  stageId: string;
  pipelineId?: string;
  canEdit?: boolean;
  canManageDistribution?: boolean;
  onEdit?: (automation: StageAutomation) => void;
  onSavingChange?: (saving: boolean) => void;
  /** Column names of the pipeline, to describe move rules. */
  stageNames?: Readonly<Record<string, string>>;
  distributionNames?: Readonly<Record<string, string>>;
  /** The managed inactivity alert is edited in Regras da etapa instead. */
  hideManagedAlert?: boolean;
}

export function AutomationsList(props: AutomationsListProps) {
  const inactivityMutation = useStageInactivityAutomation(props.stageId);
  return <AutomationsListEditor key={`${inactivityMutation.scopeKey}:${props.stageId}`} {...props} inactivityMutation={inactivityMutation} />;
}

function AutomationsListEditor({
  stageId, canEdit = false, canManageDistribution = false, onEdit, onSavingChange, inactivityMutation,
  stageNames, distributionNames, hideManagedAlert = false,
}: AutomationsListProps & { inactivityMutation: ReturnType<typeof useStageInactivityAutomation> }) {
  const query = useStageAutomations(stageId);
  const { isLoading } = query;
  const managedAlert = hideManagedAlert ? managedInactivityAlert(query.data) : null;
  const automations = managedAlert ? query.data?.filter((item) => item.id !== managedAlert.id) : query.data;
  const { data: users } = useOrganizationUsers();
  const deleteAutomation = useDeleteStageAutomation();
  const toggleAutomation = useToggleStageAutomation();
  const [deletingAutomation, setDeletingAutomation] = useState<DeleteAutomationData | null>(null);
  const deletion = useRef<DeleteAutomationData | null>(null);
  const [deleteConflict, setDeleteConflict] = useState(false);
  const [pendingAutomationId, setPendingAutomationId] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const mutationInFlight = useRef(false);
  const mounted = useRef(true);
  const [needsVersionRefresh, setNeedsVersionRefresh] = useState(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const isSaving = pendingAutomationId !== null;
  useEffect(() => { onSavingChange?.(isSaving); }, [isSaving, onSavingChange]);
  const canEditAutomation = (automation: StageAutomation) =>
    canEdit && (automation.automation_type !== 'redistribute_on_inactivity' || canManageDistribution);

  const runMutation = async (id: string, action: () => Promise<unknown>, afterSuccess?: () => void) => {
    if (mutationInFlight.current) return;
    mutationInFlight.current = true;
    onSavingChange?.(true);
    setPendingAutomationId(id);
    setMutationError(null);
    try {
      await action();
      if (!mounted.current) return;
      afterSuccess?.();
      await query.refetch();
    } catch (error) {
      if (!mounted.current) return;
      if (typeof error === 'object' && error !== null && 'status' in error && error.status === 409) setNeedsVersionRefresh(true);
      setMutationError(typeof error === 'object' && error !== null && 'code' in error && error.code === 'stage_automation_changed'
        ? deletingAutomation
          ? 'Esta automação foi atualizada em outra sessão. Feche esta confirmação, atualize a lista e confira antes de excluir.'
          : 'Esta automação foi atualizada em outra sessão. Carregue a versão atual e confira antes de ativar ou desativar.'
        : getStructuredErrorMessage(error) || 'Não foi possível atualizar a automação. Tente novamente.');
      if (deletingAutomation && typeof error === 'object' && error !== null && 'status' in error && error.status === 409) {
        deleteAutomation.discard(deletingAutomation);
        setDeleteConflict(true);
      }
    } finally {
      if (mounted.current) {
        mutationInFlight.current = false;
        setPendingAutomationId(null);
        onSavingChange?.(false);
      }
    }
  };

  const closeDeletion = (candidate: DeleteAutomationData | null) => {
    if (deletion.current !== candidate) return;
    if (candidate) deleteAutomation.discard(candidate);
    deletion.current = null;
    setDeletingAutomation(null);
    setDeleteConflict(false);
  };

  const openDeletion = (automation: StageAutomation) => {
    if (!canEditAutomation(automation) || isSaving || query.isError || needsVersionRefresh) return;
    if (!automation.updated_at) {
      setNeedsVersionRefresh(true);
      setMutationError('Não foi possível confirmar a versão desta regra. Atualize a lista antes de excluir.');
      return;
    }
    try {
      const captured = deleteAutomation.capture({ id: automation.id, expected_updated_at: automation.updated_at });
      if (deletion.current) deleteAutomation.discard(deletion.current);
      deletion.current = captured;
      setDeletingAutomation(captured);
      setDeleteConflict(false);
      setMutationError(null);
    } catch (error) {
      setMutationError(getStructuredErrorMessage(error));
    }
  };

  const confirmDeletion = (candidate: DeleteAutomationData | null) => {
    if (!candidate || deletion.current !== candidate || deleteConflict || !deleteAutomation.isCurrent(candidate)) return;
    const automation = automations?.find((item) => item.id === candidate.id);
    if (!automation || !canEditAutomation(automation)) return;
    void runMutation(candidate.id, () => deleteAutomation.mutateAsync(candidate), () => closeDeletion(candidate));
  };

  const refreshVersion = async () => {
    const result = await query.refetch();
    if (!mounted.current) return;
    if (result.error) { setMutationError('Não foi possível carregar a versão atual. Tente novamente antes de alterar a automação.'); return; }
    setNeedsVersionRefresh(false);
    setMutationError(null);
  };

  const toggleCommon = (automation: StageAutomation, checked: boolean) => {
    if (!canEdit || needsVersionRefresh || query.isError || mutationInFlight.current) return;
    if (!automation.updated_at) {
      setNeedsVersionRefresh(true);
      setMutationError('Não foi possível confirmar a versão desta regra. Atualize a lista antes de ativar ou desativar.');
      return;
    }
    const expectedUpdatedAt = automation.updated_at;
    void runMutation(automation.id, () => toggleAutomation.mutateAsync({ id: automation.id, is_active: checked, expected_updated_at: expectedUpdatedAt }));
  };

  const toggleInactivity = (automation: StageAutomation, checked: boolean) => {
    if (!canEditAutomation(automation) || needsVersionRefresh || query.isError || mutationInFlight.current) return;
    const policy = automation.inactivity_policy;
    const savedMode = policy?.start_mode;
    const startMode = savedMode === 'activation' || savedMode === 'new_stage_entries' ? savedMode : undefined;
    if (checked && (policy?.clock !== 'last_interaction' || !startMode)) {
      setMutationError('Revise o prazo e escolha quais leads entram na regra antes de ativar.');
      onEdit?.(automation);
      return;
    }
    if (!automation.updated_at || !automation.trigger_days) {
      setMutationError('Atualize e configure o prazo desta regra antes de continuar.');
      return;
    }
    const moves = automation.automation_type === 'move_stage_on_inactivity';
    const redistributes = automation.automation_type === 'redistribute_on_inactivity';
    const targetStageId = automation.target_stage_id || policy?.target_stage_id || '';
    const targetDistributionId = automation.target_round_robin_id || policy?.target_round_robin_id || '';
    if (moves && !targetStageId) {
      setMutationError('Escolha a coluna de destino desta regra.');
      onEdit?.(automation);
      return;
    }
    if (redistributes && !targetDistributionId) {
      setMutationError('Escolha a distribuição desta regra.');
      onEdit?.(automation);
      return;
    }
    void runMutation(automation.id, () => inactivityMutation.mutateAsync({
      id: automation.id,
      input: { trigger_days: automation.trigger_days!, alert_message: moves || redistributes ? '' : automation.alert_message || '', is_enabled: checked,
        clock: 'last_interaction', start_mode: startMode ?? 'new_stage_entries',
        expected_updated_at: automation.updated_at!, expected_policy_revision: policy?.revision ?? 0,
        ...(moves ? { action: 'move_stage' as const, target_stage_id: targetStageId } : {}),
        ...(redistributes ? { action: 'redistribute' as const, target_round_robin_id: targetDistributionId } : {}) },
      runtimeAvailable: automation.inactivity_runtime_available === true || policy?.runtime_available === true,
    }));
  };

  const getAutomationIcon = (type: string | null) => {
    switch (type) {
      case 'alert_on_inactivity':
        return <Bell className="h-4 w-4" />;
      case 'change_assignee_on_enter':
        return <User className="h-4 w-4" />;
      case 'change_deal_status_on_enter':
        return <Trophy className="h-4 w-4" />;
      case 'move_stage_on_inactivity':
        return <ArrowRight className="h-4 w-4" />;
      case 'redistribute_on_inactivity':
        return <Shuffle className="h-4 w-4" />;
      default:
        return <Zap className="h-4 w-4" />;
    }
  };
  const getUserName = (userId: string | null) => {
    if (!userId || !users) return null;
    const user = users.find(u => u.id === userId);
    return user?.name || 'Usuário desconhecido';
  };

  const getDealStatusIcon = (status: string) => {
    switch (status) {
      case 'won': return <Trophy className="h-3 w-3 text-green-500" />;
      case 'lost': return <XCircle className="h-3 w-3 text-red-500" />;
      default: return <Circle className="h-3 w-3 text-blue-500" />;
    }
  };

  const getAutomationDescription = (automation: StageAutomation) => {
    const config = automation.action_config as Record<string, unknown> || {};

    switch (automation.automation_type) {
      case 'alert_on_inactivity':
        return (
          <span className="flex items-center gap-1 text-[10px] font-light leading-[14px] text-[var(--app-text-tertiary)]">
            <Clock className="h-3 w-3" />
            {automation.trigger_days} dias - {automation.alert_message}
          </span>
        );
      case 'move_stage_on_inactivity':
      case 'redistribute_on_inactivity': {
        const stageId = automation.target_stage_id || automation.inactivity_policy?.target_stage_id;
        const distributionId = automation.target_round_robin_id || automation.inactivity_policy?.target_round_robin_id;
        const destination = automation.automation_type === 'move_stage_on_inactivity'
          ? (stageId && stageNames?.[stageId]) || 'Coluna indisponível'
          : (distributionId && distributionNames?.[distributionId])
            || (distributionId && !canManageDistribution ? 'Distribuição configurada' : 'Distribuição indisponível');
        return (
          <span className="flex items-center gap-1 text-[10px] font-light leading-[14px] text-[var(--app-text-tertiary)]">
            <Clock className="h-3 w-3" />
            {automation.trigger_days} {automation.trigger_days === 1 ? 'dia' : 'dias'} sem atividade → {destination}
          </span>
        );
      }
      case 'change_assignee_on_enter':
        return (
          <span className="flex items-center gap-1 text-[10px] font-light leading-[14px] text-[var(--app-text-tertiary)]">
            <User className="h-3 w-3" />
            → {getUserName(config.target_user_id as string) || 'Não definido'}
          </span>
        );
      case 'change_deal_status_on_enter': {
        const status = config.deal_status as string || 'open';
        return (
          <span className="flex items-center gap-1 text-[10px] font-light leading-[14px] text-[var(--app-text-tertiary)]">
            {getDealStatusIcon(status)}
            → {DEAL_STATUS_LABELS[status] || status}
          </span>
        );
      }
      default:
        return null;
    }
  };

  if (isLoading) {
    return <div role="status" aria-live="polite" className="rounded-[6px] bg-white px-4 py-6 text-center text-[10px] font-light leading-[14px] text-[var(--app-text-tertiary)] dark:bg-white/[.06]">Carregando automações...</div>;
  }

  if (query.isError && !automations?.length) {
    return <div role="alert" className="space-y-2.5 rounded-[8px] bg-destructive/10 p-4 text-[12px] font-light">
      <p>Não foi possível carregar as automações desta coluna. Nenhuma configuração foi tratada como ausente.</p>
      <Button type="button" variant="outline" className="h-7 rounded-[6px] border-0 bg-white px-2.5 text-[11px] font-light shadow-none hover:bg-white/80 dark:bg-white/[.06]" onClick={() => void query.refetch()} disabled={query.isFetching}>Tentar novamente</Button>
    </div>;
  }

  if (!automations || automations.length === 0) {
    return (
      <div role="status" className="flex flex-col items-center gap-[10px] rounded-[6px] bg-white px-4 py-8 text-center dark:bg-white/[.06]">
        <span className="flex h-[34px] w-[34px] items-center justify-center rounded-[6px] bg-[rgba(255,69,41,.5)] text-white">
          <Zap className="h-4 w-4" aria-hidden="true" />
        </span>
        <p className="text-[14px] font-normal text-[var(--app-text-primary)]">Nenhuma automação configurada</p>
        {canEdit && <p className="text-[10px] font-light leading-[14px] text-[var(--app-text-tertiary)]">Adicione uma automação para este estágio</p>}
      </div>
    );
  }

  const activeInactivityTypes = new Set(automations
    .filter((item) => item.inactivity_policy?.effective_enabled === true)
    .map((item) => item.automation_type));
  const hasBothInactivityActions = activeInactivityTypes.has('move_stage_on_inactivity')
    && activeInactivityTypes.has('redistribute_on_inactivity');

  return (
    <div className="space-y-2">
      {query.isError && <div role="alert" className="space-y-2 rounded-[8px] bg-amber-500/10 p-3 text-[12px] font-light">
        <p>As automações exibidas podem estar desatualizadas. Atualize antes de editar.</p>
        <Button type="button" variant="outline" size="sm" className="h-7 rounded-[6px] border-0 bg-white px-2.5 text-[11px] font-light shadow-none hover:bg-white/80 dark:bg-white/[.06]" onClick={() => void query.refetch()} disabled={query.isFetching}>Tentar novamente</Button>
      </div>}
      {mutationError && <p role="alert" className="rounded-[6px] bg-destructive/10 px-[11px] py-2 text-[12px] font-light text-destructive">{mutationError}</p>}
      {needsVersionRefresh && <Button type="button" variant="outline" className="h-7 rounded-[6px] border-0 bg-white px-2.5 text-[11px] font-light shadow-none hover:bg-white/80 dark:bg-white/[.06]" onClick={() => void refreshVersion()} disabled={query.isFetching || isSaving}>Atualizar automações antes de continuar</Button>}
      {hasBothInactivityActions && (
        <p className="px-[1px] text-[10px] font-light leading-[14px] text-[var(--app-text-tertiary)]">
          As duas regras valem enquanto o lead estiver nesta coluna. Se uma delas mover o lead, a outra deixa de se aplicar.
        </p>
      )}
      {automations.filter((item) => item.automation_type === 'change_assignee_on_enter' && item.is_active === true).length > 1 && (
        <p role="alert" className="rounded-[6px] bg-amber-500/10 px-[11px] py-2 text-[12px] font-light">Há várias automações ativas de responsável. A última criada, com desempate pelo identificador, prevalece. Desative as demais; novos salvamentos e ativações permitem apenas uma.</p>
      )}
      {automations.map((automation) => {
        const automationType = automation.automation_type as keyof typeof AUTOMATION_TYPE_LABELS | null;
        const isInactivity = isInactivityAutomationType(automationType);
        const policy = automation.inactivity_policy;
        const runtimeAvailable = automation.inactivity_runtime_available === true || policy?.runtime_available === true;
        const effectiveActive = isInactivity ? policy?.effective_enabled === true && runtimeAvailable : automation.is_active === true;
        const requiresReview = !policy || policy.clock !== 'last_interaction' || policy.start_mode === 'include_overdue';
        const scopeDescription = policy?.start_mode === 'new_stage_entries'
          ? 'Vale para quem entrar após a ativação.'
          : 'Para quem já está na coluna, o prazo começa na ativação.';

        return (
        <div key={automation.id} className={`flex min-h-[42px] flex-col justify-center rounded-[6px] bg-white px-[11px] py-2 dark:bg-white/[.06] ${!effectiveActive ? 'opacity-70' : ''}`} aria-busy={pendingAutomationId === automation.id}>
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-[10px] flex-1 min-w-0">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] bg-[rgba(255,69,41,.5)] text-white [&_svg]:!text-white">
                  {getAutomationIcon(automation.automation_type)}
                </div>
                <div className="flex-1 min-w-0">
                  <h4 className="text-[12px] font-light leading-tight text-[var(--app-text-primary)] sm:truncate">
                    {automationType ? AUTOMATION_TYPE_LABELS[automationType] || automationType : 'Automação'}
                  </h4>
                  <div className="mt-0.5 break-words [&_span]:flex-wrap">{getAutomationDescription(automation)}</div>
                  {isInactivity && <p className="mt-1 text-[10px] font-light leading-[14px] text-[var(--app-text-tertiary)]">{!policy
                    ? 'Configure a regra antes de ativar.'
                    : requiresReview
                      ? 'Revise quais leads entram na regra antes de ativar.'
                      : !runtimeAvailable
                        ? 'Processamento indisponível neste ambiente.'
                        : effectiveActive ? scopeDescription : 'Regra desativada.'}</p>}
                </div>
              </div>

              {canEditAutomation(automation) && <div className="flex items-center gap-1 shrink-0">
                <Switch
                  className="!h-5 !w-[34px] data-[state=checked]:!bg-[#ff4529] [&>span]:!h-4 [&>span]:!w-4 [&>span]:!bg-white [&>span]:shadow-none [&>span]:data-[state=checked]:!translate-x-[14px]"
                  checked={effectiveActive}
                  aria-label={`Ativar ${automationType ? AUTOMATION_TYPE_LABELS[automationType] : 'automação'}`}
                  disabled={isSaving || query.isError || needsVersionRefresh || (isInactivity && Boolean(policy) && !runtimeAvailable)}
                  onCheckedChange={(checked) =>
                    isInactivity ? toggleInactivity(automation, checked) : toggleCommon(automation, checked)
                  }
                />
                {isInactivity && policy?.is_enabled === true && !effectiveActive && <Button type="button" variant="outline" size="sm" className="h-7 rounded-[6px] border-0 bg-white px-2.5 text-[11px] font-light shadow-none hover:bg-white/80 dark:bg-white/[.06]" disabled={isSaving || query.isError || needsVersionRefresh} onClick={() => toggleInactivity(automation, false)}>Desativar regra</Button>}

                <Button
                  variant="ghost"
                  size="icon"
                  className="h-10 w-10 rounded-[6px] sm:h-7 sm:w-7"
                  aria-label="Editar automação"
                  disabled={isSaving || query.isError || needsVersionRefresh}
                  onClick={() => onEdit?.(automation)}
                >
                  <Pencil className="h-3.5 w-3.5" />
                </Button>

                <AlertDialog open={deletingAutomation?.id === automation.id} onOpenChange={(open) => { if (!open && !isSaving) closeDeletion(deletingAutomation); }}>
                    <Button type="button" variant="ghost" size="icon" className="h-10 w-10 rounded-[6px] sm:h-7 sm:w-7" aria-label="Excluir automação" disabled={isSaving || query.isError || needsVersionRefresh} onClick={() => openDeletion(automation)}>
                      <Trash2 className="h-3.5 w-3.5 text-destructive" />
                    </Button>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Excluir automação?</AlertDialogTitle>
                      <AlertDialogDescription>
                        Esta ação não pode ser desfeita. A automação será permanentemente removida.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      {mutationError && <p role="alert" className="text-[12px] font-light text-destructive">{mutationError}</p>}
                      <AlertDialogCancel disabled={isSaving}>Cancelar</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={(event) => {
                          event.preventDefault();
                          confirmDeletion(deletingAutomation);
                        }}
                        disabled={isSaving || deleteConflict}
                        className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                      >
                        {isSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                        {isSaving ? 'Excluindo...' : 'Excluir'}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>}
            </div>
          </div>
        </div>
        );
      })}
    </div>
  );
}
