import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowRight,
  Braces,
  ChevronDown,
  Code2,
  Download,
  Frame,
  Lock,
  Image as ImageIcon,
  Lasso,
  MousePointerClick,
  Shapes,
  Maximize2,
  Circle,
  Diamond,
  Eraser,
  Hand,
  Minus,
  MousePointer2,
  Pencil,
  Redo2,
  RectangleHorizontal,
  Settings,
  Share2,
  SlidersHorizontal,
  StickyNote,
  TextCursorInput,
  Undo2,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { CanvasStage } from '../components/CanvasStage'
import { MiniMap } from '../components/MiniMap'
import { migrateBoardDocument } from '../../editor/validation/boardDocumentSchema'
import { serializeBoardJson, serializeBoardSvg } from '../../../services/boardExport'
import { loadPersistedBoards, savePersistedBoard } from '../../../services/persistence'
import { useCanvasStore } from '../../../stores/canvasStore'
import { useSettingsStore } from '../../../stores/settingsStore'
import { loadBoards, saveBoards } from '../../../services/boardStorage'
import type { CanvasObject, CanvasTool } from '../../../types/canvas'

const tools: { id: CanvasTool; label: string; icon: typeof MousePointer2 }[] = [
  { id: 'select', label: 'Select', icon: MousePointer2 },
  { id: 'hand', label: 'Hand', icon: Hand },
  { id: 'pencil', label: 'Pencil', icon: Pencil },
  { id: 'rectangle', label: 'Rectangle', icon: RectangleHorizontal },
  { id: 'ellipse', label: 'Ellipse', icon: Circle },
  { id: 'diamond', label: 'Diamond', icon: Diamond },
  { id: 'line', label: 'Line', icon: Minus },
  { id: 'arrow', label: 'Arrow', icon: ArrowRight },
  { id: 'lasso', label: 'Lasso', icon: Lasso },
  { id: 'text', label: 'Text', icon: TextCursorInput },
  { id: 'sticky', label: 'Sticky note', icon: StickyNote },
  { id: 'laser', label: 'Laser pointer', icon: MousePointerClick },
  { id: 'eraser', label: 'Eraser', icon: Eraser },
  { id: 'frame', label: 'Frame', icon: Frame },
  { id: 'image', label: 'Image', icon: ImageIcon },
]

const toolGroups: CanvasTool[][] = [
  ['select', 'hand', 'lasso'],
  ['rectangle', 'ellipse', 'diamond'],
  ['line', 'arrow', 'pencil', 'text'],
  ['eraser', 'sticky', 'frame', 'image', 'laser'],
]

const toolShortcuts: Partial<Record<CanvasTool, string>> = {
  select: 'V',
  hand: 'H',
  rectangle: 'R',
  ellipse: 'O',
  arrow: 'A',
  pencil: 'P',
  text: 'T',
  eraser: 'E',
}

const keyToolShortcuts: Partial<Record<string, CanvasTool>> = {
  v: 'select',
  h: 'hand',
  r: 'rectangle',
  o: 'ellipse',
  a: 'arrow',
  p: 'pencil',
  t: 'text',
  e: 'eraser',
}

function exportName(title: string) {
  return title.trim().replace(/[^a-z0-9]+/gi, '-').toLowerCase() || 'board'
}

function downloadFile(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 0)
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable ||
    target.matches('input, textarea, select') ||
    target.closest('[contenteditable="true"]') !== null
}

