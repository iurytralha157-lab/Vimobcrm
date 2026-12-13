import { Suspense } from 'react'

import CRMManagementScreen from '@/components/features/crm-management/CRMManagementScreen'
import { DistributionQueueEditorOverlay } from '@/components/features/round-robin/DistributionQueueEditorOverlay'
import { TeamEditorOverlay } from '@/components/features/teams/TeamEditorOverlay'

export default function CRMManagementPage() {
  return (
    <Suspense fallback={null}>
      <CRMManagementScreen />
      <TeamEditorOverlay />
      <DistributionQueueEditorOverlay />
    </Suspense>
  )
}
