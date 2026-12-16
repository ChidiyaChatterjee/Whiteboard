import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, ArrowUpDown, Copy, MoreHorizontal, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import { AnimatedNavIcon } from '../../../components/ui/AnimatedNavIcon'
import {
  AuthApiError,
  getSessionUser,
  getWorkspaceScope,
  logoutUser,
  setWorkspaceScope,
  type AuthUser,
  type WorkspaceScope,
} from '../../../services/authService'
import {
  GuestLimitError,
  assertCanCreateBoard,
  clearLegacyLocalBoards,
  createBoard,
  deduplicateBoards,
  duplicateBoardDocument,
  getUniqueSequentialTitle,
  hasLocalBoardsCache,
  loadBoards,
  loadGuestBoardsSnapshot,
  loadLegacyLocalBoards,
  reconcileBoardsWithPersisted,
  saveBoards,
  stampBoardScope,
  upsertBoard,
} from '../../../services/boardStorage'
import {
  clearLegacyPersistedBoards,
  deletePersistedBoard,
  loadLegacyPersistedBoards,
  loadPersistedBoards,
  savePersistedBoard,
  savePersistedBoards,
} from '../../../services/persistence'
import {
  deleteAccountBoard,
  fetchAccountBoards,
  upsertAccountBoard,
} from '../../workspace/boardApi'
import { GUEST_MAX_BOARDS, GUEST_MAX_ELEMENTS_PER_BOARD } from '../../workspace/limits'
import { readFreehandPoints } from '../../canvas/geometry/freehand'
import { getObjectBounds } from '../../canvas/geometry/objectGeometry'
import type { BoardDocument } from '../../../types/canvas'

function getBoardPreview(board: BoardDocument) {
  const objects = board.objects.map((object) => ({ object, bounds: getObjectBounds(object) }))
  if (!objects.length) return { viewBox: '0 0 100 60', objects }

  const minX = Math.min(...objects.map(({ bounds }) => bounds.x))
  const minY = Math.min(...objects.map(({ bounds }) => bounds.y))
  const maxX = Math.max(...objects.map(({ bounds }) => bounds.x + bounds.width))
  const maxY = Math.max(...objects.map(({ bounds }) => bounds.y + bounds.height))
  const width = Math.max(maxX - minX, 24)
  const height = Math.max(maxY - minY, 24)
  const padding = Math.max(width, height) * 0.12
  const x = (minX + maxX - width) / 2 - padding
  const y = (minY + maxY - height) / 2 - padding

  return {
    viewBox: `${x} ${y} ${width + padding * 2} ${height + padding * 2}`,
    objects,
  }
}

function renderPreviewObject(object: BoardDocument['objects'][number], bounds: ReturnType<typeof getObjectBounds>) {
  const stroke = object.stroke && object.stroke !== 'transparent' ? object.stroke : '#08090B'
  const fill = object.fill && object.fill !== 'transparent' ? object.fill : 'rgba(8, 9, 11, 0.05)'

  if (object.type === 'ellipse') {
    return (
      <ellipse
        key={object.id}
        cx={bounds.x + bounds.width / 2}
        cy={bounds.y + bounds.height / 2}
        rx={Math.max(bounds.width / 2, 1)}
        ry={Math.max(bounds.height / 2, 1)}
        fill={fill}
        stroke={stroke}
      />
    )
  }

  if (object.type === 'diamond') {
    const cx = bounds.x + bounds.width / 2
    const cy = bounds.y + bounds.height / 2
    const points = `${cx},${bounds.y} ${bounds.x + bounds.width},${cy} ${cx},${bounds.y + bounds.height} ${bounds.x},${cy}`
    return <polygon key={object.id} points={points} fill={fill} stroke={stroke} />
  }

  if (object.type === 'line' || object.type === 'arrow') {
    const pts = object.points ?? [0, 0, object.width, object.height]
    return (
      <line
        key={object.id}
        x1={object.x + pts[0]}
        y1={object.y + pts[1]}
        x2={object.x + pts[2]}
        y2={object.y + pts[3]}
        stroke={stroke}
      />
    )
  }

  if (object.type === 'freehand') {
    const freehandPoints = readFreehandPoints(object)
    if (freehandPoints.length === 1) {
      return (
        <circle
          key={object.id}
          cx={object.x + freehandPoints[0].x}
          cy={object.y + freehandPoints[0].y}
          r={Math.max(object.strokeWidth / 2, 1)}
          fill={stroke}
        />
      )
    }
    const points = freehandPoints
      .map((point) => `${object.x + point.x},${object.y + point.y}`)
      .join(' ')
    return <polyline key={object.id} points={points} fill="none" stroke={stroke} strokeLinecap="round" strokeLinejoin="round" />
  }

  if (object.type === 'text') {
    return (
      <rect
        key={object.id}
        x={bounds.x}
        y={bounds.y}
        width={Math.max(bounds.width, 16)}
        height={Math.max(bounds.height, 8)}
        rx={2}
        fill="rgba(8, 9, 11, 0.16)"
      />
    )
  }

  return (
    <rect
      key={object.id}
      x={bounds.x}
      y={bounds.y}
      width={Math.max(bounds.width, 12)}
      height={Math.max(bounds.height, 12)}
      rx={object.type === 'sticky' ? 4 : 2}
      fill={fill}
      stroke={stroke}
      strokeDasharray={object.type === 'frame' ? '6 4' : undefined}
    />
  )
}

