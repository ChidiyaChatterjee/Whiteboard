import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AnimatePresence,
  motion,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useTransform,
} from 'motion/react'
import { ArrowDown, ArrowUpRight, RotateCcw, X } from 'lucide-react'
import { DiagramConnectorLayer } from '../components/DiagramConnectorLayer'
import type { DiagramEdge } from '../components/diagramGeometry'

interface HeroNode {
  id: 'idea' | 'flow' | 'system' | 'note'
  index: string
  label: string
  detail: string
  borderColor?: string
  borderStyle?: 'solid' | 'dashed'
  position: { left?: string; right?: string; top?: string; bottom?: string }
}

const HERO_NODES: readonly HeroNode[] = [
  {
    id: 'idea',
    index: '01 IDEA',
    label: 'QUESTION',
    detail: 'NODE 01 // PROMPT ENTRY · READY',
    position: { left: '5%', top: '14%' },
  },
  {
    id: 'flow',
    index: '02 FLOW',
    label: 'ROUTER',
    detail: 'NODE 02 // EDGE MAP · ACTIVE',
    borderColor: '#D85B45',
    position: { left: '36%', top: '38%' },
  },
  {
    id: 'system',
    index: '03 SYSTEM',
    label: 'DIAGRAM',
    detail: 'NODE 03 // GRAPH CORE · LINKED',
    borderColor: '#526B91',
    position: { right: '5%', top: '14%' },
  },
  {
    id: 'note',
    index: '04 NOTE',
    label: 'STORAGE',
    detail: 'NODE 04 // LOCAL SNAPSHOT · SAVED',
    borderStyle: 'dashed',
    position: { right: '10%', bottom: '12%' },
  },
]

const HERO_EDGES: readonly DiagramEdge[] = [
  { id: 'hero-1', from: 'hero-idea', to: 'hero-flow', animated: true, delayMs: 80 },
  { id: 'hero-2', from: 'hero-flow', to: 'hero-system', animated: true, delayMs: 200 },
  { id: 'hero-3', from: 'hero-flow', to: 'hero-note', animated: true, delayMs: 320 },
]

interface AskPreset {
  id: string
  label: string
  prompt: string
  nodes: readonly [string, string, string]
}

const ASK_PRESETS: readonly AskPreset[] = [
  {
    id: 'internet',
    label: 'Internet route',
    prompt: '> How does the internet work?',
    nodes: ['BROWSER', 'DNS', 'SERVER'],
  },
  {
    id: 'jwt',
    label: 'JWT auth',
    prompt: '> How does JWT auth work?',
    nodes: ['CLIENT', 'AUTH API', 'TOKEN'],
  },
  {
    id: 'webhooks',
    label: 'Webhooks',
    prompt: '> How do webhooks work?',
    nodes: ['EVENT', 'POST /HOOK', 'WORKER'],
  },
]

const ASK_EDGES: readonly DiagramEdge[] = [
  { id: 'ask-1', from: 'ask-a', to: 'ask-b', animated: true, delayMs: 80 },
  { id: 'ask-2', from: 'ask-b', to: 'ask-c', animated: true, delayMs: 220 },
]

const DRAW_EDGES: readonly DiagramEdge[] = [
  { id: 'draw-1', from: 'draw-input', to: 'draw-system', animated: true, delayMs: 80 },
  { id: 'draw-2', from: 'draw-system', to: 'draw-output', animated: true, delayMs: 200 },
  { id: 'draw-3', from: 'draw-system', to: 'draw-store', animated: true, delayMs: 320 },
]

const EDIT_EDGES: readonly DiagramEdge[] = [
  { id: 'edit-1', from: 'edit-concept', to: 'edit-verified' },
]

const EXPLAIN_STEPS = [
  '1. Request enters edge',
  '2. Logic validates token',
  '3. State updates cleanly',
] as const

