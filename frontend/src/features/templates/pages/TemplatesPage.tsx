import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, Maximize2, X } from 'lucide-react'
import { getSessionUser, getWorkspaceScope } from '../../../services/authService'
import {
  GuestLimitError,
  assertCanCreateBoard,
  createBoard,
  getUniqueTemplateTitle,
  loadBoards,
  stampBoardScope,
  upsertBoard,
} from '../../../services/boardStorage'
import { savePersistedBoard } from '../../../services/persistence'
import { upsertAccountBoard } from '../../workspace/boardApi'
import type { BoardDocument, CanvasObject, CanvasObjectType } from '../../../types/canvas'

type TemplateCategory = 'Systems' | 'Flows' | 'Planning'
type TemplateKind = 'system' | 'flow' | 'decision' | 'brief'
type TemplateFilter = 'ALL' | TemplateCategory

const templates: { title: string; code: string; category: TemplateCategory; kind: TemplateKind; description: string }[] = [
  {
    title: 'System map',
    code: 'SYS / 01',
    category: 'Systems',
    kind: 'system',
    description: 'Clients, API routers, servers, and storage nodes arranged across one connected plane.',
  },
  {
    title: 'Workshop flow',
    code: 'WRK / 02',
    category: 'Flows',
    kind: 'flow',
    description: 'Four sequential sprint columns with sticky prompts and directional stage transitions.',
  },
  {
    title: 'Decision tree',
    code: 'DEC / 03',
    category: 'Planning',
    kind: 'decision',
    description: 'Structured branching paths from key decision checkpoints to concrete outcomes.',
  },
  {
    title: 'Project brief',
    code: 'PRJ / 04',
    category: 'Planning',
    kind: 'brief',
    description: 'Objectives, audience context, and measurable goals inside a structured drafting frame.',
  },
]

const filters: TemplateFilter[] = ['ALL', 'Systems', 'Flows', 'Planning']

function makeShape(
  type: CanvasObjectType,
  x: number,
  y: number,
  width: number,
  height: number,
  text: string,
  stroke = '#222522',
  fill = '#FAF9F5',
): CanvasObject {
  return {
    id: crypto.randomUUID(),
    type,
    x,
    y,
    width,
    height,
    rotation: 0,
    fill,
    stroke,
    strokeWidth: 2,
    text,
  }
}

function makeArrow(x1: number, y1: number, x2: number, y2: number): CanvasObject {
  const x = Math.min(x1, x2)
  const y = Math.min(y1, y2)
  return {
    id: crypto.randomUUID(),
    type: 'arrow',
    x,
    y,
    width: Math.abs(x2 - x1),
    height: Math.abs(y2 - y1),
    rotation: 0,
    fill: 'transparent',
    stroke: '#222522',
    strokeWidth: 2,
    points: [x1 - x, y1 - y, x2 - x, y2 - y],
  }
}

function makeText(x: number, y: number, text: string): CanvasObject {
  return makeShape('text', x, y, 100, 26, text, 'transparent', 'transparent')
}

