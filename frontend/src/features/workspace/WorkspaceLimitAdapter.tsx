import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { X } from 'lucide-react'
import {
  getSessionUser,
  getWorkspaceScope,
  subscribeWorkspaceScope,
  type WorkspaceScope,
} from '../../services/authService'
import { loadBoards, upsertBoard } from '../../services/boardStorage'
import { useCanvasStore } from '../../stores/canvasStore'
import type { CanvasObject } from '../../types/canvas'
import { fetchAccountBoards, upsertAccountBoard } from './boardApi'
import { GUEST_MAX_BOARDS, GUEST_MAX_ELEMENTS_PER_BOARD } from './limits'
import { AiAssistantDrawer } from '../ai-agent/components/AiAssistantDrawer'

interface CanvasSnapshot {
  objects: CanvasObject[]
  history: CanvasObject[][]
  future: CanvasObject[][]
}

export function WorkspaceLimitAdapter({ children }: { children: ReactNode }) {
  const { id } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const isSharedView = location.pathname.startsWith('/shared/')
  const [scope, setScope] = useState<WorkspaceScope>(() => getWorkspaceScope())
  const [sessionResolved, setSessionResolved] = useState(false)
  const [elementLimitReached, setElementLimitReached] = useState(false)
  const lastValidSnapshotRef = useRef<CanvasSnapshot>({
    objects: [],
    history: [],
    future: [],
  })

  useEffect(() => subscribeWorkspaceScope(() => setScope(getWorkspaceScope())), [])

  useEffect(() => {
    let cancelled = false
    getSessionUser()
      .then(async (user) => {
        if (cancelled) return
        if (user) {
          const accountScope: WorkspaceScope = { mode: 'account', userId: user.id }
          const existingLocal = loadBoards(accountScope)
          if (id && !existingLocal.some((item) => item.id === id)) {
            try {
              const serverBoards = await fetchAccountBoards()
              if (cancelled) return
              const match = serverBoards.find((item) => item.id === id)
              if (match) {
                upsertBoard(match, accountScope)
              }
            } catch {
              // Keep local account scope if backend sync is temporarily unreachable
            }
          }
        }
        setSessionResolved(true)
      })
      .catch(() => {
        if (!cancelled) setSessionResolved(true)
      })
    return () => {
      cancelled = true
    }
  }, [id])

  useEffect(() => {
    const initial = useCanvasStore.getState()
    if (scope.mode === 'guest' && initial.objects.length > GUEST_MAX_ELEMENTS_PER_BOARD) {
      const clamped = initial.objects.slice(0, GUEST_MAX_ELEMENTS_PER_BOARD)
      lastValidSnapshotRef.current = {
        objects: clamped,
        history: initial.history,
        future: initial.future,
      }
      useCanvasStore.setState({ objects: clamped })
      window.setTimeout(() => setElementLimitReached(true), 0)
    } else {
      lastValidSnapshotRef.current = {
        objects: initial.objects,
        history: initial.history,
        future: initial.future,
      }
    }

    let reverting = false
    let syncTimer: number | undefined
    let lastObservedObjects = initial.objects
    const unsubscribe = useCanvasStore.subscribe((state) => {
      if (reverting || state.objects === lastObservedObjects) return
      lastObservedObjects = state.objects

      if (scope.mode === 'guest' && state.objects.length > GUEST_MAX_ELEMENTS_PER_BOARD) {
        reverting = true
        try {
          useCanvasStore.setState({
            objects: lastValidSnapshotRef.current.objects,
            history: lastValidSnapshotRef.current.history,
            future: lastValidSnapshotRef.current.future,
            selectedIds: [],
          })
        } finally {
          reverting = false
        }
        setElementLimitReached(true)
        return
      }

      lastValidSnapshotRef.current = {
        objects: state.objects,
        history: state.history,
        future: state.future,
      }

      if (scope.mode === 'account' && id && !isSharedView) {
        window.clearTimeout(syncTimer)
        syncTimer = window.setTimeout(() => {
          const currentBoard = loadBoards(scope).find((board) => board.id === id)
          if (currentBoard) {
            void upsertAccountBoard({
              ...currentBoard,
              objects: state.objects,
              updatedAt: new Date().toISOString(),
            }).catch(() => {})
          }
        }, 900)
      }
    })

    return () => {
      window.clearTimeout(syncTimer)
      unsubscribe()
    }
  }, [id, isSharedView, scope])

  if (!sessionResolved) {
    return (
      <main className="adapter-gate-page" role="status" aria-live="polite">
        <div className="adapter-gate-card">
          <span className="section-kicker">Workspace</span>
          <h1>Loading board…</h1>
        </div>
      </main>
    )
  }

  const existingGuestBoards =
    !isSharedView && scope.mode === 'guest' && id ? loadBoards({ mode: 'guest' }) : []
  const boardBlockedByGuestLimit =
    !isSharedView &&
    scope.mode === 'guest' &&
    Boolean(id) &&
    !existingGuestBoards.some((board) => board.id === id) &&
    existingGuestBoards.length >= GUEST_MAX_BOARDS

  if (boardBlockedByGuestLimit) {
    return (
      <main className="adapter-gate-page">
        <div className="adapter-gate-card" role="alert">
          <span className="section-kicker">Guest Limit</span>
          <h1>Maximum of {GUEST_MAX_BOARDS} guest boards reached.</h1>
          <p>
            Guest workspaces store up to {GUEST_MAX_BOARDS} boards locally with up to{' '}
            {GUEST_MAX_ELEMENTS_PER_BOARD} elements each. Delete an existing guest board or sign in
            for unlimited account boards.
          </p>
          <div className="adapter-gate-actions">
            <button className="command-primary" type="button" onClick={() => navigate('/signup')}>
              Create free account
            </button>
            <button className="adapter-secondary-btn" type="button" onClick={() => navigate('/login')}>
              Sign in
            </button>
            <button
              className="adapter-secondary-btn"
              type="button"
              onClick={() => navigate('/dashboard')}
            >
              Back to guest boards
            </button>
          </div>
        </div>
      </main>
    )
  }

  return (
    <>
      {children}
      {!isSharedView && (
        <AiAssistantDrawer
          scope={scope}
          onGuestLimitExceeded={() => setElementLimitReached(true)}
        />
      )}
      {scope.mode === 'guest' && elementLimitReached && (
        <aside className="adapter-limit-banner" role="alert" aria-live="assertive">
          <div className="adapter-limit-copy">
            <strong>
              Guest element limit reached ({GUEST_MAX_ELEMENTS_PER_BOARD} /{' '}
              {GUEST_MAX_ELEMENTS_PER_BOARD}).
            </strong>
            <span>
              Delete an element to add another, or sign up / log in for unlimited canvas elements.
            </span>
          </div>
          <div className="adapter-limit-actions">
            <button className="command-primary" type="button" onClick={() => navigate('/signup')}>
              Sign up
            </button>
            <button className="adapter-secondary-btn" type="button" onClick={() => navigate('/login')}>
              Sign in
            </button>
            <button
              type="button"
              className="adapter-dismiss-btn"
              aria-label="Dismiss element limit notice"
              onClick={() => setElementLimitReached(false)}
            >
              <X size={14} />
            </button>
          </div>
        </aside>
      )}
    </>
  )
}
