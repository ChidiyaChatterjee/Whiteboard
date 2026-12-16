import { useCallback, useRef, useState } from 'react'
import { useCanvasStore } from '../../../stores/canvasStore'
import type { WorkspaceScope } from '../../../services/authService'
import { GUEST_MAX_ELEMENTS_PER_BOARD } from '../../workspace/limits'
import { stageAiOperations, type StagedPreviewResult } from '../generation/applyOperations'
import { AiClientError, requestAiDiagram } from '../services/aiClient'
import type {
  AIConversationTurn,
  AIMode,
  DiagramKind,
  DiagramTypeHint,
} from '../types/aiAgent'

export interface PendingAiPreview {
  turnId: string
  prompt: string
  mode: AIMode
  diagramKind: DiagramKind
  explanation: string
  staged: StagedPreviewResult
}

interface UseAiAgentOptions {
  scope: WorkspaceScope
  onGuestLimitExceeded?: () => void
}

export function useAiAgent({ scope, onGuestLimitExceeded }: UseAiAgentOptions) {
  const [isOpen, setIsOpen] = useState(false)
  const [mode, setMode] = useState<AIMode>('generate')
  const [diagramType, setDiagramType] = useState<DiagramTypeHint>('auto')
  const [prompt, setPrompt] = useState('')
  const [messages, setMessages] = useState<AIConversationTurn[]>([])
  const [isGenerating, setIsGenerating] = useState(false)
  const [error, setError] = useState<{ message: string; code?: string } | null>(null)
  const [pendingPreview, setPendingPreview] = useState<PendingAiPreview | null>(null)

  const [lastRun, setLastRun] = useState<{
    prompt: string
    mode: AIMode
    diagramType: DiagramTypeHint
  } | null>(null)

  const abortRef = useRef<AbortController | null>(null)

  const cancel = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
    setIsGenerating(false)
  }, [])

  const runGeneration = useCallback(
    async (nextPrompt: string, nextMode: AIMode, nextDiagramType: DiagramTypeHint) => {
      const trimmed = nextPrompt.trim()
      if (!trimmed) return

      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller
      setLastRun({ prompt: trimmed, mode: nextMode, diagramType: nextDiagramType })

      setError(null)
      setPendingPreview(null)
      setIsGenerating(true)

      const userTurn: AIConversationTurn = {
        id: `u-${crypto.randomUUID()}`,
        role: 'user',
        text: trimmed,
        mode: nextMode,
      }
      setMessages((prev) => [...prev, userTurn])

      try {
        const state = useCanvasStore.getState()
        const response = await requestAiDiagram({
          prompt: trimmed,
          mode: nextMode,
          diagramType: nextDiagramType,
          selectedIds: state.selectedIds,
          objects: state.objects,
          signal: controller.signal,
        })

        const staged = stageAiOperations(state.objects, response.operations)
        const hasMutations =
          staged.createdIds.length > 0 ||
          staged.updatedIds.length > 0 ||
          staged.deletedIds.length > 0
        const summaryParts: string[] = []
        if (staged.createdIds.length) summaryParts.push(`+${staged.createdIds.length} added`)
        if (staged.updatedIds.length) summaryParts.push(`~${staged.updatedIds.length} updated`)
        if (staged.deletedIds.length) summaryParts.push(`-${staged.deletedIds.length} removed`)

        const assistantTurnId = `a-${crypto.randomUUID()}`
        setMessages((prev) => [
          ...prev,
          {
            id: assistantTurnId,
            role: 'assistant',
            text: response.explanation,
            mode: nextMode,
            diagramKind: response.diagram_kind,
            summary: summaryParts.join(' · ') || 'No canvas changes',
            status: hasMutations ? 'pending' : 'info',
          },
        ])

        if (hasMutations) {
          setPendingPreview({
            turnId: assistantTurnId,
            prompt: trimmed,
            mode: nextMode,
            diagramKind: response.diagram_kind,
            explanation: response.explanation,
            staged,
          })
        }
        setPrompt('')
      } catch (err) {
        if (err instanceof AiClientError && err.code === 'CANCELLED') {
          setError({ message: 'Generation cancelled.', code: 'CANCELLED' })
          return
        }
        if (err instanceof AiClientError) {
          setError({ message: err.message, code: err.code })
          return
        }
        setError({
          message: err instanceof Error ? err.message : 'Unable to generate diagram.',
        })
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null
        }
        setIsGenerating(false)
      }
    },
    [],
  )

  const submitPrompt = useCallback(
    (overridePrompt?: string) => {
      const target = overridePrompt !== undefined ? overridePrompt : prompt
      return runGeneration(target, mode, diagramType)
    },
    [diagramType, mode, prompt, runGeneration],
  )

  const regenerate = useCallback(() => {
    if (!lastRun || isGenerating) return
    return runGeneration(lastRun.prompt, lastRun.mode, lastRun.diagramType)
  }, [isGenerating, lastRun, runGeneration])

  const approvePreview = useCallback(() => {
    if (!pendingPreview) return false

    const { staged, turnId } = pendingPreview
    if (
      scope.mode === 'guest' &&
      staged.nextObjects.length > GUEST_MAX_ELEMENTS_PER_BOARD
    ) {
      setError({
        message: `Applying these changes would use ${staged.nextObjects.length} elements, exceeding the ${GUEST_MAX_ELEMENTS_PER_BOARD}-element guest board limit. Delete elements or sign in for unlimited elements.`,
        code: 'GUEST_ELEMENT_LIMIT',
      })
      onGuestLimitExceeded?.()
      return false
    }

    const store = useCanvasStore.getState()
    store.commitObjects(staged.nextObjects)
    if (staged.createdIds.length > 0) {
      store.setSelectedIds(staged.createdIds)
      store.setActiveTool('select')
    }

    setMessages((prev) =>
      prev.map((turn) =>
        turn.id === turnId
          ? { ...turn, status: 'applied', createdIds: staged.createdIds }
          : turn,
      ),
    )
    setPendingPreview(null)
    setError(null)
    return true
  }, [onGuestLimitExceeded, pendingPreview, scope.mode])

  const rejectPreview = useCallback(() => {
    if (!pendingPreview) return
    const { turnId } = pendingPreview
    setMessages((prev) =>
      prev.map((turn) => (turn.id === turnId ? { ...turn, status: 'rejected' } : turn)),
    )
    setPendingPreview(null)
  }, [pendingPreview])

  const selectGeneratedDiagram = useCallback((createdIds: string[]) => {
    const store = useCanvasStore.getState()
    const createdSet = new Set(createdIds)
    const liveIds = store.objects
      .filter((object) => !object.locked && createdSet.has(object.id))
      .map((object) => object.id)
    if (liveIds.length === 0) return 0
    store.setSelectedIds(liveIds)
    store.setActiveTool('select')
    return liveIds.length
  }, [])

  return {
    isOpen,
    setIsOpen,
    mode,
    setMode,
    diagramType,
    setDiagramType,
    prompt,
    setPrompt,
    messages,
    isGenerating,
    error,
    setError,
    pendingPreview,
    canRegenerate: Boolean(lastRun) && !isGenerating,
    submitPrompt,
    cancel,
    regenerate,
    approvePreview,
    rejectPreview,
    selectGeneratedDiagram,
  }
}
