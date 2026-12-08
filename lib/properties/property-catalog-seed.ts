import { VimobAPIError } from '@/lib/api/vimob-error'

type CatalogRead = {
  data?: readonly unknown[]
  isSuccess: boolean
  isFetching: boolean
  isPlaceholderData: boolean
}

type SeedScope = {
  actorId: string
  organizationId: string
  sessionId: string
}

let activeSession: string | undefined
const attemptedCatalogs = new Set<string>()

export function propertyCatalogNeedsDefaults(read: CatalogRead) {
  return read.isSuccess && !read.isFetching && !read.isPlaceholderData && read.data?.length === 0
}

export function claimPropertyCatalogSeed(scope: SeedScope, catalog: 'features' | 'proximities') {
  const session = JSON.stringify([scope.actorId, scope.sessionId])
  if (activeSession !== session) {
    activeSession = session
    attemptedCatalogs.clear()
  }

  const key = JSON.stringify([scope.organizationId, catalog])
  if (attemptedCatalogs.has(key)) return false

  // Claim before dispatching so re-renders and concurrent form instances agree.
  attemptedCatalogs.add(key)
  return true
}

export async function seedPropertyCatalogWithRetry<T>(seed: () => Promise<T>, canRetry: () => boolean) {
  try {
    return await seed()
  } catch (error) {
    if (!(error instanceof VimobAPIError)) throw error

    const transportFailure = error.status === 0 && (
      error.code === 'api_unavailable' || error.code === 'api_timeout'
    )
    const serverFailure = error.status >= 500 && error.status < 600
    if ((!transportFailure && !serverFailure) || !canRetry()) throw error

    return seed()
  }
}
