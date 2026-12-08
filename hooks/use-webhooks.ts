"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useActiveOrganizationId } from "@/hooks/use-active-organization";
import { webhooksAPI } from "@/lib/api";
import type {
  CreateWebhookInput,
  UpdateWebhookInput,
  WebhookIntegration,
} from "@/lib/api";
import { shouldRetryIntegrationQuery } from "@/lib/api/integration-query";
import type { WebhookBacklogPolicy } from "@/lib/validation/webhooks";

export type { WebhookIntegration };

export function useWebhooks(options: { enabled?: boolean } = {}) {
  const organizationId = useActiveOrganizationId();

  return useQuery({
    queryKey: ["webhooks", organizationId],
    queryFn: () => webhooksAPI.list(organizationId),
    enabled: !!organizationId && (options.enabled ?? true),
    refetchOnMount: "always",
    retry: shouldRetryIntegrationQuery,
  });
}

export function useCreateWebhook() {
  const queryClient = useQueryClient();
  const organizationId = useActiveOrganizationId();

  return useMutation({
    mutationFn: (webhook: CreateWebhookInput) =>
      webhooksAPI.create(webhook, organizationId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["webhooks", organizationId] });
      toast.success("Webhook criado com sucesso!");
    },
    onError: (error) => {
      toast.error(`Erro ao criar webhook: ${error.message}`);
    },
  });
}

export function useUpdateWebhook() {
  const queryClient = useQueryClient();
  const organizationId = useActiveOrganizationId();

  return useMutation({
    mutationFn: (updates: UpdateWebhookInput) =>
      webhooksAPI.update(updates, organizationId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["webhooks", organizationId] });
      toast.success("Webhook atualizado!");
    },
    onError: (error) => {
      toast.error(`Erro ao atualizar webhook: ${error.message}`);
    },
  });
}

export function useDeleteWebhook() {
  const queryClient = useQueryClient();
  const organizationId = useActiveOrganizationId();

  return useMutation({
    mutationFn: (id: string) => webhooksAPI.delete(id, organizationId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["webhooks", organizationId] });
      toast.success("Webhook removido!");
    },
    onError: (error) => {
      toast.error(`Erro ao remover webhook: ${error.message}`);
    },
  });
}

export function useToggleWebhook() {
  const queryClient = useQueryClient();
  const organizationId = useActiveOrganizationId();

  return useMutation({
    mutationFn: (updates: Pick<UpdateWebhookInput, "id" | "backlog_policy"> & { is_active: boolean }) =>
      webhooksAPI.update(updates, organizationId),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["webhooks", organizationId] });
      toast.success(
        variables.is_active ? "Webhook ativado!" : "Webhook desativado!",
      );
    },
    onError: (error) => {
      toast.error(`Erro ao alterar webhook: ${error.message}`);
    },
  });
}

export function useRegenerateToken() {
  const queryClient = useQueryClient();
  const organizationId = useActiveOrganizationId();

  return useMutation({
    mutationFn: (input: string | { id: string; backlog_policy: WebhookBacklogPolicy }) =>
      typeof input === "string"
        ? webhooksAPI.regenerateToken(input, organizationId)
        : webhooksAPI.regenerateToken(input.id, organizationId, input.backlog_policy),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["webhooks", organizationId] });
      toast.success("Token regenerado!");
    },
    onError: (error) => {
      toast.error(`Erro ao regenerar token: ${error.message}`);
    },
  });
}
