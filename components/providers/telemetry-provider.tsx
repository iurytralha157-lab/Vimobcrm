'use client'

import { useEffect, useRef } from 'react'

import { reportErrorEvent } from '@/lib/api/telemetry'

export function TelemetryProvider() {
  const recentFingerprints = useRef<Map<string, number>>(new Map())

  useEffect(() => {
    const shouldSkipDuplicate = (fingerprint: string) => {
      const now = Date.now()
      const previous = recentFingerprints.current.get(fingerprint)
      recentFingerprints.current.set(fingerprint, now)

      return Boolean(previous && now - previous < 30_000)
    }

    const report = (category: 'window_error' | 'unhandled_rejection') => {
      if (shouldSkipDuplicate(category)) return

      void reportErrorEvent({
        source: 'frontend',
        severity: 'error',
        category,
        message: category === 'window_error' ? 'Browser runtime error' : 'Unhandled browser rejection',
      }).catch(() => undefined)
    }

    const handleWindowError = () => report('window_error')
    const handleUnhandledRejection = () => report('unhandled_rejection')

    window.addEventListener('error', handleWindowError)
    window.addEventListener('unhandledrejection', handleUnhandledRejection)

    return () => {
      window.removeEventListener('error', handleWindowError)
      window.removeEventListener('unhandledrejection', handleUnhandledRejection)
    }
  }, [])

  return null
}
