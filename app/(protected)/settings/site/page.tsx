import SiteEditorScreen from '@/components/features/site/editor/SiteEditorScreen'
import { PermissionBoundary } from '@/components/shared/access/PermissionBoundary'

export default function SiteSettingsPage() {
  return (
    <PermissionBoundary module="site" title="Configuracao do site" permission="settings_site">
      <SiteEditorScreen />
    </PermissionBoundary>
  )
}