function createTemplateElements(kind: TemplateKind): CanvasObject[] {
  if (kind === 'system') {
    return [
      makeShape('rectangle', 100, 200, 150, 80, 'CLIENT', '#526E9B'),
      makeShape('rectangle', 360, 200, 190, 80, 'API REQUEST'),
      makeShape('rectangle', 660, 200, 160, 80, 'SERVER', '#987654'),
      makeShape('ellipse', 660, 410, 160, 80, 'DATABASE', '#526E9B'),
      makeArrow(250, 240, 360, 240),
      makeArrow(550, 240, 660, 240),
      makeArrow(740, 280, 740, 410),
      makeText(275, 205, 'HTTPS'),
      makeText(575, 205, 'REST'),
    ]
  }

  if (kind === 'flow') {
    return [
      makeShape('frame', 70, 220, 1060, 270, 'WORKSHOP / 90 MIN'),
      makeShape('sticky', 450, 70, 250, 120, 'Make space for\nuseful ideas', '#987654', '#E9C86A'),
      makeShape('rectangle', 110, 310, 170, 82, 'DEFINE', '#222522'),
      makeShape('rectangle', 370, 310, 170, 82, 'EXPLORE', '#526E9B'),
      makeShape('rectangle', 630, 310, 170, 82, 'BUILD', '#987654'),
      makeShape('rectangle', 890, 310, 170, 82, 'REVIEW', '#222522'),
      makeArrow(280, 351, 370, 351),
      makeArrow(540, 351, 630, 351),
      makeArrow(800, 351, 890, 351),
    ]
  }

  if (kind === 'decision') {
    return [
      makeShape('diamond', 520, 140, 220, 150, 'GO LIVE?', '#526E9B'),
      makeShape('rectangle', 250, 420, 190, 80, 'SHIP', '#987654'),
      makeShape('rectangle', 820, 420, 190, 80, 'REVISE'),
      makeShape('ellipse', 520, 590, 220, 80, 'REASSESS', '#526E9B'),
      makeArrow(630, 290, 345, 420),
      makeArrow(630, 290, 915, 420),
      makeArrow(915, 500, 740, 630),
      makeText(420, 345, 'YES'),
      makeText(780, 345, 'NO'),
    ]
  }

  return [
    makeShape('frame', 80, 70, 960, 680, 'PROJECT BRIEF'),
    makeShape('rectangle', 130, 160, 560, 140, 'PROJECT / OBJECTIVE', '#526E9B'),
    makeShape('sticky', 750, 160, 220, 180, 'Key questions:\nWho is this for?\nWhat changes?', '#987654', '#E9C86A'),
    makeShape('rectangle', 130, 360, 560, 120, 'AUDIENCE / CONTEXT'),
    makeShape('rectangle', 130, 520, 560, 140, 'SUCCESS MEASURES', '#987654'),
    makeText(750, 390, 'OWNER / DUE DATE'),
  ]
}