export function WorkspacePage() {
  const { id } = useParams()
  const location = useLocation()
  const isSharedView = location.pathname.startsWith('/shared/')
  const navigate = useNavigate()
  const [title, setTitle] = useState(() =>
    id ? loadBoards().find((item) => item.id === id)?.title ?? 'Untitled board' : 'Untitled board',
  )
  const [saveState, setSaveState] = useState<'saving' | 'saved' | 'error'>('saved')
  const [inspectorOpen, setInspectorOpen] = useState(false)
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const exportMenuRef = useRef<HTMLDivElement>(null)
  const imageInputRef = useRef<HTMLInputElement>(null)
  const importInputRef = useRef<HTMLInputElement>(null)
  const clipboardRef = useRef<CanvasObject[]>([])
  const saveAttemptRef = useRef(0)
  const [shareNotice, setShareNotice] = useState('')
  const localAutosave = useSettingsStore((state) => state.localAutosave)
  const {
    objects,
    selectedIds,
    activeTool,
    zoom,
    history,
    future,
    setActiveTool,
    undo,
    redo,
    deleteSelected,
    duplicateSelected,
    reset,
    updateSelectedStyle,
    commitObjects,
    alignSelected,
    toggleSelectedLock,
    setSelectedIds,
  } = useCanvasStore()

  useEffect(() => {
    if (!exportOpen) return
    const dismiss = (event: PointerEvent) => {
      if (!exportMenuRef.current?.contains(event.target as Node)) setExportOpen(false)
    }
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExportOpen(false)
    }
    window.addEventListener('pointerdown', dismiss)
    window.addEventListener('keydown', keydown)
    return () => {
      window.removeEventListener('pointerdown', dismiss)
      window.removeEventListener('keydown', keydown)
    }
  }, [exportOpen])

  useLayoutEffect(() => {
    let cancelled = false
    const board = loadBoards().find((item) => item.id === id)
    reset(board?.objects ?? [])
    loadPersistedBoards()
      .then((boards) => {
        if (cancelled || board) return
        const persisted = boards.find((item) => item.id === id)
        if (persisted) {
          setTitle(persisted.title)
          reset(persisted.objects)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setShareNotice('The browser database could not be read. Changes will still be saved to local browser storage.')
        }
      })
    return () => {
      cancelled = true
    }
  }, [id, reset])

  useEffect(() => {
    if (!id || !localAutosave) return
    const attempt = ++saveAttemptRef.current
    const pending = window.setTimeout(() => setSaveState('saving'), 0)
    const timeout = window.setTimeout(() => {
      setSaveState('saving')
      const boards = loadBoards()
      const existing = boards.find((board) => board.id === id)
      const next = existing
        ? boards.map((board) => board.id === id
          ? { ...board, title, objects, updatedAt: new Date().toISOString() }
          : board)
        : [...boards, {
          id,
          title,
          objects,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }]
      const board = next.find((item) => item.id === id)
      try {
        saveBoards(next)
      } catch {
        if (attempt === saveAttemptRef.current) {
          setSaveState('error')
          setShareNotice('Could not save this board to local browser storage. Check available storage and try again.')
        }
        return
      }
      if (!board) return
      savePersistedBoard(board)
        .then(() => {
          if (attempt === saveAttemptRef.current) setSaveState('saved')
        })
        .catch(() => {
          if (attempt === saveAttemptRef.current) {
            setSaveState('error')
            setShareNotice('The board is saved locally, but its browser database backup failed.')
          }
        })
    }, 500)
    return () => {
      window.clearTimeout(pending)
      window.clearTimeout(timeout)
    }
  }, [objects, title, id, localAutosave])

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target) || isEditableTarget(document.activeElement)) return
      if (event.key === 'Delete' || event.key === 'Backspace') {
        deleteSelected()
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'd') {
        event.preventDefault()
        duplicateSelected()
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c') {
        clipboardRef.current = objects.filter((object) => selectedIds.includes(object.id))
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'v') {
        event.preventDefault()
        if (!clipboardRef.current.length) return
        const pasted = clipboardRef.current.map((object) => ({
          ...object,
          id: crypto.randomUUID(),
          x: object.x + 24,
          y: object.y + 24,
        }))
        commitObjects([...objects, ...pasted])
        setSelectedIds(pasted.map((object) => object.id))
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        if (event.shiftKey) redo()
        else undo()
      }
      if (!event.ctrlKey && !event.metaKey && !event.altKey) {
        const shortcutTool = keyToolShortcuts[event.key.toLowerCase()]
        if (shortcutTool) {
          event.preventDefault()
          setActiveTool(shortcutTool)
          return
        }
      }
      if (!event.ctrlKey && !event.metaKey && !event.altKey && /^[1-9]$/.test(event.key)) {
        const shortcuts: CanvasTool[] = [
          'select',
          'hand',
          'pencil',
          'rectangle',
          'ellipse',
          'diamond',
          'line',
          'arrow',
          'text',
        ]
        setActiveTool(shortcuts[Number(event.key) - 1])
      }
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  }, [deleteSelected, duplicateSelected, redo, undo, setActiveTool, objects, selectedIds, commitObjects, setSelectedIds])

  const handleTool = (tool: CanvasTool) => {
    setActiveTool(tool)
    if (tool === 'image') imageInputRef.current?.click()
  }

  const insertLibraryObject = (kind: 'process' | 'decision' | 'terminator' | 'note') => {
    const shape = {
      process: { type: 'rectangle' as const, text: 'Process', width: 180, height: 72, fill: '#FAF9F5', stroke: '#20211F' },
      decision: { type: 'diamond' as const, text: 'Decision', width: 160, height: 100, fill: '#FAF9F5', stroke: '#20211F' },
      terminator: { type: 'ellipse' as const, text: 'Start / end', width: 160, height: 72, fill: '#FAF9F5', stroke: '#20211F' },
      note: { type: 'sticky' as const, text: 'Note', width: 180, height: 140, fill: '#E9C86A', stroke: '#E9C86A' },
    }[kind]
    const object: CanvasObject = {
      id: crypto.randomUUID(),
      ...shape,
      x: 360,
      y: 220,
      rotation: 0,
      strokeWidth: 2,
    }
    commitObjects([...useCanvasStore.getState().objects, object])
    setSelectedIds([object.id])
    setActiveTool('select')
    setLibraryOpen(false)
  }

  const handleImage = (file: File | undefined) => {
    if (!file) return
    if (file.size > 10 * 1024 * 1024) {
      setShareNotice('Images must be smaller than 10 MB.')
      setActiveTool('select')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      const imageObject: CanvasObject = {
        id: crypto.randomUUID(),
        type: 'image',
        x: 360,
        y: 220,
        width: 320,
        height: 220,
        rotation: 0,
        fill: '#FFFEFA',
        stroke: '#252820',
        strokeWidth: 1,
        imageUrl: typeof reader.result === 'string' ? reader.result : undefined,
      }
      commitObjects([...objects, imageObject])
      setActiveTool('select')
    }
    reader.readAsDataURL(file)
  }

  const exportJson = () => {
    const data = serializeBoardJson({ id, title, objects, updatedAt: new Date().toISOString() })
    downloadFile(new Blob([data], { type: 'application/json' }), `${exportName(title)}.whiteboard.json`)
  }

  const exportPng = () => window.dispatchEvent(new CustomEvent('whiteboard:export-png'))
  const adjustZoom = (delta: number) => window.dispatchEvent(
    new CustomEvent('whiteboard:zoom-by', { detail: { delta } }),
  )
  const fitCanvas = () => window.dispatchEvent(new CustomEvent('whiteboard:fit-canvas'))

  const exportSvg = () => {
    try {
      const svg = serializeBoardSvg({ title, objects })
      downloadFile(new Blob([svg], { type: 'image/svg+xml' }), `${exportName(title)}.svg`)
    } catch (error) {
      if (!(error instanceof Error)) throw error
      setShareNotice(`SVG export failed: ${error.message}`)
    }
  }

  const importJson = async (file: File | undefined) => {
    if (!file) return
    if (file.size > 20 * 1024 * 1024) {
      setShareNotice('Import rejected: file exceeds 20 MB.')
      return
    }
    try {
      const parsed = migrateBoardDocument(JSON.parse(await file.text()))
      const seen = new Set<string>()
      const objects = parsed.objects.map((object) => {
        if (!seen.has(object.id)) {
          seen.add(object.id)
          return object
        }
        const unique = { ...object, id: `${object.id}-${crypto.randomUUID()}` }
        seen.add(unique.id)
        return unique
      })
      setTitle(parsed.title)
      commitObjects(objects)
      setShareNotice('Board import applied.')
    } catch {
      setShareNotice('Import rejected: invalid WHITEBOARD document.')
    }
  }

  const createShareLink = async () => {
    const token = id ?? crypto.randomUUID()
    const url = `${window.location.origin}/shared/${token}`
    try {
      await navigator.clipboard.writeText(url)
      setShareNotice('Demo share link copied.')
    } catch {
      setShareNotice(url)
    }
  }

  const selectedObject = selectedIds.length === 1
    ? objects.find((object) => object.id === selectedIds[0])
    : undefined

  return (
    <main className="workspace">
      {isSharedView && (
        <div className="shared-view-banner" role="status">
          Shared preview · local demo
        </div>
      )}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        onChange={(event) => handleImage(event.target.files?.[0])}
      />
      <input
        ref={importInputRef}
        type="file"
        accept=".json,.whiteboard.json,application/json"
        hidden
        onChange={(event) => importJson(event.target.files?.[0])}
      />
      <header className="workspace-topbar">
        <div className="workspace-branding">
          <button className="workspace-wordmark" type="button" onClick={() => navigate('/dashboard')}>
            <span className="workspace-mark" />
            <span>WHITEBOARD</span>
          </button>
          <span className="workspace-action-divider" aria-hidden="true" />
          <div className="workspace-title">
            <input value={title} onChange={(event) => setTitle(event.target.value)} aria-label="Board title" />
            <span className={`save-stamp is-${localAutosave ? saveState : 'paused'}`} aria-live="polite">
              {!localAutosave ? 'PAUSED' : saveState === 'saving' ? 'SAVING' : saveState === 'error' ? 'SAVE ISSUE' : 'SAVED'}
            </span>
          </div>
        </div>
        <div className="workspace-actions">
          <div className="workspace-action-group" aria-label="History">
            <button
              type="button"
              onClick={undo}
              title={history.length ? 'Undo' : 'Nothing to undo'}
              aria-label="Undo"
              disabled={!history.length}
            >
              <Undo2 size={16} />
            </button>
            <button
              type="button"
              onClick={redo}
              title={future.length ? 'Redo' : 'Nothing to redo'}
              aria-label="Redo"
              disabled={!future.length}
            >
              <Redo2 size={16} />
            </button>
          </div>
          <span className="workspace-action-divider" aria-hidden="true" />
          <div className="export-menu-wrap" ref={exportMenuRef}>
            <button
              type="button"
              className="export-trigger"
              onClick={() => setExportOpen((open) => !open)}
              aria-haspopup="menu"
              aria-expanded={exportOpen}
            >
              <Download size={15} />
              <span>Export</span>
              <ChevronDown size={13} />
            </button>
            {exportOpen && (
              <div className="export-menu" role="menu" aria-label="Export or import board">
                <button role="menuitem" type="button" onClick={() => { exportPng(); setExportOpen(false) }}>
                  <ImageIcon size={16} /><span>PNG image</span>
                </button>
                <button role="menuitem" type="button" onClick={() => { exportSvg(); setExportOpen(false) }}>
                  <Code2 size={16} /><span>SVG vector</span>
                </button>
                <button role="menuitem" type="button" onClick={() => { exportJson(); setExportOpen(false) }}>
                  <Braces size={16} /><span>JSON document</span>
                </button>
                <span className="export-menu-divider" />
                <button role="menuitem" type="button" onClick={() => {
                  setExportOpen(false)
                  importInputRef.current?.click()
                }}>
                  <Upload size={16} /><span>Import JSON</span>
                </button>
              </div>
            )}
          </div>
          <span className="workspace-action-divider" aria-hidden="true" />
          <button type="button" className="share-button" onClick={createShareLink} aria-label="Share board">
            <Share2 size={15} /><span>Share</span>
          </button>
          <button type="button" onClick={() => navigate('/settings')} title="Settings" aria-label="Settings">
            <Settings size={17} />
          </button>
        </div>
      </header>

      <aside className="tool-rail" aria-label="Canvas tools">
        {toolGroups.map((group, groupIndex) => (
          <div className="tool-group" key={groupIndex}>
            {group.map((id) => {
              const tool = tools.find((item) => item.id === id)
              if (!tool) return null
              const shortcut = toolShortcuts[tool.id]
              return (
                <button
                  key={tool.id}
                  type="button"
                  className={activeTool === tool.id ? 'is-active' : ''}
                  onClick={() => handleTool(tool.id)}
                  title={shortcut ? `${tool.label} · ${shortcut}` : tool.label}
                  aria-label={shortcut ? `${tool.label}, ${shortcut}` : tool.label}
                  aria-pressed={activeTool === tool.id}
                >
                  <tool.icon size={17} strokeWidth={1.7} />
                  {shortcut && <span className="tool-shortcut" aria-hidden="true">{shortcut}</span>}
                </button>
              )
            })}
          </div>
        ))}
        <div className="tool-group tool-group-library">
          <button type="button" className={libraryOpen ? 'is-active' : ''} onClick={() => setLibraryOpen((open) => !open)} title="Shape library" aria-label="Shape library" aria-pressed={libraryOpen}>
            <Shapes size={17} strokeWidth={1.7} />
          </button>
        </div>
      </aside>

      <CanvasStage />
      {objects.length === 0 && (
        <div className="empty-drafting-mark" aria-hidden="true">
          <span className="drafting-crosshair">+</span>
          <span>PRESS [R] TO DRAW · [T] FOR TEXT · [SPACE+DRAG] TO PAN</span>
        </div>
      )}

      {libraryOpen && (
        <aside className="library-panel" aria-label="Shape library">
          <div className="panel-heading">
            <span>Shape library</span>
            <button type="button" onClick={() => setLibraryOpen(false)} aria-label="Close shape library">×</button>
          </div>
          <div className="library-panel-list">
            <button type="button" onClick={() => insertLibraryObject('process')}>Process</button>
            <button type="button" onClick={() => insertLibraryObject('decision')}>Decision</button>
            <button type="button" onClick={() => insertLibraryObject('terminator')}>Start / end</button>
            <button type="button" onClick={() => insertLibraryObject('note')}>Sticky note</button>
          </div>
        </aside>
      )}

      {inspectorOpen && !libraryOpen && (
        <aside className="inspector-panel is-open">
          <div className="panel-heading">
            <span>Inspector</span>
            <button type="button" onClick={() => setInspectorOpen(false)}>×</button>
          </div>
          {selectedIds.length ? (
            <div className="inspector-content">
              <div className="inspector-section">
                <label>Selection</label>
                <strong>{selectedIds.length} object{selectedIds.length === 1 ? '' : 's'}</strong>
              </div>
              {selectedObject && (
                <>
                  <div className="inspector-section inspector-grid">
                    <label>Fill</label>
                    <input
                      type="color"
                      value={selectedObject.fill.startsWith('#') ? selectedObject.fill : '#fffefa'}
                      onChange={(event) => updateSelectedStyle({ fill: event.target.value })}
                      aria-label="Fill color"
                    />
                    <label>Stroke</label>
                    <input
                      type="color"
                      value={selectedObject.stroke.startsWith('#') ? selectedObject.stroke : '#25251f'}
                      onChange={(event) => updateSelectedStyle({ stroke: event.target.value })}
                      aria-label="Stroke color"
                    />
                  </div>
                  {selectedObject.text !== undefined && (
                    <div className="inspector-section">
                      <label>Text</label>
                      <input
                        className="inspector-text"
                        value={selectedObject.text}
                        onChange={(event) => updateSelectedStyle({ text: event.target.value })}
                        aria-label="Object text"
                      />
                    </div>
                  )}
                </>
              )}
              {selectedIds.length >= 2 && (
                <div className="inspector-section">
                  <label>Align</label>
                  <div className="inspector-align">
                    <button type="button" onClick={() => alignSelected('left')}>Left</button>
                    <button type="button" onClick={() => alignSelected('center')}>Center</button>
                    <button type="button" onClick={() => alignSelected('right')}>Right</button>
                  </div>
                  <div className="inspector-align">
                    <button type="button" onClick={() => alignSelected('top')}>Top</button>
                    <button type="button" onClick={() => alignSelected('middle')}>Middle</button>
                    <button type="button" onClick={() => alignSelected('bottom')}>Bottom</button>
                  </div>
                </div>
              )}
              <div className="inspector-section">
                <label>Actions</label>
                <button type="button" onClick={duplicateSelected}>Duplicate</button>
                <button type="button" onClick={deleteSelected}>Delete</button>
                <button type="button" onClick={toggleSelectedLock}>
                  <Lock size={14} /> Lock / unlock
                </button>
              </div>
            </div>
          ) : (
            <p className="panel-empty">Select an object to edit its properties.</p>
          )}
        </aside>
      )}

      <div className="canvas-controls">
        <button type="button" onClick={() => adjustZoom(-0.1)} title="Zoom out"><ZoomOut size={15} /></button>
        <span>{Math.round(zoom * 100)}%</span>
        <button type="button" onClick={() => adjustZoom(0.1)} title="Zoom in"><ZoomIn size={15} /></button>
        <button type="button" onClick={fitCanvas} title="Fit to screen"><Maximize2 size={15} /></button>
      </div>
      {objects.length > 0 && <MiniMap objects={objects} />}
      {shareNotice && (
        <div className="workspace-notice" role="status">
          {shareNotice}
          <button type="button" onClick={() => setShareNotice('')} aria-label="Dismiss">×</button>
        </div>
      )}

      {!inspectorOpen && (
        <button className="open-inspector inspector-toggle" type="button" onClick={() => setInspectorOpen(true)} aria-label="Open inspector">
          <SlidersHorizontal size={15} /> Inspector
        </button>
      )}
    </main>
  )
}
