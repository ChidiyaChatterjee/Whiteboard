import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, ArrowUpDown, Copy, Grid2X2, LayoutTemplate, MoreHorizontal, Pencil, Plus, Search, Settings, Trash2, X } from 'lucide-react'
import {
  createBoard,
  duplicateBoardDocument,
  getUniqueSequentialTitle,
  hasLocalBoardsCache,
  loadBoards,
  reconcileBoardsWithPersisted,
  saveBoards,
  upsertBoard,
} from '../../../services/boardStorage'
import {
  deletePersistedBoard,
  loadPersistedBoards,
  savePersistedBoard,
  savePersistedBoards,
} from '../../../services/persistence'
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
          r={Math.max((object.strokeWidth || 2) * 0.6, 1.2)}
          fill={stroke}
        />
      )
    }
    if (freehandPoints.length >= 2) {
      const pairs = freehandPoints.map((point) => `${object.x + point.x},${object.y + point.y}`)
      return (
        <polyline
          key={object.id}
          points={pairs.join(' ')}
          fill="none"
          stroke={stroke}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )
    }
  }

  if (object.type === 'text') {
    return (
      <line
        key={object.id}
        x1={bounds.x}
        y1={bounds.y + bounds.height / 2}
        x2={bounds.x + Math.max(bounds.width, 16)}
        y2={bounds.y + bounds.height / 2}
        stroke="#42556E"
        strokeDasharray="4 3"
      />
    )
  }

  return (
    <rect
      key={object.id}
      x={bounds.x}
      y={bounds.y}
      width={Math.max(bounds.width, 1)}
      height={Math.max(bounds.height, 1)}
      rx="2"
      fill={object.type === 'sticky' ? '#E9C86A' : object.type === 'frame' ? 'none' : fill}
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

export function DashboardPage() {
  const navigate = useNavigate()
  const [boards, setBoards] = useState(loadBoards)
  const [query, setQuery] = useState('')
  const [sortOrder, setSortOrder] = useState<'recent' | 'title'>('recent')
  const [storageError, setStorageError] = useState<string | null>(null)
  const [menuId, setMenuId] = useState<string | null>(null)
  const deletedIdsRef = useRef<Set<string>>(new Set())
  const creatingRef = useRef(false)

  useEffect(() => {
    let cancelled = false
    const hasLocalCache = hasLocalBoardsCache()
    loadPersistedBoards()
      .then((persisted) => {
        if (cancelled) return
        const currentLocal = loadBoards()
        const next = reconcileBoardsWithPersisted(
          currentLocal,
          persisted,
          hasLocalCache,
          deletedIdsRef.current,
        )
        if (!hasLocalCache && next.length) {
          saveBoards(next)
          setBoards(next)
        } else if (hasLocalCache) {
          const localById = new Map(currentLocal.map((item) => [item.id, item]))
          const changed =
            next.length !== currentLocal.length ||
            next.some((item) => localById.get(item.id)?.updatedAt !== item.updatedAt)
          if (changed) {
            saveBoards(next)
            setBoards(next)
          }
          const persistedIds = new Set(persisted.map((item) => item.id))
          const missingInDb = next.filter((item) => !persistedIds.has(item.id))
          if (missingInDb.length) {
            void savePersistedBoards(missingInDb).catch(() => {
              if (!cancelled) {
                setStorageError('Using cached boards; browser database sync failed.')
              }
            })
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setStorageError('Browser database unavailable; using local session cache.')
        }
      })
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

  const visibleBoards = useMemo(() => {
    const filtered = boards.filter((board) => board.title.toLowerCase().includes(query.toLowerCase()))
    if (sortOrder === 'title') {
      return [...filtered].sort((a, b) => a.title.localeCompare(b.title))
    }
    return filtered
  }, [boards, query, sortOrder])

  const newBoard = () => {
    if (creatingRef.current) return
    creatingRef.current = true
    window.setTimeout(() => {
      creatingRef.current = false
    }, 250)
    const title = getUniqueSequentialTitle('Untitled board', boards)
    const board = createBoard(title)
    const next = upsertBoard(board)
    setBoards(next)
    void savePersistedBoard(board).catch(() => {
      setStorageError('Board created locally, but database sync failed.')
    })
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
    const updated = { ...current, title, updatedAt: new Date().toISOString() }
    const next = boards.map((board) => (board.id === boardId ? updated : board))
    saveBoards(next)
    setBoards(next)
    void savePersistedBoard(updated).catch(() => {
      setStorageError('Rename saved in this browser, but database sync failed.')
    })
    setMenuId(null)
  }

  const duplicateBoard = (boardId: string) => {
    const current = boards.find((board) => board.id === boardId)
    if (!current) return
    const copy = duplicateBoardDocument(current, boards)
    const next = upsertBoard(copy)
    setBoards(next)
    void savePersistedBoard(copy).catch(() => {
      setStorageError('Duplicate saved in this browser, but database sync failed.')
    })
    setMenuId(null)
  }

  const deleteBoard = (boardId: string) => {
    if (!window.confirm('Delete this board?')) return
    deletedIdsRef.current.add(boardId)
    const next = boards.filter((board) => board.id !== boardId)
    saveBoards(next)
    setBoards(next)
    void deletePersistedBoard(boardId).catch(() => {
      setStorageError('Board removed from list, but database cleanup failed.')
    })
    setMenuId(null)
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
                <span>BLANK SHEET // READY</span>
              </div>
            )}
          </div>
          <div className="board-row-details">
            <div className="board-row-copy">
              <strong>{board.title}</strong>
              <span>
                EDITED {formatEditedDate(board.updatedAt)} · {board.objects.length === 1 ? '1 ELEMENT' : `${board.objects.length} ELEMENTS`}
              </span>
            </div>
            <span className="board-open-action">OPEN <ArrowRight size={14} /></span>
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
            <Grid2X2 size={16} />
            <span className="sidebar-nav-label">Boards</span>
            <span className="sidebar-index" aria-hidden="true">01</span>
          </button>
          <button type="button" onClick={() => navigate('/templates')}>
            <LayoutTemplate size={16} />
            <span className="sidebar-nav-label">Templates</span>
            <span className="sidebar-index" aria-hidden="true">02</span>
          </button>
        </nav>
        <div className="sidebar-spacer" />
        <button className="sidebar-settings" type="button" onClick={() => navigate('/settings')}>
          <Settings size={16} />
          <span>Settings</span>
        </button>
      </aside>

      <section className="dashboard-content">
        <header className="dashboard-header">
          <div>
            <span className="section-kicker">Workspace / Personal</span>
            <h1>Boards</h1>
          </div>
          <button className="command-primary" type="button" onClick={newBoard}>
            <Plus size={16} /> New board
          </button>
        </header>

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