function TemplatePreview({ kind }: { kind: TemplateKind }) {
  return (
    <svg className="template-preview-art" viewBox="0 0 320 180" aria-hidden="true">
      {kind === 'system' && (
        <g>
          <path className="template-route" d="M92 90H125M195 90H228M160 66V40M160 114V140" />
          <path className="template-route template-arrow" d="M118 84L126 90L118 96M221 84L229 90L221 96M154 47L160 39L166 47M154 133L160 141L166 133" />
          <rect className="template-node template-node--blue" x="22" y="68" width="70" height="44" rx="3" />
          <rect className="template-node" x="125" y="68" width="70" height="44" rx="3" />
          <rect className="template-node template-node--brass" x="228" y="68" width="70" height="44" rx="3" />
          <rect className="template-node template-node--quiet" x="130" y="16" width="60" height="24" rx="2" />
          <rect className="template-node template-node--quiet" x="130" y="140" width="60" height="24" rx="2" />
          <text className="template-label" x="57" y="94">CLIENT</text>
          <text className="template-label" x="160" y="94">API</text>
          <text className="template-label" x="263" y="94">SERVER</text>
          <text className="template-label template-label--small" x="160" y="31">AUTH</text>
          <text className="template-label template-label--small" x="160" y="155">DATA</text>
        </g>
      )}
      {kind === 'flow' && (
        <g>
          <path className="template-route" d="M82 90H102M158 90H178M234 90H254" />
          <path className="template-route template-arrow" d="M96 84L103 90L96 96M172 84L179 90L172 96M248 84L255 90L248 96" />
          <rect className="template-node" x="20" y="58" width="62" height="64" rx="3" />
          <rect className="template-node template-node--blue" x="102" y="58" width="56" height="64" rx="3" />
          <rect className="template-node template-node--brass" x="178" y="58" width="56" height="64" rx="3" />
          <rect className="template-node" x="254" y="58" width="48" height="64" rx="3" />
          <circle className="template-step" cx="33" cy="72" r="7" />
          <circle className="template-step template-step--accent" cx="114" cy="72" r="7" />
          <circle className="template-step" cx="190" cy="72" r="7" />
          <circle className="template-step" cx="266" cy="72" r="7" />
          <text className="template-label template-label--small" x="33" y="75">01</text>
          <text className="template-label template-label--small" x="114" y="75">02</text>
          <text className="template-label template-label--small" x="190" y="75">03</text>
          <text className="template-label template-label--small" x="266" y="75">04</text>
          <path className="template-detail" d="M29 91H72M111 91H149M187 91H225M263 91H293" />
          <path className="template-detail" d="M29 101H64M111 101H145M187 101H220M263 101H289" />
        </g>
      )}
      {kind === 'decision' && (
        <g>
          <path className="template-route" d="M160 54V78M160 78L88 122M160 78L232 122" />
          <path className="template-route template-arrow" d="M82 115L88 122L98 120M222 120L232 122L238 115" />
          <path className="template-node template-node--brass" d="M160 16L204 42L160 68L116 42Z" />
          <rect className="template-node template-node--blue" x="35" y="122" width="106" height="40" rx="3" />
          <rect className="template-node" x="179" y="122" width="106" height="40" rx="3" />
          <text className="template-label" x="160" y="45">DECIDE</text>
          <text className="template-label" x="88" y="146">OPTION A</text>
          <text className="template-label" x="232" y="146">OPTION B</text>
          <text className="template-label template-label--small" x="108" y="101">YES</text>
          <text className="template-label template-label--small" x="205" y="101">NO</text>
        </g>
      )}
      {kind === 'brief' && (
        <g>
          <rect className="template-sheet-frame" x="35" y="18" width="250" height="144" rx="3" />
          <rect className="template-brief-header" x="35" y="18" width="250" height="24" rx="3" />
          <path className="template-detail template-detail--light" d="M47 29H102M225 29H273" />
          <rect className="template-node template-node--blue" x="49" y="54" width="145" height="42" rx="2" />
          <path className="template-detail" d="M60 66H180M60 76H166M60 86H175" />
          <rect className="template-node template-node--quiet" x="207" y="54" width="62" height="84" rx="2" />
          <path className="template-detail template-detail--brass" d="M218 68H258M218 79H254M218 90H260M218 101H247M218 112H256" />
          <rect className="template-node" x="49" y="108" width="145" height="30" rx="2" />
          <path className="template-detail" d="M60 119H181M60 128H159" />
        </g>
      )}
    </svg>
  )
}

