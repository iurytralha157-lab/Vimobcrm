'use client'

import { useCallback, useMemo, useState } from 'react'
import { ArrowRightLeft } from 'lucide-react'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { useOrganizationModules } from '@/hooks/use-organization-modules'
import { useStages } from '@/hooks/use-stages'
import { useUserPermissions } from '@/hooks/use-user-permissions'
import {
  canManageStageMovement,
  canViewStageAutomations,
  canViewStageMovement,
} from '@/lib/access/pipeline-settings-access'
import type { StageMovementScope } from '@/lib/api/stage-movement-rules'

import { StageMovementRules } from './stage-movement/StageMovementRules'
import { StageSettingsFooterProvider } from './stage-settings-footer'

type PipelineMovementSettingsProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  pipelineId: string
  pipelineName: string
}

/**
 * The movement rules of the whole pipeline: what the CRM does with a lead in
 * any column when a visit is scheduled, the lead stays silent or the deal is
 * marked as won or lost. Same pieces as the Movimentação tab of a column.
 */
export function PipelineMovementSettings({ open, onOpenChange, pipelineId, pipelineName }: PipelineMovementSettingsProps) {
  const { hasPermission } = useUserPermissions()
  const { hasModule } = useOrganizationModules()
  const hasAutomationsModule = hasModule('automations')
  const stagesQuery = useStages(open ? pipelineId : undefined)
  const [footerNode, setFooterNode] = useState<HTMLDivElement | null>(null)
  const [editorState, setEditorState] = useState({ isDirty: false, isSaving: false })
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const scope = useMemo<StageMovementScope>(() => ({ kind: 'pipeline', pipelineId }), [pipelineId])
  // Every active column of the pipeline may be a destination, Won and Lost included.
  const targets = useMemo(() => (stagesQuery.data ?? [])
    .filter((stage) => stage.is_active !== false)
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    .map((stage) => ({ id: stage.id, name: stage.name, isLost: Boolean(stage.is_lost), isWon: Boolean(stage.is_won) })), [stagesQuery.data])
  const handleEditorState = useCallback((state: { isDirty: boolean; isSaving: boolean }) => setEditorState(state), [])

  const requestClose = (nextOpen: boolean) => {
    if (nextOpen) {
      onOpenChange(true)
      return
    }
    if (editorState.isSaving) return
    if (editorState.isDirty) {
      setConfirmDiscard(true)
      return
    }
    onOpenChange(false)
  }

  return (
    <>
      <Sheet open={open} onOpenChange={requestClose}>
        <SheetContent
          side="right"
          className="flex w-[calc(100vw-16px)] flex-col gap-0 overflow-hidden border-0 bg-[var(--app-surface-solid)] p-0 text-[var(--app-text-primary)] shadow-none sm:w-[650px] sm:max-w-[650px]"
          // The panel takes the focus itself: opening it must not look like the
          // first switch was chosen.
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus()
          }}
        >
          <SheetHeader className="shrink-0 px-4 pb-0.5 pt-5 text-left sm:px-6">
            <div className="flex items-start gap-[10px] pr-10">
              <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[6px] bg-[rgba(255,69,41,.5)] text-white">
                <ArrowRightLeft className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <SheetTitle className="text-[14px] font-normal">Movimentação do funil</SheetTitle>
                <SheetDescription className="mt-0.5 text-[10px] font-light leading-[14px] text-[#666] dark:text-[var(--app-text-secondary)]">
                  Regras que valem em qualquer coluna de {pipelineName || 'este funil'}.
                </SheetDescription>
              </div>
            </div>
          </SheetHeader>

          <StageSettingsFooterProvider value={{ node: footerNode, close: () => requestClose(false) }}>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6 pt-4 sm:px-6">
              <StageMovementRules
                key={pipelineId}
                scope={scope}
                terminal={null}
                canView={canViewStageMovement(hasPermission)}
                canEdit={canManageStageMovement(hasPermission)}
                canListAutomations={canViewStageAutomations(hasPermission, hasAutomationsModule)}
                automationsReleased={hasAutomationsModule}
                targets={targets}
                targetsLoading={stagesQuery.isPending}
                onEditorStateChange={handleEditorState}
              />
            </div>
          </StageSettingsFooterProvider>
          <div ref={setFooterNode} className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--app-border)] bg-[var(--app-surface-solid)] px-4 py-3 sm:px-6" />
        </SheetContent>
      </Sheet>

      <AlertDialog open={confirmDiscard} onOpenChange={setConfirmDiscard}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Sair sem salvar?</AlertDialogTitle>
            <AlertDialogDescription>
              As alterações nas regras do funil ainda não foram salvas e serão perdidas.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Continuar editando</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmDiscard(false)
                onOpenChange(false)
              }}
            >
              Sair sem salvar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