const STORY_TABS = [
  { id: 'ask', label: '01 Ask' },
  { id: 'draw', label: '02 Draw & Connect' },
  { id: 'edit', label: '03 Edit & Explain' },
] as const

type LegalTopic = 'privacy' | 'terms' | null

const EDITORIAL_EASE = [0.19, 1, 0.22, 1] as const
const ARCHITECTURAL_EASE = [0.22, 1, 0.36, 1] as const

const ROUTE_LABELS: Record<string, string> = {
  '/dashboard': 'BOARDS WORKSPACE',
  '/templates': 'TEMPLATE LIBRARY',
  '/login': 'SIGN IN',
  '/settings': 'PREFERENCES',
}

export function LandingPage() {
  const navigate = useNavigate()
  const prefersReducedMotion = Boolean(useReducedMotion())

  const pageRef = useRef<HTMLElement>(null)
  const heroRef = useRef<HTMLElement>(null)
  const heroStageRef = useRef<HTMLDivElement>(null)
  const storyRef = useRef<HTMLElement>(null)
  const trackViewportRef = useRef<HTMLDivElement>(null)
  const askStageRef = useRef<HTMLDivElement>(null)
  const drawStageRef = useRef<HTMLDivElement>(null)
  const editStageRef = useRef<HTMLDivElement>(null)
  const navTimerRef = useRef<number | null>(null)

  const [selectedHeroNodeId, setSelectedHeroNodeId] = useState<HeroNode['id']>('flow')
  const [heroReplayKey, setHeroReplayKey] = useState(0)
  const [activeChapter, setActiveChapter] = useState(0)
  const [askPresetId, setAskPresetId] = useState<string>('internet')
  const [askReplayKey, setAskReplayKey] = useState(0)
  const [selectedEditNode, setSelectedEditNode] = useState<'concept' | 'verified'>('verified')
  const [explainStep, setExplainStep] = useState(0)
  const [legalTopic, setLegalTopic] = useState<LegalTopic>(null)
  const [transitionTarget, setTransitionTarget] = useState<string | null>(null)

  const { scrollYProgress: heroProgress } = useScroll({
    target: heroRef,
    container: pageRef,
    offset: ['start start', 'end start'],
  })

  const { scrollYProgress: storyProgress } = useScroll({
    target: storyRef,
    container: pageRef,
    offset: ['start start', 'end end'],
  })

  const heroParallaxY = useTransform(heroProgress, [0, 1], prefersReducedMotion ? [0, 0] : [0, 20])
  const storyTrackX = useTransform(
    storyProgress,
    [0, 1],
    prefersReducedMotion ? ['0%', '0%'] : ['0%', '-62%'],
  )
  const storyCardDepthY = useTransform(
    storyProgress,
    [0, 0.5, 1],
    prefersReducedMotion ? [0, 0, 0] : [8, -4, 8],
  )

  useMotionValueEvent(storyProgress, 'change', (latest) => {
    const nextChapter = latest < 0.34 ? 0 : latest < 0.68 ? 1 : 2
    setActiveChapter((prev) => (prev === nextChapter ? prev : nextChapter))
  })

  const activeHeroNode = HERO_NODES.find((node) => node.id === selectedHeroNodeId) ?? HERO_NODES[1]
  const activeAskPreset = ASK_PRESETS.find((preset) => preset.id === askPresetId) ?? ASK_PRESETS[0]

  useEffect(() => {
    return () => {
      if (navTimerRef.current !== null) window.clearTimeout(navTimerRef.current)
    }
  }, [])

  useEffect(() => {
    if (!legalTopic) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setLegalTopic(null)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [legalTopic])

  const navigateWithTransition = (path: string) => {
    if (navTimerRef.current !== null) {
      window.clearTimeout(navTimerRef.current)
      navTimerRef.current = null
    }
    if (prefersReducedMotion) {
      navigate(path)
      return
    }
    setTransitionTarget(path)
    navTimerRef.current = window.setTimeout(() => {
      navTimerRef.current = null
      navigate(path)
    }, 180)
  }

  const scrollToSection = (selector: string) => {
    const target = pageRef.current?.querySelector<HTMLElement>(selector)
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const scrollToTop = () => {
    if (pageRef.current && typeof pageRef.current.scrollTo === 'function') {
      pageRef.current.scrollTo({ top: 0, behavior: 'smooth' })
    }
    navigate('/')
  }

  const jumpToChapter = (index: number) => {
    setActiveChapter(index)
    const section = storyRef.current
    const container = pageRef.current
    if (!section || !container) return

    if (prefersReducedMotion || window.innerWidth <= 900) {
      const card = trackViewportRef.current?.querySelectorAll<HTMLElement>('.atelier-story-card')[index]
      if (card && typeof card.scrollIntoView === 'function') {
        card.scrollIntoView({ behavior: 'smooth', inline: 'start', block: 'nearest' })
      }
      return
    }

    const sectionTop = section.offsetTop
    const scrollableDistance = Math.max(0, section.offsetHeight - window.innerHeight)
    const targetScroll = sectionTop + (scrollableDistance * index) / (STORY_TABS.length - 1)
    if (typeof container.scrollTo === 'function') {
      container.scrollTo({ top: targetScroll, behavior: 'smooth' })
    }
  }

  return (
    <main
      className="atelier-page"
      ref={pageRef}
      style={{ position: 'relative' }}
      data-transitioning={transitionTarget ? 'true' : undefined}
    >
      <header className="atelier-nav">
        <button className="atelier-wordmark" type="button" onClick={scrollToTop}>
          <span className="atelier-wordmark-symbol" aria-hidden="true" />
          <span>WHITEBOARD</span>
        </button>
        <nav aria-label="Primary">
          <button type="button" onClick={() => scrollToSection('#story')}>Workflow</button>
          <button type="button" onClick={() => navigateWithTransition('/templates')}>Templates</button>
          <button type="button" onClick={() => navigateWithTransition('/dashboard')}>Boards</button>
        </nav>
        <div className="atelier-nav-actions">
          <button className="atelier-nav-primary" type="button" onClick={() => navigateWithTransition('/dashboard')}>
            Start creating <ArrowUpRight size={14} />
          </button>
        </div>
      </header>

      <section className="atelier-hero" id="product" ref={heroRef}>
        <motion.div className="atelier-hero-copy" style={{ y: heroParallaxY }}>
          <motion.div
            className="atelier-kicker"
            initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.48, delay: 0.04, ease: EDITORIAL_EASE }}
          >
            <span>SHEET 00 // STUDIO</span>
            <span>REV 01</span>
          </motion.div>

          <div className="atelier-hero-main">
            <h1>
              <span className="atelier-line-mask">
                <motion.span
                  className="atelier-line-inner"
                  initial={prefersReducedMotion ? false : { y: '108%' }}
                  animate={{ y: '0%' }}
                  transition={{ duration: prefersReducedMotion ? 0 : 0.6, delay: 0.08, ease: EDITORIAL_EASE }}
                >
                  MAKE YOUR
                </motion.span>
              </span>
              <span className="atelier-line-mask">
                <motion.span
                  className="atelier-line-inner"
                  initial={prefersReducedMotion ? false : { y: '108%' }}
                  animate={{ y: '0%' }}
                  transition={{ duration: prefersReducedMotion ? 0 : 0.6, delay: 0.16, ease: EDITORIAL_EASE }}
                >
                  <em>THINKING</em> VISIBLE.
                </motion.span>
              </span>
            </h1>

            <motion.p
              initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.52, delay: 0.24, ease: EDITORIAL_EASE }}
            >
              Turn open questions into connected diagrams you can sketch, refine, and keep locally in your browser.
            </motion.p>

            <motion.div
              className="atelier-hero-actions"
              initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.52, delay: 0.32, ease: EDITORIAL_EASE }}
            >
              <button className="atelier-primary" type="button" onClick={() => navigateWithTransition('/dashboard')}>
                Open your canvas <ArrowUpRight size={16} />
              </button>
              <button className="atelier-text-link" type="button" onClick={() => scrollToSection('#story')}>
                From question to clarity <ArrowDown size={15} />
              </button>
            </motion.div>
          </div>

          <div className="atelier-hero-sheet-foot">
            <span>VISUAL THINKING WORKSPACE</span>
            <span>EDITION 01</span>
          </div>
        </motion.div>

        <div className="atelier-hero-board">
          <div className="atelier-kicker">
            <span>CANVAS PREVIEW // INTERACTIVE</span>
            <span>SCALE 1:1</span>
          </div>

          <motion.div
            className="atelier-hero-card"
            initial={prefersReducedMotion ? false : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.58, delay: 0.18, ease: EDITORIAL_EASE }}
          >
            <div className="atelier-hero-card-bar">
              <div className="atelier-hero-card-title">
                <span className="atelier-hero-card-mark" aria-hidden="true" />
                <span>LIVE SKETCH // BOARD 01</span>
              </div>
              <button
                className="atelier-replay-btn"
                type="button"
                onClick={() => setHeroReplayKey((prev) => prev + 1)}
              >
                <RotateCcw size={11} />
                Replay
              </button>
            </div>

            <div className="atelier-hero-card-stage" ref={heroStageRef}>
              <DiagramConnectorLayer
                containerRef={heroStageRef}
                edges={HERO_EDGES}
                replayKey={heroReplayKey}
                reducedMotion={prefersReducedMotion}
              />

              {HERO_NODES.map((node) => {
                const isSelected = selectedHeroNodeId === node.id
                return (
                  <button
                    key={node.id}
                    type="button"
                    data-node-id={`hero-${node.id}`}
                    aria-pressed={isSelected}
                    className={`atelier-hero-node${isSelected ? ' is-selected' : ''}`}
                    onClick={() => setSelectedHeroNodeId(node.id)}
                    style={{
                      ...node.position,
                      borderColor: isSelected ? '#526B91' : node.borderColor ?? '#222522',
                      borderStyle: node.borderStyle ?? 'solid',
                    }}
                  >
                    <span>{node.index}</span>
                    <strong>{node.label}</strong>
                    {isSelected && (
                      <div className="feature-edit-handles" aria-hidden="true"><i /><i /><i /><i /></div>
                    )}
                  </button>
                )
              })}

              <span className="atelier-note" style={{ left: '6%', bottom: '12%' }}>
                Request enters here <span>-&gt;</span>
              </span>
            </div>

            <div className="atelier-hero-card-foot">
              <span>{activeHeroNode.detail}</span>
              <span>LOCAL INDEXEDDB</span>
            </div>
          </motion.div>

          <div className="atelier-hero-sheet-foot">
            <span>CLICK ANY NODE TO INSPECT</span>
            <span>4 OBJECTS LINKED</span>
          </div>
        </div>
      </section>

      <section
        className={`atelier-story${prefersReducedMotion ? ' is-reduced-motion' : ''}`}
        id="story"
        ref={storyRef}
        aria-label="From question to clarity"
      >
        <div className="atelier-story-sticky">
          <div className="atelier-story-header">
            <div className="atelier-story-heading">
              <span className="atelier-index">WORKFLOW / 01 — 03</span>
              <h2>From question to clarity.</h2>
            </div>
            <div className="atelier-story-tabs" role="tablist" aria-label="Workflow chapters">
              {STORY_TABS.map((tab, index) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activeChapter === index}
                  className={activeChapter === index ? 'is-active' : undefined}
                  onClick={() => jumpToChapter(index)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <motion.div
              className="atelier-story-rail"
              style={{ scaleX: prefersReducedMotion ? 1 : storyProgress }}
              aria-hidden="true"
            />
          </div>

          <div className="atelier-story-viewport" ref={trackViewportRef}>
            <motion.div
              className="atelier-story-track"
              style={prefersReducedMotion ? undefined : { x: storyTrackX }}
            >
              {/* PANEL 01: ASK */}
              <motion.article
                className="atelier-story-card"
                style={{ y: storyCardDepthY }}
                onMouseEnter={() => setActiveChapter(0)}
              >
                <div className="atelier-story-copy">
                  <span className="atelier-index">STEP 01 / ASK</span>
                  <h3>Start with a question.</h3>
                  <p>
                    Pick a question or type your own prompt to turn an abstract idea into structured, connected nodes.
                  </p>
                  <div
                    style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '16px' }}
                    role="group"
                    aria-label="Question presets"
                  >
                    {ASK_PRESETS.map((preset) => {
                      const active = preset.id === askPresetId
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            setAskPresetId(preset.id)
                            setAskReplayKey((prev) => prev + 1)
                          }}
                          style={{
                            height: '28px',
                            border: '1.5px solid #222522',
                            borderRadius: '4px',
                            padding: '0 9px',
                            background: active ? '#222522' : '#FFFFFF',
                            color: active ? '#FAF9F5' : '#20211F',
                            fontFamily: '"IBM Plex Mono", monospace',
                            fontSize: '10px',
                            boxShadow: '2px 2px 0 #222522',
                          }}
                        >
                          {preset.label}
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div
                  className="story-panel-frame"
                  style={{ boxShadow: '3px 3px 0 #222522', padding: '16px', alignContent: 'stretch' }}
                >
                  <div className="story-scene" style={{ height: '100%' }}>
                    <div className="story-mini-prompt">
                      <span>PROMPT</span>
                      <strong>{activeAskPreset.prompt}</strong>
                    </div>
                    <div
                      ref={askStageRef}
                      style={{ position: 'relative', width: '100%', height: '164px' }}
                    >
                      <DiagramConnectorLayer
                        containerRef={askStageRef}
                        edges={ASK_EDGES}
                        replayKey={askReplayKey}
                        reducedMotion={prefersReducedMotion}
                      />
                      <div
                        data-node-id="ask-a"
                        style={{
                          position: 'absolute',
                          left: '2%',
                          top: '34%',
                          zIndex: 2,
                          width: '26%',
                          minHeight: '52px',
                          display: 'grid',
                          placeItems: 'center',
                          border: '1.5px solid #222522',
                          borderRadius: '4px',
                          background: '#FFFFFF',
                          boxShadow: '3px 3px 0 #222522',
                          fontFamily: '"IBM Plex Mono", monospace',
                          fontSize: '9px',
                        }}
                      >
                        {activeAskPreset.nodes[0]}
                      </div>
                      <div
                        data-node-id="ask-b"
                        style={{
                          position: 'absolute',
                          left: '37%',
                          top: '18%',
                          zIndex: 2,
                          width: '26%',
                          minHeight: '52px',
                          display: 'grid',
                          placeItems: 'center',
                          border: '1.5px solid #D85B45',
                          borderRadius: '4px',
                          background: '#FAF9F5',
                          boxShadow: '3px 3px 0 #222522',
                          fontFamily: '"IBM Plex Mono", monospace',
                          fontSize: '9px',
                        }}
                      >
                        {activeAskPreset.nodes[1]}
                      </div>
                      <div
                        data-node-id="ask-c"
                        style={{
                          position: 'absolute',
                          right: '2%',
                          top: '44%',
                          zIndex: 2,
                          width: '26%',
                          minHeight: '52px',
                          display: 'grid',
                          placeItems: 'center',
                          border: '1.5px solid #526B91',
                          borderRadius: '4px',
                          background: '#FFFFFF',
                          boxShadow: '3px 3px 0 #222522',
                          fontFamily: '"IBM Plex Mono", monospace',
                          fontSize: '9px',
                        }}
                      >
                        {activeAskPreset.nodes[2]}
                      </div>
                    </div>
                  </div>
                </div>
              </motion.article>

              {/* PANEL 02: DRAW & CONNECT */}
              <motion.article
                className="atelier-story-card"
                style={{ y: storyCardDepthY }}
                onMouseEnter={() => setActiveChapter(1)}
              >
                <div className="atelier-story-copy">
                  <span className="atelier-index">STEP 02 / DRAW &amp; CONNECT</span>
                  <h3>Draw &amp; connect ideas.</h3>
                  <p>
                    Sketch freehand notes alongside clean geometric blocks, with directional arrows anchored directly to box edges.
                  </p>
                </div>

                <div
                  className="story-panel-frame"
                  style={{ boxShadow: '3px 3px 0 #222522', padding: '16px' }}
                >
                  <div
                    ref={drawStageRef}
                    style={{ position: 'relative', width: '100%', height: '210px' }}
                  >
                    <DiagramConnectorLayer
                      containerRef={drawStageRef}
                      edges={DRAW_EDGES}
                      reducedMotion={prefersReducedMotion}
                    />
                    <svg
                      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', zIndex: 1 }}
                      viewBox="0 0 360 210"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                    >
                      <path
                        d="M 38 38 C 110 14, 210 44, 290 26"
                        fill="none"
                        stroke="#D85B45"
                        strokeWidth="2"
                        strokeLinecap="round"
                      />
                    </svg>
                    <span
                      style={{
                        position: 'absolute',
                        right: '8%',
                        top: '14%',
                        zIndex: 2,
                        color: '#D85B45',
                        fontFamily: '"Caveat", cursive',
                        fontSize: '17px',
                        transform: 'rotate(-4deg)',
                      }}
                    >
                      freehand flow
                    </span>
                    <div
                      data-node-id="draw-input"
                      style={{
                        position: 'absolute',
                        left: '3%',
                        top: '44%',
                        zIndex: 2,
                        width: '25%',
                        height: '50px',
                        display: 'grid',
                        placeItems: 'center',
                        border: '1.5px solid #222522',
                        borderRadius: '4px',
                        background: '#FFFFFF',
                        boxShadow: '3px 3px 0 #222522',
                        fontFamily: '"IBM Plex Mono", monospace',
                        fontSize: '9px',
                      }}
                    >
                      INPUT
                    </div>
                    <div
                      data-node-id="draw-system"
                      style={{
                        position: 'absolute',
                        left: '37%',
                        top: '28%',
                        zIndex: 2,
                        width: '26%',
                        height: '50px',
                        display: 'grid',
                        placeItems: 'center',
                        border: '1.5px solid #526B91',
                        borderRadius: '4px',
                        background: '#FAF9F5',
                        boxShadow: '3px 3px 0 #222522',
                        fontFamily: '"IBM Plex Mono", monospace',
                        fontSize: '9px',
                      }}
                    >
                      SYSTEM
                    </div>
                    <div
                      data-node-id="draw-output"
                      style={{
                        position: 'absolute',
                        right: '3%',
                        top: '24%',
                        zIndex: 2,
                        width: '25%',
                        height: '46px',
                        display: 'grid',
                        placeItems: 'center',
                        border: '1.5px solid #222522',
                        borderRadius: '4px',
                        background: '#FFFFFF',
                        boxShadow: '3px 3px 0 #222522',
                        fontFamily: '"IBM Plex Mono", monospace',
                        fontSize: '9px',
                      }}
                    >
                      OUTPUT
                    </div>
                    <div
                      data-node-id="draw-store"
                      style={{
                        position: 'absolute',
                        right: '14%',
                        bottom: '8%',
                        zIndex: 2,
                        width: '26%',
                        height: '46px',
                        display: 'grid',
                        placeItems: 'center',
                        border: '1.5px dashed #222522',
                        borderRadius: '4px',
                        background: '#FAF9F5',
                        boxShadow: '3px 3px 0 #222522',
                        fontFamily: '"IBM Plex Mono", monospace',
                        fontSize: '9px',
                      }}
                    >
                      STORE
                    </div>
                  </div>
                </div>
              </motion.article>

              {/* PANEL 03: EDIT & EXPLAIN */}
              <motion.article
                className="atelier-story-card"
                style={{ y: storyCardDepthY }}
                onMouseEnter={() => setActiveChapter(2)}
              >
                <div className="atelier-story-copy">
                  <span className="atelier-index">STEP 03 / EDIT &amp; EXPLAIN</span>
                  <h3>Edit &amp; explain every step.</h3>
                  <p>
                    Click any node to inspect and toggle selection, then walk through how each step works before opening the canvas.
                  </p>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '14px' }}>
                    {EXPLAIN_STEPS.map((label, index) => (
                      <button
                        key={label}
                        type="button"
                        onClick={() => setExplainStep(index)}
                        style={{
                          border: '1.5px solid #222522',
                          borderRadius: '4px',
                          padding: '5px 8px',
                          background: explainStep === index ? '#D85B45' : '#FFFFFF',
                          color: explainStep === index ? '#FFFFFF' : '#20211F',
                          fontFamily: '"IBM Plex Mono", monospace',
                          fontSize: '9px',
                          boxShadow: '2px 2px 0 #222522',
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <button
                    className="atelier-story-cta"
                    type="button"
                    onClick={() => navigateWithTransition('/dashboard')}
                  >
                    Try in workspace <ArrowUpRight size={14} />
                  </button>
                </div>

                <div
                  className="story-panel-frame"
                  style={{ boxShadow: '3px 3px 0 #222522', padding: '16px' }}
                >
                  <div
                    ref={editStageRef}
                    style={{ position: 'relative', width: '100%', height: '210px' }}
                  >
                    <DiagramConnectorLayer
                      containerRef={editStageRef}
                      edges={EDIT_EDGES}
                      reducedMotion={prefersReducedMotion}
                    />
                    <button
                      type="button"
                      data-node-id="edit-concept"
                      aria-pressed={selectedEditNode === 'concept'}
                      onClick={() => setSelectedEditNode('concept')}
                      style={{
                        position: 'absolute',
                        left: '8%',
                        top: '28%',
                        zIndex: 2,
                        width: '34%',
                        height: '58px',
                        display: 'grid',
                        placeItems: 'center',
                        border: `1.5px solid ${selectedEditNode === 'concept' ? '#526B91' : '#222522'}`,
                        borderRadius: '4px',
                        background: '#FFFFFF',
                        boxShadow: '3px 3px 0 #222522',
                        fontFamily: '"Caveat", cursive',
                        fontSize: '18px',
                        color: '#20211F',
                      }}
                    >
                      Concept
                      {selectedEditNode === 'concept' && (
                        <div className="feature-edit-handles" aria-hidden="true"><i /><i /><i /><i /></div>
                      )}
                    </button>
                    <button
                      type="button"
                      data-node-id="edit-verified"
                      aria-pressed={selectedEditNode === 'verified'}
                      onClick={() => setSelectedEditNode('verified')}
                      style={{
                        position: 'absolute',
                        right: '8%',
                        top: '44%',
                        zIndex: 2,
                        width: '34%',
                        height: '58px',
                        display: 'grid',
                        placeItems: 'center',
                        border: `1.5px solid ${selectedEditNode === 'verified' ? '#526B91' : '#222522'}`,
                        borderRadius: '4px',
                        background: '#FAF9F5',
                        boxShadow: '3px 3px 0 #222522',
                        fontFamily: '"IBM Plex Mono", monospace',
                        fontSize: '9px',
                        color: '#20211F',
                      }}
                    >
                      VERIFIED
                      {selectedEditNode === 'verified' && (
                        <div className="feature-edit-handles" aria-hidden="true"><i /><i /><i /><i /></div>
                      )}
                    </button>
                    <div
                      className="story-edit-meta"
                      style={{ position: 'absolute', left: '8%', bottom: '6%', zIndex: 2 }}
                    >
                      <div><small>ACTIVE</small><strong>{selectedEditNode.toUpperCase()}</strong></div>
                      <div><small>STEP</small><strong>{explainStep + 1} / 3</strong></div>
                    </div>
                  </div>
                </div>
              </motion.article>
            </motion.div>
          </div>
        </div>
      </section>

      <section className="atelier-final">
        <div className="atelier-final-notation">
          <span>WHITEBOARD / ENDLESS CANVAS</span>
          <span>SCALE 1:1 — UNBOUNDED</span>
        </div>
        <h2>Every great idea<br />starts <em>somewhere.</em></h2>
        <p>Give your thoughts room to grow.</p>
        <button className="atelier-primary" type="button" onClick={() => navigateWithTransition('/dashboard')}>
          Create your first board <ArrowUpRight size={16} />
        </button>
      </section>

      <footer className="atelier-footer">
        <button className="atelier-wordmark" type="button" onClick={scrollToTop}>
          <span className="atelier-wordmark-symbol" aria-hidden="true" />
          <span>WHITEBOARD</span>
        </button>
        <div>
          <span>Product</span>
          <button type="button" onClick={() => navigateWithTransition('/dashboard')}>Canvas</button>
          <button type="button" onClick={() => navigateWithTransition('/templates')}>Templates</button>
        </div>
        <div>
          <span>Workspace</span>
          <button type="button" onClick={() => navigateWithTransition('/settings')}>Settings</button>
          <button type="button" onClick={() => navigateWithTransition('/login')}>Log in</button>
        </div>
        <div>
          <span>Legal</span>
          <button type="button" onClick={() => setLegalTopic('privacy')}>Privacy</button>
          <button type="button" onClick={() => setLegalTopic('terms')}>Terms</button>
        </div>
        <div className="atelier-footer-social">
          <span>Contact</span>
          <a href="mailto:hello@whiteboard.local">Email</a>
        </div>
      </footer>

      {legalTopic && (
        <div
          className="atelier-legal-backdrop"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) setLegalTopic(null)
          }}
        >
          <div
            className="atelier-legal-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="atelier-legal-title"
          >
            <div className="atelier-legal-header">
              <span className="atelier-index">LEGAL / {legalTopic.toUpperCase()}</span>
              <button type="button" aria-label="Close legal notice" onClick={() => setLegalTopic(null)}>
                <X size={16} />
              </button>
            </div>
            <h3 id="atelier-legal-title">
              {legalTopic === 'privacy' ? 'Privacy Policy' : 'Terms of Use'}
            </h3>
            <p>
              {legalTopic === 'privacy'
                ? 'Whiteboard is local-first: your boards, shapes, and templates are stored directly in your browser storage and IndexedDB, and never leave your device unless you export or share them.'
                : 'Whiteboard is provided as a visual thinking workspace for local drafting, diagramming, and exporting your own documents. You retain full ownership of everything you create.'}
            </p>
            <button className="atelier-primary" type="button" onClick={() => setLegalTopic(null)}>
              Done
            </button>
          </div>
        </div>
      )}

      <AnimatePresence>
        {transitionTarget && (
          <motion.div
            className="atelier-route-wipe"
            role="status"
            aria-live="polite"
            initial={prefersReducedMotion ? false : { y: '100%' }}
            animate={{ y: '0%' }}
            exit={{ y: '100%' }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.22, ease: ARCHITECTURAL_EASE }}
          >
            <div className="atelier-route-wipe-inner">
              <span className="atelier-index">WHITEBOARD // TRANSITION</span>
              <strong>OPENING {ROUTE_LABELS[transitionTarget] ?? 'WORKSPACE'}</strong>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  )
}


