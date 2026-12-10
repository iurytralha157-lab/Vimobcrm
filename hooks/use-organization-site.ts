import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/contexts/AuthContext'
import { siteAPI, type OrganizationSite, type SiteAssetType } from '@/lib/api/site'
import { stringifyErrorMessage as getErrorMessage } from '@/lib/api/vimob-error'
import { toast } from 'sonner'

export type { OrganizationSite }

export function useOrganizationSite() {
  const { activeOrganization } = useAuth()
  const organizationId = activeOrganization.organizationId

  return useQuery({
    queryKey: ['organization-site', organizationId],
    queryFn: async () => {
      if (!organizationId) return null
      return siteAPI.getSite(organizationId)
    },
    enabled: !!organizationId,
  })
}

export function useCreateOrganizationSite() {
  const queryClient = useQueryClient()
  const { activeOrganization } = useAuth()
  const organizationId = activeOrganization.organizationId

  return useMutation({
    mutationFn: async (data: Partial<OrganizationSite>) => {
      if (!organizationId) throw new Error('Organização não encontrada.')
      return siteAPI.createSite(data, organizationId)
    },
    onSuccess: async () => {
      queryClient.invalidateQueries({ queryKey: ['organization-site', organizationId] })
      queryClient.invalidateQueries({ queryKey: ['site-menu-items', organizationId] })
      queryClient.invalidateQueries({ queryKey: ['site-search-filters', organizationId] })
      toast.success('Site criado com sucesso!')
    },
    onError: (error) => {
      console.error('Error creating site:', error)
      toast.error('Erro ao criar site')
    },
  })
}

export function useUpdateOrganizationSite() {
  const queryClient = useQueryClient()
  const { activeOrganization } = useAuth()
  const organizationId = activeOrganization.organizationId

  return useMutation({
    mutationFn: async (data: Partial<OrganizationSite>) => {
      if (!organizationId) throw new Error('Organização não encontrada.')
      return siteAPI.updateSite(data, organizationId)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['organization-site', organizationId] })
      toast.success('Site atualizado com sucesso!')
    },
    onError: (error) => {
      console.error('Error updating site:', error)
      const reason = getErrorMessage(error)
      toast.error(reason ? `Não foi possível salvar o site: ${reason}` : 'Não foi possível salvar o site. Tente novamente.')
    },
  })
}

export function useUpdateSiteFooterLogo() {
  const queryClient = useQueryClient()
  const { activeOrganization } = useAuth()
  const organizationId = activeOrganization.organizationId

  return useMutation({
    mutationFn: async (url: string | null) => {
      if (!organizationId) throw new Error('Organização não encontrada.')
      await siteAPI.updateSite({ footer_logo_url: url }, organizationId)
      const savedSite = await siteAPI.getSite(organizationId)
      if (!savedSite || savedSite.footer_logo_url !== url) {
        throw new Error('A logo do rodapé não foi confirmada após salvar.')
      }
      return savedSite
    },
    onSuccess: (savedSite) => {
      queryClient.setQueryData(['organization-site', organizationId], savedSite)
      toast.success('Logo do rodapé salva com sucesso!')
    },
    onError: (error: unknown) => {
      console.error('Error updating footer logo:', error)
      toast.error('Erro ao salvar a logo do rodapé: ' + getErrorMessage(error))
    },
  })
}

const SITE_ASSET_FIELDS = {
  logo: 'logo_url',
  footer_logo: 'footer_logo_url',
  favicon: 'favicon_url',
  hero: 'hero_image_url',
  banner: 'page_banner_url',
  about: 'about_image_url',
  watermark: 'watermark_logo_url',
} as const satisfies Record<SiteAssetType, keyof OrganizationSite>

const SITE_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']
const SITE_ICON_TYPES = [...SITE_IMAGE_TYPES, 'image/x-icon', 'image/vnd.microsoft.icon']
const SITE_IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.gif']
const SITE_ICON_EXTENSIONS = [...SITE_IMAGE_EXTENSIONS, '.ico']

export function getSiteAssetAccept(type: SiteAssetType) {
  return (type === 'favicon'
    ? [...SITE_ICON_TYPES, ...SITE_ICON_EXTENSIONS]
    : [...SITE_IMAGE_TYPES, ...SITE_IMAGE_EXTENSIONS]).join(',')
}

export function useUpdateSiteAsset() {
  const queryClient = useQueryClient()
  const { activeOrganization } = useAuth()
  const organizationId = activeOrganization.organizationId

  return useMutation({
    mutationFn: async ({ file, type }: { file: File | null; type: SiteAssetType }) => {
      if (!organizationId) throw new Error('Organização não encontrada.')

      let url: string | null = null
      if (file) {
        const favicon = type === 'favicon'
        const maxSize = favicon ? 1 : 10
        if (file.size > maxSize * 1024 * 1024) {
          throw new Error(`Arquivo muito grande. O limite é ${maxSize} MB.`)
        }

        const mime = file.type.toLowerCase()
        const lowerName = file.name.toLowerCase()
        const allowed = !mime || mime === 'application/octet-stream'
          ? (favicon ? SITE_ICON_EXTENSIONS : SITE_IMAGE_EXTENSIONS).some((extension) => lowerName.endsWith(extension))
          : (favicon ? SITE_ICON_TYPES : SITE_IMAGE_TYPES).includes(mime)
        if (!allowed) {
          throw new Error(favicon ? 'Envie uma imagem PNG, JPEG, WebP, GIF ou ICO.' : 'Envie uma imagem PNG, JPEG, WebP ou GIF.')
        }
        url = await siteAPI.uploadAsset({ file, type }, organizationId)
      }

      const field = SITE_ASSET_FIELDS[type]
      await siteAPI.updateSite({ [field]: url }, organizationId)
      const saved = await siteAPI.getSite(organizationId).catch(() => null)
      if (!saved || saved.organization_id !== organizationId || saved[field] !== url) {
        throw new Error('Não foi possível confirmar a imagem atual. Confira a configuração antes de tentar novamente.')
      }
      return saved
    },
    onSuccess: async (saved, { file }) => {
      const queryKey = ['organization-site', organizationId]
      await queryClient.cancelQueries({ queryKey })
      queryClient.setQueryData(queryKey, saved)
      toast.success(file ? 'Imagem salva nas configurações do site.' : 'Imagem removida das configurações do site.')
    },
    onError: (error: unknown) => {
      void queryClient.invalidateQueries({ queryKey: ['organization-site', organizationId] })
      toast.error(getErrorMessage(error) || 'Não foi possível atualizar a imagem.')
    },
  })
}
