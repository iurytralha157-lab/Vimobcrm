// Feature flags
export const FEATURES = {
  ENABLE_ANALYTICS: true,
  ENABLE_PWA: true,
  ENABLE_NOTIFICATIONS: true,
  ENABLE_INTEGRATIONS: true,
  ENABLE_GOOGLE_CALENDAR_INTEGRATION: true,
  ENABLE_ATTENTION_CENTER: true,
  // Mapa de imóveis oculto por enquanto. Troque para true para ele voltar ao menu, às abas e à rota.
  ENABLE_PROPERTY_MAP: false,
} as const

// Routes
export const DEFAULT_AUTHENTICATED_ROUTE = '/inicio' as const

export const ROUTES = {
  HOME: '/',
  LOGIN: '/login',
  SIGNUP: '/cadastro',
  DASHBOARD: '/dashboard',
  MARKETING: '/marketing',
  RESET_PASSWORD: '/reset-password',
} as const

export const PWA_INSTALL_PROMPT_EXCLUDED_ROUTES = [
  ROUTES.LOGIN,
  ROUTES.SIGNUP,
  ROUTES.RESET_PASSWORD,
] as const

const DEFAULT_PUBLIC_APP_ORIGIN = 'https://app.vimobcrm.com.br'
export const VIMOB_MARKETING_SITE_URL = 'https://vimobcrm.com.br' as const

export const BRAND_HEADER_LAYOUT = {
  maxWidth: 1180,
  logoWidth: 104,
} as const

export function getPublicAppUrl(path: string) {
  const configuredOrigin = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, '')
  const runtimeOrigin =
    typeof window !== 'undefined'
      ? window.location.origin.replace(/\/+$/, '')
      : DEFAULT_PUBLIC_APP_ORIGIN
  const origin = configuredOrigin || runtimeOrigin || DEFAULT_PUBLIC_APP_ORIGIN
  const normalizedPath = path.startsWith('/') ? path : `/${path}`

  return `${origin}${normalizedPath}`
}

// Auth
export const AUTH_CONFIG = {
  SESSION_TIMEOUT_MS: 30 * 60 * 1000, // 30 minutes
  TOKEN_REFRESH_MS: 5 * 60 * 1000, // 5 minutes
  AUTO_REFRESH_ENABLED: true,
} as const

// API
export const API_CONFIG = {
  TIMEOUT_MS: 30000,
  RETRY_ATTEMPTS: 3,
  RETRY_DELAY_MS: 1000,
} as const

export const CONTRACT_DOCUMENT_CONFIG = {
  maxBytes: 25 * 1024 * 1024,
  acceptedTypes: {
    '.pdf': 'application/pdf',
    '.doc': 'application/msword',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.xls': 'application/vnd.ms-excel',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
} as const

// Cache
export const CACHE_CONFIG = {
  QUERY_CACHE_TIME: 5 * 60 * 1000, // 5 minutes
  STALE_TIME: 10 * 60 * 1000, // 10 minutes
} as const

// Organization segments
export const ORG_SEGMENTS = {
  IMOBILIARIO: 'imobiliario',
  TELECOM: 'telecom',
  SERVICOS: 'servicos',
} as const

export const LOSS_REASON_OTHER_VALUE = 'outros'

export const DEFAULT_LOSS_REASON_OPTIONS = [
  { value: 'nao_respondeu', label: 'Não respondeu' },
  { value: 'outra_regiao', label: 'Lead de outra regiao' },
  { value: 'contato_invalido', label: 'Contato invalido / sem telefone' },
  { value: 'sem_interesse', label: 'Sem interesse no momento' },
  { value: 'sem_orcamento', label: 'Sem orcamento' },
  { value: 'concorrente', label: 'Comprou com concorrente' },
] as const

export const SYSTEM_MODULES = [
  { key: 'crm', label: 'Gestão' },
  { key: 'financial', label: 'Financeiro' },
  { key: 'properties', label: 'Imóveis' },
  { key: 'site', label: 'Sites' },
  { key: 'automations', label: 'Automações' },
  { key: 'agenda', label: 'Agenda' },
  { key: 'whatsapp', label: 'WhatsApp' },
  { key: 'ai_agent', label: 'IA' },
  // Release of the column triggers that use AI. The other movement triggers need no module.
  { key: 'stage_movement_ai', label: 'Movimentação IA' },
  // Leads that arrive with nobody available wait in a pool and have to be taken before anyone works them.
  { key: 'lead_pool', label: 'Bolsão sem responsável' },
  { key: 'campaigns', label: 'Meta' },
  { key: 'instagram', label: 'Instagram' },
  { key: 'portals', label: 'Portais' },
  { key: 'api', label: 'APIs' },
  { key: 'webhooks', label: 'Webhooks' },
  { key: 'cadences', label: 'Cadências' },
  { key: 'tags', label: 'Etiquetas' },
  { key: 'round_robin', label: 'Distribuição' },
  { key: 'reports', label: 'Relatórios' },
  { key: 'performance', label: 'Performance' },
  { key: 'gamification', label: 'Gamificação' },
] as const

export type SystemModuleKey = (typeof SYSTEM_MODULES)[number]['key']

// Releases given to one organization at a time, in the super admin. A plan never carries them.
export const ORGANIZATION_ONLY_MODULE_KEYS: readonly SystemModuleKey[] = ['stage_movement_ai', 'lead_pool']

export function isOrganizationOnlyModule(key: string) {
  return (ORGANIZATION_ONLY_MODULE_KEYS as readonly string[]).includes(key)
}

export const DEFAULT_ENABLED_MODULE_KEYS: SystemModuleKey[] = [
  'crm',
  'whatsapp',
  'agenda',
  'cadences',
  'tags',
  'round_robin',
  'reports',
]

export function getSystemModuleLabel(key: string) {
  return SYSTEM_MODULES.find((module) => module.key === key)?.label || key
}

// User roles
export const USER_ROLES = {
  SUPER_ADMIN: 'super_admin',
  ADMIN: 'admin',
  USER: 'user',
} as const
