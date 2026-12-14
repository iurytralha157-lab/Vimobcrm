"use client";

import { useMemo, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";

import { useAuth } from "@/contexts/AuthContext";
import { useLeadCustomFieldDefinitions, useLeadCustomFieldValues } from "@/hooks/leads/use-lead-custom-fields";
import { useOrganizationModules } from "@/hooks/use-organization-modules";
import { QuickReplyVariablesContext } from "@/hooks/whatsapp/quick-reply-variables-context";
import { leadsAPI } from "@/lib/api/leads";
import { formatPhoneForDisplay } from "@/lib/phone-utils";
import { buildQuickReplyVariables } from "@/lib/whatsapp-quick-reply-variables";

type LeadFields = {
  name?: string | null; phone?: string | null; email?: string | null;
  property?: { title?: string | null; code?: string | null } | null;
  interest_property?: { title?: string | null; code?: string | null } | null;
};

/**
 * Gives the saved messages of the chat below the data of this conversation's lead
 * (name, phone, e-mail, property, custom fields), so "Olá {{primeiro_nome}}" is
 * inserted already filled. Read-only: it never changes the lead.
 */
export function QuickReplyLeadScope({ leadId, contactName, contactPhone, children }: {
  leadId: string | null | undefined;
  contactName?: string | null;
  contactPhone?: string | null;
  children: ReactNode;
}) {
  const { activeOrganization, user, profile, organization } = useAuth();
  const organizationId = activeOrganization.organizationId;
  const { hasModule } = useOrganizationModules();
  const showProperty = hasModule("properties");
  // Own cache entry: the lead card keeps its own read (and its access rules) untouched.
  const lead = useQuery({
    queryKey: ["quick-reply-lead", organizationId, user?.id, leadId],
    queryFn: async ({ signal }) => {
      const { data } = await leadsAPI.getLead(leadId as string, organizationId as string, signal, { retry: false });
      return (data ?? null) as LeadFields | null;
    },
    enabled: Boolean(organizationId && user?.id && leadId),
    staleTime: 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const definitions = useLeadCustomFieldDefinitions();
  const fields = definitions.data;
  const values = useLeadCustomFieldValues(leadId, { enabled: Boolean(fields?.length) });
  const leadData = leadId ? lead.data : null;
  const customValues = leadId ? values.data : undefined;
  const userName = (profile as { name?: string | null } | null)?.name;
  const organizationName = (organization as { name?: string | null } | null)?.name;

  const variables = useMemo(() => {
    const phone = leadData?.phone || contactPhone || null;
    const property = leadData?.interest_property || leadData?.property || null;
    return buildQuickReplyVariables({
      leadName: leadData?.name || contactName,
      leadPhone: phone ? formatPhoneForDisplay(phone) : null,
      leadEmail: leadData?.email,
      showProperty,
      propertyName: property?.title || property?.code,
      userName,
      organizationName,
      customFields: (fields ?? []).map((field) => ({ key: field.key, label: field.label, value: customValues?.[field.key] })),
    });
  }, [contactName, contactPhone, customValues, fields, leadData, organizationName, showProperty, userName]);

  return <QuickReplyVariablesContext.Provider value={variables}>{children}</QuickReplyVariablesContext.Provider>;
}
