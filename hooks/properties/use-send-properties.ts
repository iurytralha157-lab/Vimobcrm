"use client";

import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { getPropertySiteInfo } from "@/lib/api/property-support";
import type { PropertyWithCapabilities } from "@/lib/api/properties";
import { buildPropertySiteUrl } from "@/lib/property-site-url";
import { buildPropertyShareText } from "@/lib/properties/property-share-text";
import { propertyStatusKind } from "@/components/features/properties/property-display";

/**
 * Copia uma mensagem pronta com os imóveis e abre a conversa do lead no WhatsApp do Vimob,
 * para o corretor colar e enviar. Nada é enviado sem ele apertar enviar na conversa.
 */
export function useSendPropertiesToLead() {
  const { activeOrganization } = useAuth();
  const organizationId = activeOrganization.organizationId;
  const { data: siteInfo = null } = useQuery({
    queryKey: ["org-site-info", organizationId],
    queryFn: async () => getPropertySiteInfo(organizationId),
    enabled: !!organizationId,
    staleTime: 1000 * 60 * 5,
  });

  const linkFor = (property: PropertyWithCapabilities) => {
    const published = Boolean((property as { published_on_site?: boolean | null }).published_on_site);
    return published && propertyStatusKind(property.status) === "available" ? buildPropertySiteUrl(property.code, siteInfo) : null;
  };

  return async (lead: { id: string; name: string } | null, properties: PropertyWithCapabilities[]) => {
    if (properties.length === 0) return;
    const text = buildPropertyShareText(properties, { leadName: lead?.name, linkFor });
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      toast.error("Não deu para copiar a mensagem. Tente de novo.");
      return;
    }
    if (!lead) {
      toast.success("Mensagem copiada. Cole onde quiser enviar.");
      return;
    }
    const opened = window.open(`/crm/conversas?lead=${encodeURIComponent(lead.id)}`, "_blank");
    toast.success(opened ? "Mensagem copiada. Cole na conversa que abriu e envie." : "Mensagem copiada. Abra a conversa do lead e cole.");
  };
}