export function TemplatesPage() {
  const navigate = useNavigate()
  const [filter, setFilter] = useState<TemplateFilter>('ALL')
  const [previewTemplate, setPreviewTemplate] = useState<(typeof templates)[number] | null>(null)
  const [guestLimitPrompt, setGuestLimitPrompt] = useState<string | null>(null)
  const creatingRef = useRef(false)
  const visibleTemplates = useMemo(
    () => filter === 'ALL' ? templates : templates.filter((template) => template.category === filter),
    [filter],
  )

  useEffect(() => {
    void getSessionUser().catch(() => null)
  }, [])

  useEffect(() => {
    if (!previewTemplate) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPreviewTemplate(null)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [previewTemplate])

  const createTemplateBoard = (template: (typeof templates)[number]) => {
    if (creatingRef.current) return
    creatingRef.current = true
    window.setTimeout(() => {
      creatingRef.current = false
    }, 250)

    const scope = getWorkspaceScope()
    const existing = loadBoards(scope)
    try {
      assertCanCreateBoard(existing, scope)
    } catch (error) {
      if (error instanceof GuestLimitError) {
        setGuestLimitPrompt(error.message)
        return
      }
      throw error
    }

    const title = getUniqueTemplateTitle(template.title, existing)
    const board: BoardDocument = stampBoardScope(
      {
        ...createBoard(title),
        objects: createTemplateElements(template.kind),
      },
      scope,
    )
    upsertBoard(board, scope)
    void savePersistedBoard(board, scope).catch(() => {})
    if (scope.mode === 'account') {
      void upsertAccountBoard(board).catch(() => {})
    }
    navigate(`/board/${board.id}`)
  }

  return (
    <main className="simple-page templates-page">
      <header className="simple-header">
        <button className="app-wordmark" type="button" onClick={() => navigate('/dashboard')}>
          <span /> WHITEBOARD
        </button>
        <button className="template-close" type="button" onClick={() => navigate('/dashboard')}>Close</button>
      </header>
      <section className="template-content">
        <div className="template-heading">
          <div>
            <h1>Start with a <em>structure.</em></h1>
          </div>
          <p>Working structures for turning an idea into a clear visual model.</p>
        </div>
        <div className="template-toolbar">
          <div className="template-filters" role="group" aria-label="Filter templates">
            {filters.map((item) => {
              const label = item === 'ALL' ? 'ALL' : item.toUpperCase()
              return (
                <button
                  type="button"
                  key={item}
                  className={filter === item ? 'is-active' : ''}
                  aria-pressed={filter === item}
                  onClick={() => setFilter(item)}
                >
                  {label}
                </button>
              )
            })}
          </div>
          <span className="template-result-count">
            {visibleTemplates.length.toString().padStart(2, '0')} / {templates.length.toString().padStart(2, '0')}
          </span>
        </div>
        {guestLimitPrompt && (
          <div className="guest-limit-prompt" role="alert">
            <div className="guest-limit-copy">
              <strong>Guest workspace limit reached</strong>
              <p>{guestLimitPrompt}</p>
            </div>
            <div className="guest-limit-actions">
              <button className="command-primary" type="button" onClick={() => navigate('/signup')}>
                Sign up
              </button>
              <button className="template-close" type="button" onClick={() => navigate('/login')}>
                Sign in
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
        <div className="template-list">
          {visibleTemplates.map((template) => (
            <article
              className="template-card"
              key={template.code}
            >
              <button
                type="button"
                className="template-sheet-trigger"
                aria-label="Enlarge schematic preview"
                onClick={() => setPreviewTemplate(template)}
              >
                <span className="template-sheet">
                  <TemplatePreview kind={template.kind} />
                </span>
                <span className="template-preview-badge">
                  <Maximize2 size={12} /> PREVIEW
                </span>
              </button>

              <button
                type="button"
                className="template-card-use-btn"
                onClick={() => createTemplateBoard(template)}
              >
                <span className="template-card-body">
                  <span className="template-card-copy">
                    <strong>{template.title}</strong>
                    <span className="template-card-category">{template.category}</span>
                  </span>
                  <span className="template-card-desc">{template.description}</span>
                </span>
                <span className="template-card-footer">
                  <span className="template-card-meta">{template.code}</span>
                  <span className="template-use-action">USE TEMPLATE <ArrowRight size={13} /></span>
                </span>
              </button>
            </article>
          ))}
        </div>
      </section>

      {previewTemplate && (
        <div
          className="template-modal-backdrop"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) setPreviewTemplate(null)
          }}
        >
          <div
            className="template-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="template-modal-title"
          >
            <div className="template-modal-header">
              <span>{previewTemplate.code} // {previewTemplate.category.toUpperCase()}</span>
              <button
                type="button"
                className="template-modal-close"
                aria-label="Close schematic preview"
                onClick={() => setPreviewTemplate(null)}
              >
                <X size={16} />
              </button>
            </div>
            <div className="template-modal-canvas">
              <TemplatePreview kind={previewTemplate.kind} />
            </div>
            <div className="template-modal-footer">
              <div>
                <h2 id="template-modal-title">{previewTemplate.title}</h2>
                <p>{previewTemplate.description}</p>
              </div>
              <button
                type="button"
                className="command-primary"
                onClick={() => {
                  const chosen = previewTemplate
                  setPreviewTemplate(null)
                  createTemplateBoard(chosen)
                }}
              >
                Use this template <ArrowRight size={15} />
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  )
}