function formatEditedDate(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'DATE UNKNOWN'
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

function mergeServerAndLocalBoards(
  localBoards: BoardDocument[],
  serverBoards: BoardDocument[],
  excludedIds: ReadonlySet<string>,
  scope: WorkspaceScope,
): { merged: BoardDocument[]; unsyncedToUpload: BoardDocument[] } {
  const localById = new Map(localBoards.map((board) => [board.id, board]))
  const serverById = new Map(serverBoards.map((board) => [board.id, board]))
  const unsyncedToUpload: BoardDocument[] = []
  const combined: BoardDocument[] = []

  for (const server of serverBoards) {
    if (excludedIds.has(server.id)) continue
    const local = localById.get(server.id)
    if (local && Date.parse(local.updatedAt) > Date.parse(server.updatedAt)) {
      const stamped = stampBoardScope(local, scope)
      combined.push(stamped)
      unsyncedToUpload.push(stamped)
    } else {
      combined.push(stampBoardScope(server, scope))
    }
  }

  for (const local of localBoards) {
    if (excludedIds.has(local.id)) continue
    if (!serverById.has(local.id)) {
      const stamped = stampBoardScope(local, scope)
      combined.push(stamped)
      unsyncedToUpload.push(stamped)
    }
  }

  const deduped = deduplicateBoards(combined)
  deduped.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
  return { merged: deduped, unsyncedToUpload }
}

export function DashboardPage() {
  const navigate = useNavigate()
  const [boards, setBoards] = useState<BoardDocument[]>(() => loadBoards(getWorkspaceScope()))
  const [query, setQuery] = useState('')
  const [sortOrder, setSortOrder] = useState<'recent' | 'title'>('recent')
  const [storageError, setStorageError] = useState<string | null>(null)
  const [guestLimitPrompt, setGuestLimitPrompt] = useState<string | null>(null)
  const [menuId, setMenuId] = useState<string | null>(null)
  const [sessionUser, setSessionUser] = useState<AuthUser | null>(null)
  const [authReady, setAuthReady] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [legacyBoardsCount, setLegacyBoardsCount] = useState(0)
  const [guestImportCount, setGuestImportCount] = useState(0)
  const [importingBoards, setImportingBoards] = useState(false)
  const deletedIdsRef = useRef<Set<string>>(new Set())
  const creatingRef = useRef(false)

  useEffect(() => {
    let cancelled = false

    const hydrate = async () => {
      const user = await getSessionUser().catch(() => null)
      if (cancelled) return

      const activeScope: WorkspaceScope = user
        ? { mode: 'account', userId: user.id }
        : { mode: 'guest' }

      setSessionUser(user)
      setAuthReady(true)

      const hasLocalCache = hasLocalBoardsCache(activeScope)
      const localInitial = loadBoards(activeScope)
      setBoards(localInitial)

      let reconciledLocal = localInitial
      try {
        const persisted = await loadPersistedBoards(activeScope)
        if (cancelled) return
        const currentLocal = loadBoards(activeScope)
        reconciledLocal = reconcileBoardsWithPersisted(
          currentLocal,
          persisted,
          hasLocalCache,
          deletedIdsRef.current,
        )
        if (!hasLocalCache && reconciledLocal.length) {
          saveBoards(reconciledLocal, activeScope)
          setBoards(reconciledLocal)
        } else if (hasLocalCache) {
          const localById = new Map(currentLocal.map((item) => [item.id, item]))
          const changed =
            reconciledLocal.length !== currentLocal.length ||
            reconciledLocal.some((item) => localById.get(item.id)?.updatedAt !== item.updatedAt)
          if (changed) {
            saveBoards(reconciledLocal, activeScope)
            setBoards(reconciledLocal)
          }
          const persistedIds = new Set(persisted.map((item) => item.id))
          const missingInDb = reconciledLocal.filter((item) => !persistedIds.has(item.id))
          if (missingInDb.length) {
            void savePersistedBoards(missingInDb, activeScope).catch(() => {
              if (!cancelled) {
                setStorageError('Using cached boards; browser database sync failed.')
              }
            })
          }
        }
      } catch {
        if (!cancelled) {
          setStorageError('Browser database unavailable; using local session cache.')
        }
      }

      if (user) {
        try {
          const serverBoards = await fetchAccountBoards()
          if (cancelled) return
          const { merged, unsyncedToUpload } = mergeServerAndLocalBoards(
            reconciledLocal,
            serverBoards,
            deletedIdsRef.current,
            activeScope,
          )
          saveBoards(merged, activeScope)
          setBoards(merged)
          void savePersistedBoards(merged, activeScope).catch(() => {})
          for (const unsynced of unsyncedToUpload) {
            void upsertAccountBoard(unsynced).catch(() => {
              if (!cancelled) {
                setStorageError('Some local account edits could not sync to the server yet.')
              }
            })
          }
        } catch (error) {
          if (cancelled) return
          if (error instanceof AuthApiError && (error.status === 401 || error.status === 403)) {
            setWorkspaceScope({ mode: 'guest' })
            setSessionUser(null)
            setBoards(loadBoards({ mode: 'guest' }))
          } else {
            setStorageError('Could not reach board server; showing your saved account boards.')
          }
        }
        setGuestImportCount(loadGuestBoardsSnapshot().length)
      } else {
        setGuestImportCount(0)
      }

      const legacyLocal = loadLegacyLocalBoards()
      const legacyIdb = await loadLegacyPersistedBoards().catch(() => [])
      if (!cancelled) {
        const mergedLegacy = deduplicateBoards([...legacyLocal, ...legacyIdb])
        setLegacyBoardsCount(mergedLegacy.length)
      }
    }

    void hydrate()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!menuId) return
    const handlePointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest('.board-row-menu, .board-context-menu')
      ) {
        return
      }
      setMenuId(null)
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuId(null)
    }
    window.addEventListener('pointerdown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [menuId])

  const activeScope: WorkspaceScope = useMemo(
    () => (sessionUser ? { mode: 'account', userId: sessionUser.id } : { mode: 'guest' }),
    [sessionUser],
  )

  const visibleBoards = useMemo(() => {
    const filtered = boards.filter((board) => board.title.toLowerCase().includes(query.toLowerCase()))
    if (sortOrder === 'title') {
      return [...filtered].sort((a, b) => a.title.localeCompare(b.title))
    }
    return filtered
  }, [boards, query, sortOrder])

  const newBoard = () => {
    if (creatingRef.current) return
    try {
      assertCanCreateBoard(boards, activeScope)
    } catch (error) {
      if (error instanceof GuestLimitError) {
        setGuestLimitPrompt(error.message)
        return
      }
      throw error
    }

    creatingRef.current = true
    window.setTimeout(() => {
      creatingRef.current = false
    }, 250)

    const title = getUniqueSequentialTitle('Untitled board', boards)
    const board = stampBoardScope(createBoard(title), activeScope)
    const next = upsertBoard(board, activeScope)
    setBoards(next)
    setGuestLimitPrompt(null)
    void savePersistedBoard(board, activeScope).catch(() => {
      setStorageError('Board created locally, but database sync failed.')
    })
    if (sessionUser) {
      void upsertAccountBoard(board).catch(() => {
        setStorageError('Board saved locally; server sync will retry later.')
      })
    }
    navigate(`/board/${board.id}`)
  }

  const renameBoard = (boardId: string) => {
    const current = boards.find((board) => board.id === boardId)
    if (!current) return
    const requested = window.prompt('Board name', current.title)?.trim()
    if (!requested) return
    const title = getUniqueSequentialTitle(
      requested,
      boards.filter((board) => board.id !== boardId),
    )
    const updated = stampBoardScope(
      { ...current, title, updatedAt: new Date().toISOString() },
      activeScope,
    )
    const next = boards.map((board) => (board.id === boardId ? updated : board))
    saveBoards(next, activeScope)
    setBoards(next)
    void savePersistedBoard(updated, activeScope).catch(() => {
      setStorageError('Rename saved in this browser, but database sync failed.')
    })
    if (sessionUser) {
      void upsertAccountBoard(updated).catch(() => {
        setStorageError('Rename saved locally; server sync failed.')
      })
    }
    setMenuId(null)
  }

  const duplicateBoard = (boardId: string) => {
    const current = boards.find((board) => board.id === boardId)
    if (!current) return
    try {
      assertCanCreateBoard(boards, activeScope)
    } catch (error) {
      if (error instanceof GuestLimitError) {
        setGuestLimitPrompt(error.message)
        setMenuId(null)
        return
      }
      throw error
    }

    const copy = stampBoardScope(duplicateBoardDocument(current, boards), activeScope)
    const next = upsertBoard(copy, activeScope)
    setBoards(next)
    setGuestLimitPrompt(null)
    void savePersistedBoard(copy, activeScope).catch(() => {
      setStorageError('Duplicate saved in this browser, but database sync failed.')
    })
    if (sessionUser) {
      void upsertAccountBoard(copy).catch(() => {
        setStorageError('Duplicate saved locally; server sync failed.')
      })
    }
    setMenuId(null)
  }

  const deleteBoard = (boardId: string) => {
    if (!window.confirm('Delete this board?')) return
    deletedIdsRef.current.add(boardId)
    const next = boards.filter((board) => board.id !== boardId)
    saveBoards(next, activeScope)
    setBoards(next)
    setGuestLimitPrompt(null)
    void deletePersistedBoard(boardId, activeScope).catch(() => {
      setStorageError('Board removed from list, but database cleanup failed.')
    })
    if (sessionUser) {
      void deleteAccountBoard(boardId).catch(() => {
        setStorageError('Board removed locally; server delete failed.')
      })
    }
    setMenuId(null)
  }

  const handleSignOut = async () => {
    setSigningOut(true)
    try {
      await logoutUser()
    } catch {
      setWorkspaceScope({ mode: 'guest' })
    } finally {
      deletedIdsRef.current.clear()
      setSessionUser(null)
      setQuery('')
      setMenuId(null)
      setStorageError(null)
      setGuestLimitPrompt(null)
      setGuestImportCount(0)
      const guestLocal = loadBoards({ mode: 'guest' })
      setBoards(guestLocal)
      void loadPersistedBoards({ mode: 'guest' })
        .then((persistedGuest) => {
          const reconciled = reconcileBoardsWithPersisted(
            loadBoards({ mode: 'guest' }),
            persistedGuest,
            hasLocalBoardsCache({ mode: 'guest' }),
          )
          saveBoards(reconciled, { mode: 'guest' })
          setBoards(reconciled)
        })
        .catch(() => {})
      setSigningOut(false)
    }
  }

  const handleImportLegacyBoards = async () => {
    if (importingBoards) return
    setImportingBoards(true)
    try {
      const legacyLocal = loadLegacyLocalBoards()
      const legacyIdb = await loadLegacyPersistedBoards().catch(() => [])
      const legacyAll = deduplicateBoards([...legacyLocal, ...legacyIdb])
      if (!legacyAll.length) {
        setLegacyBoardsCount(0)
        return
      }

      const availableSlots =
        activeScope.mode === 'guest'
          ? Math.max(0, GUEST_MAX_BOARDS - boards.length)
          : legacyAll.length

      if (activeScope.mode === 'guest' && availableSlots === 0) {
        setGuestLimitPrompt(
          `Guest mode is already at ${GUEST_MAX_BOARDS} / ${GUEST_MAX_BOARDS} boards. Sign up or log in to import your previous boards.`,
        )
        return
      }

      const toImport = legacyAll.slice(0, availableSlots).map((item) =>
        stampBoardScope(
          {
            ...item,
            objects:
              activeScope.mode === 'guest'
                ? item.objects.slice(0, GUEST_MAX_ELEMENTS_PER_BOARD)
                : item.objects,
          },
          activeScope,
        ),
      )

      const merged = deduplicateBoards([...toImport, ...boards])
      saveBoards(merged, activeScope)
      setBoards(merged)
      await savePersistedBoards(toImport, activeScope).catch(() => {})
      if (sessionUser) {
        for (const imported of toImport) {
          await upsertAccountBoard(imported).catch(() => {})
        }
      }

      const importedIds = toImport.map((item) => item.id)
      if (importedIds.length === legacyAll.length) {
        clearLegacyLocalBoards()
        await clearLegacyPersistedBoards().catch(() => {})
        setLegacyBoardsCount(0)
      } else {
        await clearLegacyPersistedBoards(importedIds).catch(() => {})
        setLegacyBoardsCount(legacyAll.length - importedIds.length)
      }
    } finally {
      setImportingBoards(false)
    }
  }

  const handleImportGuestBoardsToAccount = async () => {
    if (!sessionUser || importingBoards) return
    setImportingBoards(true)
    try {
      const guestBoards = loadGuestBoardsSnapshot()
      if (!guestBoards.length) {
        setGuestImportCount(0)
        return
      }
      const existingIds = new Set(boards.map((b) => b.id))
      const copies = guestBoards.map((guestBoard) => {
        const cloned = existingIds.has(guestBoard.id)
          ? duplicateBoardDocument(guestBoard, boards)
          : { ...guestBoard, id: crypto.randomUUID() }
        return stampBoardScope(cloned, activeScope)
      })
      const merged = deduplicateBoards([...copies, ...boards])
      saveBoards(merged, activeScope)
      setBoards(merged)
      await savePersistedBoards(copies, activeScope).catch(() => {})
      for (const copy of copies) {
        await upsertAccountBoard(copy).catch(() => {})
      }
      setGuestImportCount(0)
    } finally {
      setImportingBoards(false)
    }
  }

  const renderBoardCard = (board: BoardDocument, isFeatured: boolean) => {
    const preview = getBoardPreview(board)
    const isMenuOpen = menuId === board.id
    return (
      <div
        className={`board-row ${isFeatured ? 'is-featured' : 'board-card'}${isMenuOpen ? ' has-menu' : ''}`}
        key={board.id}
      >
        <button
          className="board-row-open"
          type="button"
          onClick={() => navigate(`/board/${board.id}`)}
          aria-label={`Open ${board.title}`}
        >
          <div className="board-thumbnail" aria-hidden="true">
            {preview.objects.length ? (
              <svg
                className="board-thumbnail-art"
                viewBox={preview.viewBox}
                preserveAspectRatio="xMidYMid meet"
              >
                {preview.objects.slice(0, 20).map(({ object, bounds }) => renderPreviewObject(object, bounds))}
              </svg>
            ) : (
              <div className="board-thumbnail-empty">
                <span />
              </div>
            )}
          </div>
          <div className="board-row-details">
            <div className="board-row-copy">
              <strong>{board.title}</strong>
              <span className="board-meta">
                <span>EDITED {formatEditedDate(board.updatedAt)}</span>
                <span>
                  {board.objects.length} {board.objects.length === 1 ? 'ELEMENT' : 'ELEMENTS'}
                </span>
              </span>
            </div>
            <span className="board-open-action">
              Open <ArrowRight size={13} />
            </span>
          </div>
        </button>
        <button
          className="board-row-menu"
          type="button"
          aria-label={`Actions for ${board.title}`}
          aria-haspopup="menu"
          aria-expanded={isMenuOpen}
          onClick={() => setMenuId(isMenuOpen ? null : board.id)}
        >
          <MoreHorizontal size={16} />
        </button>
        {isMenuOpen && (
          <div className="board-context-menu" role="menu">
            <button type="button" role="menuitem" onClick={() => renameBoard(board.id)}>
              <Pencil size={14} /> Rename
            </button>
            <button type="button" role="menuitem" onClick={() => duplicateBoard(board.id)}>
              <Copy size={14} /> Duplicate
            </button>
            <button type="button" role="menuitem" onClick={() => deleteBoard(board.id)}>
              <Trash2 size={14} /> Delete
            </button>
          </div>
        )}
      </div>
    )
  }

  const featuredBoard = visibleBoards[0]
  const remainingBoards = visibleBoards.slice(1)

  return (
    <main className="app-page dashboard-page">
      <aside className="app-sidebar">
        <button className="app-wordmark" type="button" onClick={() => navigate('/dashboard')}>
          <span />
          WHITEBOARD
        </button>
        <nav aria-label="Primary navigation">
          <button className="is-active" type="button" onClick={() => navigate('/dashboard')}>
            <AnimatedNavIcon kind="boards" active />
            <span className="sidebar-nav-label">Boards</span>
            <span className="sidebar-index" aria-hidden="true">01</span>
          </button>
          <button type="button" onClick={() => navigate('/templates')}>
            <AnimatedNavIcon kind="templates" />
            <span className="sidebar-nav-label">Templates</span>
            <span className="sidebar-index" aria-hidden="true">02</span>
          </button>
        </nav>
        <div className="sidebar-spacer" />
        <div className="sidebar-account">
          {sessionUser ? (
            <>
              <span className="sidebar-account-email" title={sessionUser.email}>
                {sessionUser.email}
              </span>
              <button
                className="sidebar-session-btn"
                type="button"
                disabled={signingOut}
                onClick={() => {
                  void handleSignOut()
                }}
              >
                <AnimatedNavIcon kind="signout" />
                <span className="sidebar-nav-label">{signingOut ? 'Signing out…' : 'Sign out'}</span>
              </button>
            </>
          ) : (
            <button className="sidebar-session-btn" type="button" onClick={() => navigate('/login')}>
              <AnimatedNavIcon kind="signin" />
              <span className="sidebar-nav-label">Sign in</span>
            </button>
          )}
        </div>
        <button className="sidebar-settings" type="button" onClick={() => navigate('/settings')}>
          <AnimatedNavIcon kind="settings" />
          <span className="sidebar-nav-label">Settings</span>
        </button>
      </aside>

      <section className="dashboard-content">
        <header className="dashboard-header">
          <div>
            <span className="section-kicker">
              {sessionUser ? 'Workspace / Account' : 'Workspace / Guest'}
            </span>
            <h1>Boards</h1>
          </div>
          <button className="command-primary" type="button" onClick={newBoard}>
            <Plus size={16} /> New board
          </button>
        </header>

        {authReady && !sessionUser && (
          <div className="guest-quota-bar">
            <span>
              Guest mode: <strong>{boards.length} / {GUEST_MAX_BOARDS} boards</strong> · up to{' '}
              {GUEST_MAX_ELEMENTS_PER_BOARD} elements per board saved locally.
            </span>
            <div className="guest-quota-actions">
              <button type="button" onClick={() => navigate('/signup')}>
                Create free account
              </button>
              <button type="button" onClick={() => navigate('/login')}>
                Sign in
              </button>
            </div>
          </div>
        )}

        {guestLimitPrompt && (
          <div className="guest-limit-prompt" role="alert">
            <div className="guest-limit-copy">
              <strong>Guest workspace limit reached</strong>
              <p>{guestLimitPrompt}</p>
            </div>
            <div className="guest-limit-actions">
              <button className="command-primary" type="button" onClick={() => navigate('/signup')}>
                Sign up for unlimited boards
              </button>
              <button className="folder-control" type="button" onClick={() => navigate('/login')}>
                Log in
              </button>
              <button
                type="button"
                className="guest-limit-close"
                aria-label="Dismiss limit notice"
                onClick={() => setGuestLimitPrompt(null)}
              >
                <X size={14} />
              </button>
            </div>
          </div>
        )}

        {legacyBoardsCount > 0 && (
          <div className="dashboard-storage-notice" role="status">
            <span>
              Found {legacyBoardsCount} previous local board{legacyBoardsCount === 1 ? '' : 's'} created before account isolation.
            </span>
            <div className="guest-import-actions">
              <button
                type="button"
                className="folder-control"
                disabled={importingBoards}
                onClick={() => {
                  void handleImportLegacyBoards()
                }}
              >
                {importingBoards
                  ? 'Importing…'
                  : sessionUser
                    ? 'Import into my account'
                    : 'Import to Guest workspace'}
              </button>
            </div>
          </div>
        )}

        {sessionUser && guestImportCount > 0 && (
          <div className="dashboard-storage-notice" role="status">
            <span>
              You have {guestImportCount} local guest board{guestImportCount === 1 ? '' : 's'} preserved on this device.
            </span>
            <div className="guest-import-actions">
              <button
                type="button"
                className="folder-control"
                disabled={importingBoards}
                onClick={() => {
                  void handleImportGuestBoardsToAccount()
                }}
              >
                {importingBoards ? 'Importing…' : 'Copy guest boards to account'}
              </button>
              <button
                type="button"
                aria-label="Dismiss guest import prompt"
                onClick={() => setGuestImportCount(0)}
              >
                <X size={13} />
              </button>
            </div>
          </div>
        )}

        <div className="dashboard-toolbar">
          <label className="search-field">
            <Search size={16} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search boards"
              aria-label="Search boards"
            />
          </label>
          <button
            type="button"
            className={`folder-control${sortOrder === 'title' ? ' is-active' : ''}`}
            aria-pressed={sortOrder === 'title'}
            onClick={() => setSortOrder((prev) => (prev === 'recent' ? 'title' : 'recent'))}
          >
            <ArrowUpDown size={14} /> {sortOrder === 'recent' ? 'Sort: Recent' : 'Sort: A–Z'}
          </button>
          <span className="board-count" aria-live="polite">
            {visibleBoards.length.toString().padStart(2, '0')} {visibleBoards.length === 1 ? 'BOARD' : 'BOARDS'}
          </span>
        </div>

        {storageError && (
          <div className="dashboard-storage-notice" role="status">
            <span>{storageError}</span>
            <button
              type="button"
              aria-label="Dismiss storage notice"
              onClick={() => setStorageError(null)}
            >
              <X size={13} />
            </button>
          </div>
        )}

        {visibleBoards.length ? (
          <div className="board-archive">
            {featuredBoard && (
              <>
                <div className="board-archive-divider is-first">
                  <span>{sortOrder === 'recent' ? 'RECENT' : 'ALPHABETICAL'}</span>
                  <span>{sortOrder === 'recent' ? '01 LATEST' : 'A–Z'}</span>
                </div>
                {renderBoardCard(featuredBoard, true)}
              </>
            )}
            {remainingBoards.length > 0 && (
              <>
                <div className="board-archive-divider">
                  <span>BOARD GALLERY</span>
                  <span>{remainingBoards.length.toString().padStart(2, '0')} MORE</span>
                </div>
                <div className="board-list board-gallery" data-count={remainingBoards.length}>
                  {remainingBoards.map((board) => renderBoardCard(board, false))}
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="board-empty">
            <div className="empty-notation">
              {boards.length === 0 ? 'ARCHIVE / EMPTY' : 'SEARCH / NO MATCH'}
            </div>
            <h2>{boards.length === 0 ? 'Start a new line of thought.' : 'No boards found.'}</h2>
            <p>
              {boards.length === 0
                ? 'Create a board, add a few shapes, and turn an idea into a working visual model.'
                : 'Try a different title or clear your search to see all boards.'}
            </p>
            <button
              className="command-primary"
              type="button"
              onClick={boards.length === 0 ? newBoard : () => setQuery('')}
            >
              {boards.length === 0 ? <><Plus size={16} /> Create board</> : 'Clear search'}
            </button>
          </div>
        )}
      </section>
    </main>
  )
}
