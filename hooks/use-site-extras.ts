import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { useOptionalActiveOrganizationId as useOrganizationId } from '@/hooks/use-active-organization'
import { siteAPI } from '@/lib/api/site'
import { getErrorMessageOrFallback as getErrorMessage } from '@/lib/api/vimob-error'
import type { SiteExtras } from '@/lib/site/site-extras'

export function useSiteExtras() {
  const organizationId = useOrganizationId()

  return useQuery({
    queryKey: ['site-extras', organizationId],
    queryFn: async () => siteAPI.getExtras(organizationId),
    enabled: !!organizationId,
  })
}

export function useUpdateSiteExtras() {
  const queryClient = useQueryClient()
  const organizationId = useOrganizationId()

  return useMutation({
    mutationFn: async (extras: SiteExtras) => {
      if (!organizationId) throw new Error('Organização não encontrada.')
      return siteAPI.updateExtras(extras, organizationId)
    },
    onSuccess: (saved) => {
      queryClient.setQueryData(['site-extras', organizationId], saved)
    },
    onError: (error) => {
      toast.error('Não foi possível salvar as configurações do site: ' + getErrorMessage(error))
    },
  })
}
