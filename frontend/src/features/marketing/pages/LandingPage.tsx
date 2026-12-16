import { memo, useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AnimatePresence,
  motion,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useTransform,
} from 'motion/react'
import { ArrowDown, ArrowUpRight, ChevronDown, Layers, PenTool, RotateCcw, Share2, StickyNote, Terminal, X } from 'lucide-react'
import { DiagramConnectorLayer } from '../components/DiagramConnectorLayer'
import type { DiagramEdge } from '../components/diagramGeometry'
import './LandingPage.css'

interface HeroNode {
  id: 'idea' | 'flow' | 'system' | 'note'
  index: string
  label: string
  detail: string
  accent: string
  borderStyle?: 'solid' | 'dashed'
  variant?: 'card' | 'sticky'
  position: { left?: string; right?: string; top?: string; bottom?: string }
  scatterOffset: { x: number; y: number; rotate: number }
  enterOrder: number
}

interface AskPreset {
  id: string
  label: string
  prompt: string
  nodes: readonly [string, string, string]
}

interface ScrollExplainStage {
  id: string
  step: string
  title: string
  summary: string
  tag: string
}

type CapabilityId = 'shapes' | 'connect' | 'notes' | 'organize'

interface CapabilityDemo {
  id: CapabilityId
  label: string
  kicker: string
  title: string
  description: string
  shortcuts: readonly string[]
  meta: string
}

const HERO_NODES: readonly HeroNode[] = [
  {
    id: 'flow',
    index: 'CENTER',
    label: 'Main Idea',
    detail: 'Main idea — click, hover, or drag any card to arrange the board.',
    accent: '#08090B',
    position: { left: '36%', top: '38%' },
    scatterOffset: { x: -48, y: -32, rotate: -6 },
    enterOrder: 1,
  },
  {
    id: 'idea',
    index: 'STEP 1',
    label: 'Quick Notes',
    detail: 'Quick notes — capture rough thoughts as soon as they come up.',
    accent: '#292D34',
    position: { left: '5%', top: '14%' },
    scatterOffset: { x: 44, y: 68, rotate: 5 },
    enterOrder: 2,
  },
  {
    id: 'system',
    index: 'STEP 2',
    label: 'Diagram',
    detail: 'Diagram — group connected steps together in one view.',
    accent: '#42556E',
    position: { right: '5%', top: '14%' },
    scatterOffset: { x: -36, y: 84, rotate: -5 },
    enterOrder: 3,
  },
  {
    id: 'note',
    index: 'STICKY NOTE',
    label: 'Key Summary',
    detail: 'Sticky note — highlight key takeaways you can save or export.',
    accent: '#7C6643',
    borderStyle: 'solid',
    variant: 'sticky',
    position: { right: '10%', bottom: '12%' },
    scatterOffset: { x: -64, y: -74, rotate: 7 },
    enterOrder: 4,
  },
]

const HERO_EDGES: readonly DiagramEdge[] = [
  { id: 'hero-1', from: 'hero-idea', to: 'hero-flow', animated: true, delayMs: 40 },
  { id: 'hero-2', from: 'hero-flow', to: 'hero-system', animated: true, delayMs: 170 },
  { id: 'hero-3', from: 'hero-flow', to: 'hero-note', animated: true, delayMs: 300 },
]

const ASK_PRESETS: readonly AskPreset[] = [
  {
    id: 'internet',
    label: 'Internet basics',
    prompt: 'How does the internet work?',
    nodes: ['Browser', 'Address Lookup', 'Web Server'],
  },
  {
    id: 'launch',
    label: 'Product launch',
    prompt: 'What steps lead to launch day?',
    nodes: ['Define Goal', 'Build & Test', 'Share Publicly'],
  },
  {
    id: 'study',
    label: 'Team review',
    prompt: 'How does feedback move forward?',
    nodes: ['Draft Board', 'Team Notes', 'Final Plan'],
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
  '1. Add a rough note',
  '2. Update text in place',
  '3. Highlight key takeaways',
] as const

const STORY_TABS = [
  { id: 'start', label: '01 Question' },
  { id: 'ideas', label: '02 Ideas' },
  { id: 'connect', label: '03 Connect' },
  { id: 'refine', label: '04 Organize' },
  { id: 'save', label: '05 Result' },
] as const

const SCROLL_EXPLAIN_STAGES: readonly ScrollExplainStage[] = [
  {
    id: 'stage-start',
    step: '01',
    tag: 'QUESTION',
    title: 'Start with a question',
    summary: 'Open a board and write down a question, goal, or initial prompt.',
  },
  {
    id: 'stage-ideas',
    step: '02',
    tag: 'IDEAS',
    title: 'Add related ideas',
    summary: 'Drop shapes, rough sketches, and sticky notes onto the open canvas.',
  },
  {
    id: 'stage-connect',
    step: '03',
    tag: 'CONNECT',
    title: 'Connect your ideas',
    summary: 'Draw lines and directional arrows to link related concepts together.',
  },
  {
    id: 'stage-refine',
    step: '04',
    tag: 'ORGANIZE',
    title: 'Arrange into structure',
    summary: 'Group and refine card placement until the whole flow reads clearly.',
  },
  {
    id: 'stage-save',
    step: '05',
    tag: 'RESULT',
    title: 'Save your visual plan',
    summary: 'Your boards save automatically in your browser so you can revisit or export anytime.',
  },
]

const CAPABILITY_DEMOS: readonly CapabilityDemo[] = [
  {
    id: 'shapes',
    label: 'Draw freely',
    kicker: 'Draw freely',
    title: 'Draw freely',
    description: 'Sketch with the pen or use shapes to build clear diagrams.',
    shortcuts: ['Freehand pen', 'Rectangles', 'Circles', 'Diamonds'],
    meta: 'Pen · Shapes',
  },
  {
    id: 'connect',
    label: 'Connect ideas',
    kicker: 'Connect ideas',
    title: 'Connect ideas',
    description: 'Use lines and arrows to show how different elements relate.',
    shortcuts: ['Lines', 'Arrows', 'Switch style above'],
    meta: 'Lines · Arrows',
  },
  {
    id: 'notes',
    label: 'Add notes',
    kicker: 'Add notes',
    title: 'Add notes',
    description: 'Place sticky notes and text alongside your diagrams.',
    shortcuts: ['Sticky notes', 'Text blocks', 'Inline editing'],
    meta: 'Sticky notes · Text',
  },
  {
    id: 'organize',
    label: 'Organize your work',
    kicker: 'Organize your work',
    title: 'Organize your work',
    description: 'Move, edit, and arrange elements to make your ideas easier to understand.',
    shortcuts: ['Move & resize', 'Frames', 'Layers'],
    meta: 'Move · Edit · Arrange',
  },
]

type LegalTopic = 'privacy' | 'terms' | null

const EDITORIAL_EASE = [0.19, 1, 0.22, 1] as const
const ARCHITECTURAL_EASE = [0.22, 1, 0.36, 1] as const

const CAN_OBSERVE_VIEWPORT = typeof IntersectionObserver !== 'undefined'

function getSideEnterProps(
  prefersReducedMotion: boolean,
  side: 'left' | 'right',
  delay = 0,
  distance = 42
) {
  if (prefersReducedMotion || !CAN_OBSERVE_VIEWPORT) {
    return {}
  }
  return {
    initial: { opacity: 0, x: side === 'left' ? -distance : distance, y: 12 },
    whileInView: { opacity: 1, x: 0, y: 0 },
    viewport: { once: true, amount: 0.14 } as const,
    transition: { duration: 0.56, delay, ease: EDITORIAL_EASE },
  }
}

function getLimeWipeProps(prefersReducedMotion: boolean, delay = 0.08) {
  if (prefersReducedMotion || !CAN_OBSERVE_VIEWPORT) {
    return null
  }
  return {
    initial: { scaleX: 1 },
    whileInView: { scaleX: 0 },
    viewport: { once: true, amount: 0.2 } as const,
    transition: { duration: 0.62, delay, ease: EDITORIAL_EASE },
    style: { transformOrigin: 'right center' } as const,
  }
}

const ROUTE_LABELS: Record<string, string> = {
  '/dashboard': 'MY BOARDS',
  '/templates': 'TEMPLATES',
  '/login': 'SIGN IN',
  '/settings': 'SETTINGS',
}

const ScrollStorySection = memo(function ScrollStorySection({
  pageRef,
  prefersReducedMotion,
}: {
  pageRef: RefObject<HTMLElement | null>
  prefersReducedMotion: boolean
}) {
  const scrollStoryRef = useRef<HTMLDivElement>(null)
  const scrollStoryHeightRef = useRef(0)
  const [activeExplainStage, setActiveExplainStage] = useState(prefersReducedMotion ? 4 : 0)

  useEffect(() => {
    const el = scrollStoryRef.current
    if (!el) return
    const syncHeight = () => {
      scrollStoryHeightRef.current = el.getBoundingClientRect().height
    }
    syncHeight()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(syncHeight)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const { scrollYProgress: explainProgress } = useScroll({
    target: scrollStoryRef,
    container: pageRef,
    offset: ['start 0.78', 'end 0.72'],
  })

  useMotionValueEvent(explainProgress, 'change', (latest) => {
    if (prefersReducedMotion) return
    if (scrollStoryHeightRef.current < 40) return
    const nextStage = latest < 0.18 ? 0 : latest < 0.38 ? 1 : latest < 0.58 ? 2 : latest < 0.8 ? 3 : 4
    setActiveExplainStage((prev) => (prev === nextStage ? prev : nextStage))
  })

  const stickyDepthY = useTransform(
    explainProgress,
    [0, 1],
    prefersReducedMotion ? [0, 0] : [10, -10]
  )

  const jumpToStage = (index: number) => {
    setActiveExplainStage(index)
    const target = pageRef.current?.querySelector<HTMLElement>('#story')
    if (target && typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth', block: 'start' })
    }
  }

  return (
    <>
      <div className="obsidian-statement-band">
        <motion.div {...getSideEnterProps(prefersReducedMotion, 'left', 0, 36)}>
          <span className="obsidian-tag is-lime">How It Works</span>
          <h2>From first thought to clear plan.</h2>
        </motion.div>

        <motion.div
          className="obsidian-story-tabs"
          role="tablist"
          aria-label="How it works steps"
          {...getSideEnterProps(prefersReducedMotion, 'right', 0.1, 36)}
        >
          {STORY_TABS.map((tab, index) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeExplainStage === index}
              className={activeExplainStage === index ? 'is-active' : undefined}
              onClick={() => jumpToStage(index)}
            >
              {tab.label}
            </button>
          ))}
        </motion.div>
      </div>

      <div className="obsidian-scroll-story" ref={scrollStoryRef}>
        <motion.div
          className="obsidian-scroll-stages"
          {...getSideEnterProps(prefersReducedMotion, 'left', 0.06, 32)}
        >
          {SCROLL_EXPLAIN_STAGES.map((stage, index) => {
            const isActive = activeExplainStage === index
            return (
              <button
                key={stage.id}
                type="button"
                aria-pressed={isActive}
                className={`obsidian-scroll-stage-item${isActive ? ' is-active' : ''}`}
                onClick={() => setActiveExplainStage(index)}
              >
                <div className="obsidian-scroll-stage-head">
                  <span>STEP {stage.step} · {stage.tag}</span>
                  <span>{isActive ? 'ACTIVE' : 'VIEW'}</span>
                </div>
                <h4>{stage.title}</h4>
                <p>{stage.summary}</p>
              </button>
            )
          })}
        </motion.div>

        <motion.div
          className="obsidian-scroll-sticky"
          style={{ y: stickyDepthY }}
          {...getSideEnterProps(prefersReducedMotion, 'right', 0.14, 38)}
        >
          <motion.div
            className="obsidian-scroll-canvas"
            animate={prefersReducedMotion ? undefined : {
              rotateX: activeExplainStage === 3 ? 2.5 : 0,
              rotateY: activeExplainStage === 3 ? -2.5 : 0,
            }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.35, ease: ARCHITECTURAL_EASE }}
          >
            <div className="obsidian-scroll-canvas-head">
              <span>HOW A BOARD COMES TOGETHER · <strong>STEP {activeExplainStage + 1} OF 5</strong></span>
              <span>{SCROLL_EXPLAIN_STAGES[activeExplainStage]?.tag ?? 'RESULT'}</span>
            </div>
            <div className="obsidian-scroll-progress-track" aria-hidden="true">
              <motion.div
                className="obsidian-scroll-progress-bar"
                style={{ scaleX: prefersReducedMotion ? 1 : explainProgress }}
              />
            </div>

            <svg className="obsidian-scroll-svg" viewBox="0 0 520 310" aria-hidden="true">
              <motion.g
                initial={false}
                animate={{
                  opacity: 1,
                  y: activeExplainStage === 0 ? -4 : 0,
                }}
                transition={{ duration: prefersReducedMotion ? 0 : 0.28, ease: ARCHITECTURAL_EASE }}
              >
                <rect x="28" y="120" width="128" height="66" rx="2" fill="#FFFFFF" stroke="#08090B" strokeWidth="1.8" />
                <text x="92" y="144" textAnchor="middle" fill="#646870" fontSize="9" fontFamily="Space Mono, monospace">01 QUESTION</text>
                <text x="92" y="164" textAnchor="middle" fill="#08090B" fontSize="11" fontWeight="700" fontFamily="Space Grotesk, sans-serif">Main Topic</text>
              </motion.g>

              <motion.g
                initial={false}
                animate={{
                  opacity: activeExplainStage >= 3 ? 1 : 0,
                }}
                transition={{ duration: prefersReducedMotion ? 0 : 0.28 }}
              >
                <rect
                  x="194"
                  y="32"
                  width="150"
                  height="242"
                  rx="2"
                  fill="rgba(255,255,255,0.45)"
                  stroke="#292D34"
                  strokeWidth="1.4"
                  strokeDasharray="6 4"
                />
                <text x="206" y="47" fill="#42556E" fontSize="8" fontFamily="Space Mono, monospace">ORGANIZED GROUP</text>
              </motion.g>

              <motion.g
                initial={false}
                animate={{
                  opacity: activeExplainStage >= 1 ? 1 : 0.08,
                  y: activeExplainStage >= 3 ? 0 : activeExplainStage >= 1 ? 6 : 16,
                  x: activeExplainStage >= 3 ? 0 : activeExplainStage >= 1 ? -10 : 0,
                }}
                transition={{ duration: prefersReducedMotion ? 0 : 0.34, ease: ARCHITECTURAL_EASE }}
              >
                <rect x="208" y="60" width="122" height="56" rx="2" fill="#FFFFFF" stroke="#42556E" strokeWidth="1.6" />
                <text x="269" y="83" textAnchor="middle" fill="#42556E" fontSize="8" fontFamily="Space Mono, monospace">IDEA A</text>
                <text x="269" y="100" textAnchor="middle" fill="#08090B" fontSize="10" fontWeight="700" fontFamily="Space Mono, monospace">Key Detail</text>

                <rect x="208" y="196" width="122" height="56" rx="2" fill="#E9C86A" stroke="#7C6643" strokeWidth="1.6" />
                <text x="269" y="219" textAnchor="middle" fill="#5C4924" fontSize="8" fontFamily="Space Mono, monospace">NOTE B</text>
                <text x="269" y="236" textAnchor="middle" fill="#08090B" fontSize="10" fontWeight="700" fontFamily="Space Mono, monospace">Next Step</text>
              </motion.g>

              <motion.g
                initial={false}
                animate={{ opacity: activeExplainStage >= 2 ? 1 : 0 }}
                transition={{ duration: prefersReducedMotion ? 0 : 0.28 }}
              >
                <motion.path
                  d="M 156 146 L 208 90 M 156 162 L 208 220"
                  fill="none"
                  stroke="#08090B"
                  strokeWidth="1.8"
                  initial={false}
                  animate={{ pathLength: activeExplainStage >= 2 ? 1 : 0 }}
                  transition={{ duration: prefersReducedMotion ? 0 : 0.42, ease: ARCHITECTURAL_EASE }}
                />
                <path d="M 200 88 L 209 89 L 206 97 M 206 212 L 209 221 L 200 219" fill="none" stroke="#08090B" strokeWidth="1.6" />
              </motion.g>

              <motion.g
                initial={false}
                animate={{
                  opacity: activeExplainStage >= 4 ? 1 : 0.08,
                  x: activeExplainStage >= 4 ? 0 : 10,
                }}
                transition={{ duration: prefersReducedMotion ? 0 : 0.34, ease: ARCHITECTURAL_EASE }}
              >
                <motion.path
                  d="M 330 88 L 378 138 M 330 222 L 378 168"
                  fill="none"
                  stroke="#08090B"
                  strokeWidth="1.8"
                  initial={false}
                  animate={{ pathLength: activeExplainStage >= 4 ? 1 : 0 }}
                  transition={{ duration: prefersReducedMotion ? 0 : 0.36 }}
                />
                <rect x="378" y="114" width="114" height="78" rx="2" fill="#121418" stroke="#08090B" strokeWidth="2" />
                <text x="435" y="142" textAnchor="middle" fill="#C5FF70" fontSize="9" fontFamily="Space Mono, monospace">
                  SAVED RESULT
                </text>
                <text x="435" y="164" textAnchor="middle" fill="#F0F0EC" fontSize="11" fontWeight="700" fontFamily="Space Grotesk, sans-serif">
                  Clear Plan
                </text>
                <rect x="373" y="109" width="6" height="6" fill="#C5FF70" stroke="#08090B" />
                <rect x="489" y="109" width="6" height="6" fill="#C5FF70" stroke="#08090B" />
                <rect x="489" y="189" width="6" height="6" fill="#C5FF70" stroke="#08090B" />
                <rect x="373" y="189" width="6" height="6" fill="#C5FF70" stroke="#08090B" />
              </motion.g>
            </svg>
          </motion.div>
        </motion.div>
      </div>
    </>
  )
})

const StepsShowcaseSection = memo(function StepsShowcaseSection({
  prefersReducedMotion,
  navigateWithTransition,
}: {
  prefersReducedMotion: boolean
  navigateWithTransition: (path: string) => void
}) {
  const drawStageRef = useRef<HTMLDivElement>(null)
  const editStageRef = useRef<HTMLDivElement>(null)
  const [selectedEditNode, setSelectedEditNode] = useState<'concept' | 'verified'>('verified')
  const [explainStep, setExplainStep] = useState(0)
  const limeWipe = getLimeWipeProps(prefersReducedMotion, 0.14)

  return (
    <div className="obsidian-steps-sequence">
      <article id="step-draw" className="obsidian-step-row">
        <motion.div
          className="obsidian-step-numeral"
          aria-hidden="true"
          {...getSideEnterProps(prefersReducedMotion, 'left', 0, 28)}
        >
          01
        </motion.div>
        <motion.div
          className="obsidian-step-copy"
          {...getSideEnterProps(prefersReducedMotion, 'left', 0.06, 36)}
        >
          <span className="obsidian-tag is-steel">Sketch &amp; Shapes</span>
          <h3>Combine freehand notes with neat blocks.</h3>
          <p>
            Write quick reminders alongside structured boxes so rough ideas and clear steps live on the same board.
          </p>
        </motion.div>
        <motion.div
          className="obsidian-diagram-wrap"
          {...getSideEnterProps(prefersReducedMotion, 'right', 0.14, 42)}
        >
          <div className="obsidian-diagram-panel">
            <div className="obsidian-diagram-frame">
              {limeWipe && (
                <motion.div className="obsidian-lime-reveal-sweep" aria-hidden="true" {...limeWipe} />
              )}
              <div
                ref={drawStageRef}
                style={{ position: 'relative', width: '100%', height: '220px' }}
              >
              <DiagramConnectorLayer
                containerRef={drawStageRef}
                edges={DRAW_EDGES}
                reducedMotion={prefersReducedMotion}
              />
              <svg
                style={{
                  position: 'absolute',
                  inset: 0,
                  width: '100%',
                  height: '100%',
                  pointerEvents: 'none',
                  zIndex: 1,
                }}
                viewBox="0 0 360 214"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <path
                  d="M 38 38 C 110 14, 210 44, 290 26"
                  fill="none"
                  stroke="#42556E"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
              </svg>
              <span
                style={{
                  position: 'absolute',
                  right: '8%',
                  top: '13%',
                  zIndex: 2,
                  color: '#292D34',
                  fontFamily: 'var(--font-mono)',
                  fontSize: '10px',
                  letterSpacing: '0.03em',
                }}
              >
                Freehand note
              </span>
              <div
                data-node-id="draw-input"
                className="obsidian-node-box"
                style={{
                  left: '3%',
                  top: '44%',
                  width: '25%',
                  height: '52px',
                  background: '#FFFFFF',
                }}
              >
                Idea
              </div>
              <div
                data-node-id="draw-system"
                className="obsidian-node-box"
                style={{
                  left: '37%',
                  top: '28%',
                  width: '26%',
                  height: '52px',
                  background: '#121418',
                  color: '#C5FF70',
                  borderColor: '#08090B',
                }}
              >
                Key Step
              </div>
              <div
                data-node-id="draw-output"
                className="obsidian-node-box"
                style={{
                  right: '3%',
                  top: '24%',
                  width: '25%',
                  height: '48px',
                  background: '#FFFFFF',
                }}
              >
                Result
              </div>
              <div
                data-node-id="draw-store"
                className="obsidian-node-box"
                style={{
                  right: '14%',
                  bottom: '8%',
                  width: '26%',
                  height: '48px',
                  borderStyle: 'dashed',
                  background: '#E3E6EB',
                }}
              >
                Notes
              </div>
              </div>
            </div>
          </div>
        </motion.div>
      </article>

      <article id="step-edit" className="obsidian-step-row">
        <motion.div
          className="obsidian-step-numeral"
          aria-hidden="true"
          {...getSideEnterProps(prefersReducedMotion, 'left', 0, 28)}
        >
          02
        </motion.div>
        <motion.div
          className="obsidian-step-copy"
          {...getSideEnterProps(prefersReducedMotion, 'left', 0.06, 36)}
        >
          <span className="obsidian-tag is-lime">Edit &amp; Focus</span>
          <h3>Click shapes to edit and refine.</h3>
          <p>
            Select any card on the canvas to adjust its position or update labels right where they sit.
          </p>
          <div className="obsidian-chip-group">
            {EXPLAIN_STEPS.map((label, index) => (
              <button
                key={label}
                type="button"
                className="obsidian-chip-btn"
                onClick={() => setExplainStep(index)}
                style={{
                  borderColor: explainStep === index ? '#C5FF70' : '#292D34',
                  background: explainStep === index ? '#C5FF70' : '#121418',
                  color: explainStep === index ? '#08090B' : '#A5A7AD',
                  fontWeight: explainStep === index ? 700 : 500,
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            className="obsidian-btn-primary"
            style={{ marginTop: '20px', height: '40px' }}
            type="button"
            onClick={() => navigateWithTransition('/dashboard')}
          >
            Try it in a board <ArrowUpRight size={14} />
          </button>
        </motion.div>

        <motion.div
          className="obsidian-diagram-wrap"
          {...getSideEnterProps(prefersReducedMotion, 'right', 0.14, 42)}
        >
          <div className="obsidian-diagram-panel">
            <div className="obsidian-diagram-frame">
              {limeWipe && (
                <motion.div className="obsidian-lime-reveal-sweep" aria-hidden="true" {...limeWipe} />
              )}
              <div
                ref={editStageRef}
                style={{ position: 'relative', width: '100%', height: '220px' }}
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
                className="obsidian-node-box"
                style={{
                  left: '8%',
                  top: '26%',
                  width: '34%',
                  height: '58px',
                  background: '#FFFFFF',
                  fontSize: '12px',
                }}
              >
                Draft idea
                {selectedEditNode === 'concept' && (
                  <div className="obsidian-handles" aria-hidden="true"><i /><i /><i /><i /></div>
                )}
              </button>
              <button
                type="button"
                data-node-id="edit-verified"
                aria-pressed={selectedEditNode === 'verified'}
                onClick={() => setSelectedEditNode('verified')}
                className="obsidian-node-box"
                style={{
                  right: '8%',
                  top: '44%',
                  width: '34%',
                  height: '58px',
                  background: '#121418',
                  color: '#C5FF70',
                  borderColor: '#08090B',
                }}
              >
                Final note
                {selectedEditNode === 'verified' && (
                  <div className="obsidian-handles" aria-hidden="true"><i /><i /><i /><i /></div>
                )}
              </button>
              <div
                style={{
                  position: 'absolute',
                  left: '8%',
                  bottom: '6%',
                  zIndex: 2,
                  display: 'flex',
                  gap: '14px',
                  border: '1px solid #292D34',
                  borderRadius: '2px',
                  padding: '7px 12px',
                  background: '#121418',
                  color: '#F0F0EC',
                  fontFamily: 'var(--font-mono)',
                  fontSize: '10px',
                }}
              >
                <div>
                  <small style={{ color: '#858993' }}>SELECTED</small>{' '}
                  <strong>{selectedEditNode === 'concept' ? 'Draft idea' : 'Final note'}</strong>
                </div>
                <div>
                  <small style={{ color: '#858993' }}>STEP</small>{' '}
                  <strong style={{ color: '#C5FF70' }}>{explainStep + 1} / 3</strong>
                </div>
              </div>
              </div>
            </div>
          </div>
        </motion.div>
      </article>
    </div>
  )
})

const CapabilitiesSection = memo(function CapabilitiesSection({
  pageRef,
  prefersReducedMotion,
}: {
  pageRef: RefObject<HTMLElement | null>
  prefersReducedMotion: boolean
}) {
  const capStoryRef = useRef<HTMLDivElement>(null)
  const capViewportRef = useRef<HTMLDivElement>(null)
  const capTrackRef = useRef<HTMLDivElement>(null)
  const capCanvasRef = useRef<HTMLDivElement>(null)
  const capDragSessionRef = useRef<{
    target: 'note' | 'organize'
    startX: number
    startY: number
    originX: number
    originY: number
  } | null>(null)

  const [activeCapabilityId, setActiveCapabilityId] = useState<CapabilityId>('shapes')
  const [maxTravelPx, setMaxTravelPx] = useState(960)
  const [shapeToolMode, setShapeToolMode] = useState<'pen' | 'shapes'>('pen')
  const [connectorPreviewMode, setConnectorPreviewMode] = useState<'arrow' | 'line'>('arrow')
  const [notePromptIndex, setNotePromptIndex] = useState<0 | 1>(0)
  const [noteOffset, setNoteOffset] = useState({ x: 0, y: 0 })
  const [organizeFocusedCard, setOrganizeFocusedCard] = useState<'card-1' | 'selected'>('selected')
  const [organizeOffset, setOrganizeOffset] = useState({ x: 0, y: 0 })

  useEffect(() => {
    const updateTravel = () => {
      const viewport = capViewportRef.current
      const track = capTrackRef.current
      if (!viewport || !track) return
      capStoryHeightRef.current = capStoryRef.current?.getBoundingClientRect().height ?? 0
      const overflow = Math.max(0, track.scrollWidth - viewport.clientWidth)
      if (overflow > 0) {
        setMaxTravelPx(overflow)
      }
    }

    updateTravel()
    window.addEventListener('resize', updateTravel)
    return () => window.removeEventListener('resize', updateTravel)
  }, [])

  const capStoryHeightRef = useRef(0)

  const { scrollYProgress: capProgress } = useScroll({
    target: capStoryRef,
    container: pageRef,
    offset: ['start 0.08', 'end 0.92'],
  })

  const capTrackX = useTransform(
    capProgress,
    [0, 1],
    prefersReducedMotion ? [0, 0] : [0, -maxTravelPx]
  )

  useMotionValueEvent(capProgress, 'change', (latest) => {
    if (capStoryHeightRef.current < 40) return
    const nextCapability: CapabilityId =
      latest < 0.25 ? 'shapes' : latest < 0.5 ? 'connect' : latest < 0.75 ? 'notes' : 'organize'
    setActiveCapabilityId((prev) => (prev === nextCapability ? prev : nextCapability))
  })

  useEffect(() => {
    const handlePointerMove = (event: PointerEvent) => {
      const capSession = capDragSessionRef.current
      if (!capSession) return
      const dx = Math.max(-52, Math.min(52, capSession.originX + (event.clientX - capSession.startX)))
      const dy = Math.max(-28, Math.min(28, capSession.originY + (event.clientY - capSession.startY)))
      if (capSession.target === 'note') {
        setNoteOffset({ x: dx, y: dy })
      } else {
        setOrganizeOffset({ x: dx, y: dy })
      }
    }

    const handlePointerUp = () => {
      capDragSessionRef.current = null
    }

    window.addEventListener('pointermove', handlePointerMove)
    window.addEventListener('pointerup', handlePointerUp)
    window.addEventListener('pointercancel', handlePointerUp)
    return () => {
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('pointerup', handlePointerUp)
      window.removeEventListener('pointercancel', handlePointerUp)
    }
  }, [])

  const startCapDrag = (target: 'note' | 'organize', event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return
    const origin = target === 'note' ? noteOffset : organizeOffset
    capDragSessionRef.current = {
      target,
      startX: event.clientX,
      startY: event.clientY,
      originX: origin.x,
      originY: origin.y,
    }
  }

  const nudgeCapItem = (target: 'note' | 'organize', event: React.KeyboardEvent<HTMLButtonElement>) => {
    const step = 8
    const deltas: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    }
    const delta = deltas[event.key]
    if (!delta) return
    event.preventDefault()
    const updater = (curr: { x: number; y: number }) => ({
      x: Math.max(-52, Math.min(52, curr.x + delta[0])),
      y: Math.max(-28, Math.min(28, curr.y + delta[1])),
    })
    if (target === 'note') {
      setNoteOffset(updater)
    } else {
      setOrganizeOffset(updater)
    }
  }

  return (
    <section
      className="obsidian-capabilities"
      id="features"
      aria-label="What You Can Do"
      ref={capStoryRef}
    >
      <div className="obsidian-cap-sticky-frame">
        <motion.div
          className="obsidian-cap-header"
          {...getSideEnterProps(prefersReducedMotion, 'left', 0, 36)}
        >
          <div>
            <span className="obsidian-tag is-lime">What You Can Do</span>
            <h2>Everything you need on one canvas.</h2>
          </div>
        </motion.div>

        <motion.div
          className="obsidian-cap-track-viewport"
          ref={capViewportRef}
          {...getSideEnterProps(prefersReducedMotion, 'right', 0.1, 44)}
        >
          <motion.div
            className="obsidian-cap-track"
            ref={capTrackRef}
            style={{ x: capTrackX }}
          >
            {CAPABILITY_DEMOS.map((item, idx) => {
              const isCurrent = item.id === activeCapabilityId
              return (
                <article
                  key={item.id}
                  className={`obsidian-cap-slide obsidian-cap-stage${isCurrent ? ' is-active' : ''}`}
                  aria-current={isCurrent ? 'step' : undefined}
                  role="region"
                  aria-label={item.label}
                >
                  <div className="obsidian-cap-preview">
                    <div className="obsidian-demo-workbench-head">
                      <span className="obsidian-cap-tab-left">
                        {item.id === 'shapes' && <PenTool size={14} />}
                        {item.id === 'connect' && <Share2 size={14} />}
                        {item.id === 'notes' && <StickyNote size={14} />}
                        {item.id === 'organize' && <Layers size={14} />}
                        <span>0{idx + 1} · {item.kicker}</span>
                      </span>
                      {item.id === 'shapes' && (
                        <button
                          type="button"
                          className="obsidian-mini-btn"
                          onClick={() => setShapeToolMode((mode) => (mode === 'pen' ? 'shapes' : 'pen'))}
                        >
                          Tool: {shapeToolMode === 'pen' ? 'Pen' : 'Shapes'}
                        </button>
                      )}
                      {item.id === 'connect' && (
                        <button
                          type="button"
                          className="obsidian-mini-btn"
                          onClick={() => setConnectorPreviewMode((m) => (m === 'arrow' ? 'line' : 'arrow'))}
                        >
                          Style: {connectorPreviewMode === 'arrow' ? 'Arrow' : 'Line'}
                        </button>
                      )}
                      {item.id === 'notes' && (
                        <button
                          type="button"
                          className="obsidian-mini-btn"
                          onClick={() => setNoteOffset({ x: 0, y: 0 })}
                        >
                          Reset note
                        </button>
                      )}
                      {item.id === 'organize' && (
                        <button
                          type="button"
                          className="obsidian-mini-btn"
                          onClick={() => setOrganizeOffset({ x: 0, y: 0 })}
                        >
                          Reset card
                        </button>
                      )}
                    </div>

                    <div
                      className="obsidian-cap-canvas"
                      ref={idx === 0 ? capCanvasRef : undefined}
                    >
                        {item.id === 'shapes' && (
                          <svg className="obsidian-cap-svg" viewBox="0 0 460 190" aria-hidden="true">
                            <rect
                              x="26"
                              y="42"
                              width="102"
                              height="68"
                              rx="2"
                              fill="#FFFFFF"
                              stroke={shapeToolMode === 'shapes' ? '#3C6B14' : '#08090B'}
                              strokeWidth={shapeToolMode === 'shapes' ? '2.4' : '1.6'}
                            />
                            <text x="77" y="80" textAnchor="middle" fill="#08090B" fontSize="10" fontWeight="700" fontFamily="Space Mono, monospace">Step</text>
                            <path
                              d="M 205 24 L 258 76 L 205 128 L 152 76 Z"
                              fill="#FFFFFF"
                              stroke={shapeToolMode === 'shapes' ? '#3C6B14' : '#42556E'}
                              strokeWidth={shapeToolMode === 'shapes' ? '2.4' : '1.6'}
                            />
                            <text x="205" y="80" textAnchor="middle" fill="#42556E" fontSize="10" fontWeight="700" fontFamily="Space Mono, monospace">Choice</text>
                            <ellipse
                              cx="318"
                              cy="76"
                              rx="44"
                              ry="30"
                              fill="#FFFFFF"
                              stroke={shapeToolMode === 'shapes' ? '#3C6B14' : '#08090B'}
                              strokeWidth={shapeToolMode === 'shapes' ? '2.4' : '1.6'}
                            />
                            <text x="318" y="80" textAnchor="middle" fill="#08090B" fontSize="10" fontWeight="700" fontFamily="Space Mono, monospace">Start</text>
                            <rect x="378" y="34" width="66" height="86" rx="2" fill="#E9C86A" stroke="#7C6643" strokeWidth="1.6" />
                            <text x="411" y="72" textAnchor="middle" fill="#08090B" fontSize="9" fontWeight="700" fontFamily="Space Mono, monospace">Note</text>
                            <text x="411" y="88" textAnchor="middle" fill="#5C4924" fontSize="8" fontFamily="Space Mono, monospace">Label</text>
                            <motion.path
                              key={`pen-${shapeToolMode}`}
                              d="M 42 152 Q 160 128, 286 154 T 426 146"
                              fill="none"
                              stroke="#D6533B"
                              strokeWidth={shapeToolMode === 'pen' ? '3' : '1.6'}
                              strokeOpacity={shapeToolMode === 'pen' ? 1 : 0.45}
                              strokeLinecap="round"
                              initial={prefersReducedMotion ? false : { pathLength: 0 }}
                              animate={{ pathLength: 1 }}
                              transition={{ duration: prefersReducedMotion ? 0 : 0.65, ease: ARCHITECTURAL_EASE }}
                            />
                          </svg>
                        )}

                        {item.id === 'connect' && (
                          <svg className="obsidian-cap-svg" viewBox="0 0 460 190" aria-hidden="true">
                            <rect x="34" y="64" width="108" height="60" rx="2" fill="#FFFFFF" stroke="#08090B" strokeWidth="1.8" />
                            <text x="88" y="98" textAnchor="middle" fill="#08090B" fontSize="10" fontWeight="700" fontFamily="Space Mono, monospace">Start</text>
                            <rect x="180" y="30" width="108" height="60" rx="2" fill="#121418" stroke="#08090B" strokeWidth="1.8" />
                            <text x="234" y="64" textAnchor="middle" fill="#C5FF70" fontSize="10" fontWeight="700" fontFamily="Space Mono, monospace">Next Step</text>
                            <rect x="326" y="96" width="104" height="60" rx="2" fill="#FFFFFF" stroke="#42556E" strokeWidth="1.8" />
                            <text x="378" y="130" textAnchor="middle" fill="#08090B" fontSize="10" fontWeight="700" fontFamily="Space Mono, monospace">Finish</text>
                            <motion.path
                              d="M 142 92 L 180 62 M 288 62 L 326 120"
                              fill="none"
                              stroke="#08090B"
                              strokeWidth="2"
                              initial={false}
                              animate={{ pathLength: prefersReducedMotion || isCurrent ? 1 : 0.25 }}
                              transition={{ duration: prefersReducedMotion ? 0 : 0.45, ease: ARCHITECTURAL_EASE }}
                            />
                            {connectorPreviewMode === 'arrow' && (
                              <path d="M 171 61 L 181 62 L 178 71 M 317 118 L 326 121 L 325 111" fill="none" stroke="#D6533B" strokeWidth="2" strokeLinecap="round" />
                            )}
                          </svg>
                        )}

                        {item.id === 'notes' && (
                          <div className="obsidian-cap-interactive-stage">
                            <div className="obsidian-cap-card-static" style={{ left: '5%', top: '18%' }}>
                              <span>DIAGRAM</span>
                              <strong>Core Flow</strong>
                            </div>
                            <button
                              type="button"
                              className="obsidian-cap-sticky"
                              aria-label="Draggable sticky note"
                              onPointerDown={(event) => startCapDrag('note', event)}
                              onClick={() => setNotePromptIndex((prev) => (prev === 0 ? 1 : 0))}
                              onKeyDown={(event) => nudgeCapItem('note', event)}
                              style={{
                                left: '44%',
                                top: '12%',
                                transform: `translate3d(${noteOffset.x}px, ${noteOffset.y}px, 0)`,
                              }}
                            >
                              <span>Sticky Note</span>
                              <strong>{notePromptIndex === 0 ? 'Key idea here' : 'Important note'}</strong>
                              <small>Drag or tap</small>
                            </button>
                            <div
                              className="obsidian-cap-card-static is-dashed"
                              style={{ right: '4%', bottom: '12%' }}
                            >
                              <span>TEXT LABEL</span>
                              <strong>Easy to edit</strong>
                            </div>
                          </div>
                        )}

                        {item.id === 'organize' && (
                          <div className="obsidian-cap-interactive-stage">
                            <div className="obsidian-cap-group-frame">
                              <span>Project Group</span>
                              <button
                                type="button"
                                className={`obsidian-cap-org-card${organizeFocusedCard === 'card-1' ? ' is-selected' : ''}`}
                                onClick={() => setOrganizeFocusedCard('card-1')}
                                style={{ left: '8%', top: '28%' }}
                              >
                                Card 1
                              </button>
                              <button
                                type="button"
                                className={`obsidian-cap-org-card is-draggable${organizeFocusedCard === 'selected' ? ' is-selected' : ''}`}
                                aria-label="Draggable organized card"
                                onPointerDown={(event) => startCapDrag('organize', event)}
                                onClick={() => setOrganizeFocusedCard('selected')}
                                onKeyDown={(event) => nudgeCapItem('organize', event)}
                                style={{
                                  left: '52%',
                                  top: '24%',
                                  transform: `translate3d(${organizeOffset.x}px, ${organizeOffset.y}px, 0)`,
                                }}
                              >
                                Selected
                                {organizeFocusedCard === 'selected' && (
                                  <div className="obsidian-handles" aria-hidden="true"><i /><i /><i /><i /></div>
                                )}
                              </button>
                            </div>
                            <div className="obsidian-cap-minimap" aria-hidden="true">
                              <span>Overview</span>
                              <div className="obsidian-cap-minimap-box">
                                <i
                                  style={{
                                    left: '12%',
                                    top: '26%',
                                    borderColor: organizeFocusedCard === 'card-1' ? '#C5FF70' : '#B8C5D6',
                                  }}
                                />
                                <i
                                  style={{
                                    left: `${Math.max(38, Math.min(68, 52 + organizeOffset.x * 0.2))}%`,
                                    top: `${Math.max(12, Math.min(54, 28 + organizeOffset.y * 0.2))}%`,
                                    borderColor: organizeFocusedCard === 'selected' ? '#C5FF70' : '#B8C5D6',
                                  }}
                                />
                              </div>
                            </div>
                          </div>
                        )}
                    </div>

                    <div className="obsidian-cap-copy">
                      <h3>{item.title}</h3>
                      <p>{item.description}</p>
                      <div className="obsidian-cap-shortcuts">
                        {item.shortcuts.map((shortcut) => (
                          <span className="obsidian-cap-shortcut" key={shortcut}>{shortcut}</span>
                        ))}
                      </div>
                      <span className="obsidian-cap-meta-line">{item.shortcuts.join(' · ')}</span>
                    </div>
                  </div>
                </article>
              )
            })}
          </motion.div>
        </motion.div>
      </div>
    </section>
  )
})

export function LandingPage() {
  const navigate = useNavigate()
  const prefersReducedMotion = Boolean(useReducedMotion())

  const pageRef = useRef<HTMLElement>(null)
  const navRef = useRef<HTMLElement>(null)
  const heroRef = useRef<HTMLElement>(null)
  const heroStageRef = useRef<HTMLDivElement>(null)
  const askStageRef = useRef<HTMLDivElement>(null)
  const navTimerRef = useRef<number | null>(null)
  const dragSessionRef = useRef<{
    id: HeroNode['id']
    startX: number
    startY: number
    originX: number
    originY: number
    minDx: number
    maxDx: number
    minDy: number
    maxDy: number
    moved: boolean
  } | null>(null)
  const suppressClickNodeRef = useRef<HeroNode['id'] | null>(null)

  const [menuOpen, setMenuOpen] = useState(false)
  const [selectedHeroNodeId, setSelectedHeroNodeId] = useState<HeroNode['id']>('flow')
  const [hoveredHeroNodeId, setHoveredHeroNodeId] = useState<HeroNode['id'] | null>(null)
  const [heroReplayKey, setHeroReplayKey] = useState(0)
  const [heroLayoutVersion, setHeroLayoutVersion] = useState(0)
  const [heroStageStep, setHeroStageStep] = useState(prefersReducedMotion ? 6 : 1)
  const [nodeOffsets, setNodeOffsets] = useState<Partial<Record<HeroNode['id'], { x: number; y: number }>>>({})
  const [draggingNodeId, setDraggingNodeId] = useState<HeroNode['id'] | null>(null)
  const [askPresetId, setAskPresetId] = useState<string>('internet')
  const [askReplayKey, setAskReplayKey] = useState(0)
  const [legalTopic, setLegalTopic] = useState<LegalTopic>(null)
  const [transitionTarget, setTransitionTarget] = useState<string | null>(null)

  const { scrollYProgress: heroProgress } = useScroll({
    target: heroRef,
    container: pageRef,
    offset: ['start start', 'end start'],
  })

  const heroGridY = useTransform(heroProgress, [0, 1], prefersReducedMotion ? [0, 0] : [0, -28])
  const heroGeoY = useTransform(heroProgress, [0, 1], prefersReducedMotion ? [0, 0] : [0, 42])
  const heroCopyY = useTransform(heroProgress, [0, 1], prefersReducedMotion ? [0, 0] : [0, 14])
  const heroPreviewY = useTransform(heroProgress, [0, 1], prefersReducedMotion ? [0, 0] : [0, -24])

  const viewportRevealProps =
    prefersReducedMotion || typeof IntersectionObserver === 'undefined'
      ? {}
      : {
          initial: { opacity: 0, y: 20, clipPath: 'inset(4% 0% 0% 0%)' },
          whileInView: { opacity: 1, y: 0, clipPath: 'inset(0% 0% 0% 0%)' },
          viewport: { once: true, amount: 0.12 } as const,
          transition: { duration: 0.48, ease: EDITORIAL_EASE },
        }

  useEffect(() => {
    if (prefersReducedMotion) return
    const timers: number[] = [
      window.setTimeout(() => setHeroStageStep(2), 140),
      window.setTimeout(() => setHeroStageStep(3), 520),
      window.setTimeout(() => setHeroStageStep(4), 860),
      window.setTimeout(() => setHeroStageStep(5), 1180),
      window.setTimeout(() => setHeroStageStep(6), 1480),
    ]
    return () => {
      timers.forEach((timerId) => window.clearTimeout(timerId))
    }
  }, [heroReplayKey, prefersReducedMotion])

  useEffect(() => {
    if (!menuOpen) return
    const handlePointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && navRef.current?.contains(event.target)) return
      setMenuOpen(false)
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    window.addEventListener('pointerdown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [menuOpen])

  const activeHeroNode = HERO_NODES.find((node) => node.id === selectedHeroNodeId) ?? HERO_NODES[0]
  const hoveredHeroNode = hoveredHeroNodeId
    ? HERO_NODES.find((node) => node.id === hoveredHeroNodeId) ?? null
    : null
  const hasCustomHeroLayout = Object.keys(nodeOffsets).length > 0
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

  useEffect(() => {
    let dragRafId = 0
    let pendingDrag: { id: HeroNode['id']; x: number; y: number } | null = null

    const flushDrag = () => {
      dragRafId = 0
      const pending = pendingDrag
      if (!pending) return
      pendingDrag = null
      setNodeOffsets((prev) => ({
        ...prev,
        [pending.id]: { x: pending.x, y: pending.y },
      }))
      setHeroLayoutVersion((prev) => prev + 1)
    }

    const handlePointerMove = (event: PointerEvent) => {
      const session = dragSessionRef.current
      if (!session) return
      const rawDx = event.clientX - session.startX
      const rawDy = event.clientY - session.startY
      if (!session.moved && Math.hypot(rawDx, rawDy) >= 4) {
        session.moved = true
      }
      if (!session.moved) return

      const clampedDx = Math.max(session.minDx, Math.min(session.maxDx, session.originX + rawDx))
      const clampedDy = Math.max(session.minDy, Math.min(session.maxDy, session.originY + rawDy))
      pendingDrag = { id: session.id, x: clampedDx, y: clampedDy }
      if (!dragRafId) {
        dragRafId = window.requestAnimationFrame(flushDrag)
      }
    }

    const handlePointerUp = () => {
      const session = dragSessionRef.current
      if (!session) return
      if (dragRafId) {
        window.cancelAnimationFrame(dragRafId)
        flushDrag()
      }
      if (session.moved) {
        suppressClickNodeRef.current = session.id
      }
      dragSessionRef.current = null
      setDraggingNodeId(null)
    }

    window.addEventListener('pointermove', handlePointerMove)
    window.addEventListener('pointerup', handlePointerUp)
    window.addEventListener('pointercancel', handlePointerUp)
    return () => {
      if (dragRafId) window.cancelAnimationFrame(dragRafId)
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('pointerup', handlePointerUp)
      window.removeEventListener('pointercancel', handlePointerUp)
    }
  }, [])

  const startNodeDrag = (nodeId: HeroNode['id'], event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return
    const stageEl = heroStageRef.current
    const nodeEl = event.currentTarget
    const currentOffset = nodeOffsets[nodeId] ?? { x: 0, y: 0 }

    let minDx = -90
    let maxDx = 90
    let minDy = -70
    let maxDy = 70
    if (stageEl) {
      const stageRect = stageEl.getBoundingClientRect()
      const nodeRect = nodeEl.getBoundingClientRect()
      const baseLeft = nodeRect.left - currentOffset.x
      const baseTop = nodeRect.top - currentOffset.y
      minDx = stageRect.left + 8 - baseLeft
      maxDx = stageRect.right - 8 - (baseLeft + nodeRect.width)
      minDy = stageRect.top + 8 - baseTop
      maxDy = stageRect.bottom - 8 - (baseTop + nodeRect.height)
    }

    dragSessionRef.current = {
      id: nodeId,
      startX: event.clientX,
      startY: event.clientY,
      originX: currentOffset.x,
      originY: currentOffset.y,
      minDx,
      maxDx: Math.max(minDx, maxDx),
      minDy,
      maxDy: Math.max(minDy, maxDy),
      moved: false,
    }
    setDraggingNodeId(nodeId)
    setSelectedHeroNodeId(nodeId)
  }

  const replayHeroSketch = () => {
    setNodeOffsets({})
    setHeroLayoutVersion((prev) => prev + 1)
    setHeroStageStep(prefersReducedMotion ? 6 : 1)
    setHeroReplayKey((prev) => prev + 1)
  }

  const navigateWithTransition = useCallback((path: string) => {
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
  }, [navigate, prefersReducedMotion])

  const scrollToSection = (selector: string) => {
    const target = pageRef.current?.querySelector<HTMLElement>(selector)
    if (target && typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth', block: 'start' })
    }
  }

  const scrollToTop = () => {
    if (pageRef.current && typeof pageRef.current.scrollTo === 'function') {
      pageRef.current.scrollTo({ top: 0, behavior: prefersReducedMotion ? 'auto' : 'smooth' })
    }
    navigate('/')
  }

  return (
    <main
      className="obsidian-page"
      ref={pageRef}
      data-transitioning={transitionTarget ? 'true' : undefined}
    >
      <header className="obsidian-nav" ref={navRef}>
        <button className="obsidian-wordmark" type="button" onClick={scrollToTop}>
          <span className="obsidian-wordmark-badge" aria-hidden="true" />
          <span>WHITEBOARD</span>
        </button>

        <nav aria-label="Primary">
          <button
            type="button"
            className={`obsidian-nav-dropdown-trigger${menuOpen ? ' is-open' : ''}`}
            aria-expanded={menuOpen}
            aria-controls="obsidian-explore-menu"
            onClick={() => setMenuOpen((open) => !open)}
          >
            Explore <ChevronDown size={13} className="obsidian-nav-chevron" aria-hidden="true" />
          </button>
          <button type="button" onClick={() => { setMenuOpen(false); scrollToSection('#story') }}>How it works</button>
          <button type="button" onClick={() => { setMenuOpen(false); navigateWithTransition('/templates') }}>Templates</button>
          <button type="button" onClick={() => { setMenuOpen(false); navigateWithTransition('/dashboard') }}>My boards</button>
        </nav>

        <div className="obsidian-nav-actions">
          <button
            className="obsidian-btn-secondary obsidian-nav-signin"
            type="button"
            onClick={() => navigateWithTransition('/login')}
          >
            Sign in
          </button>
          <button
            className="obsidian-btn-primary"
            style={{ height: '36px', padding: '0 14px' }}
            type="button"
            onClick={() => navigateWithTransition('/dashboard')}
          >
            Start creating <ArrowUpRight size={14} />
          </button>
        </div>

        <AnimatePresence>
          {menuOpen && (
            <motion.div
              id="obsidian-explore-menu"
              className="obsidian-dropdown-panel"
              initial={prefersReducedMotion ? false : { opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0, y: -8 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.22, ease: EDITORIAL_EASE }}
            >
              <div className="obsidian-dropdown-grid">
                <div className="obsidian-dropdown-col">
                  <span className="obsidian-dropdown-label">Guide</span>
                  <button type="button" onClick={() => { setMenuOpen(false); scrollToSection('#story') }}>
                    <strong>How it works</strong>
                    <span>See a board evolve in five steps</span>
                  </button>
                  <button type="button" onClick={() => { setMenuOpen(false); scrollToSection('#example') }}>
                    <strong>Live example</strong>
                    <span>Explore connected topics</span>
                  </button>
                  <button type="button" onClick={() => { setMenuOpen(false); scrollToSection('#features') }}>
                    <strong>What you can do</strong>
                    <span>Try shapes, notes, and groups</span>
                  </button>
                </div>
                <div className="obsidian-dropdown-col">
                  <span className="obsidian-dropdown-label">Workspace</span>
                  <button type="button" onClick={() => { setMenuOpen(false); navigateWithTransition('/dashboard') }}>
                    <strong>My boards</strong>
                    <span>Open or manage your saved canvases</span>
                  </button>
                  <button type="button" onClick={() => { setMenuOpen(false); navigateWithTransition('/templates') }}>
                    <strong>Templates</strong>
                    <span>Start from a structured layout</span>
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      {/* 1. HERO — MAKE YOUR IDEAS VISIBLE. */}
      <section className="obsidian-hero-shell" id="product" ref={heroRef}>
        <motion.div
          className="obsidian-hero-bg-grid"
          style={{ y: heroGridY }}
          aria-hidden="true"
        />
        <motion.div
          className="obsidian-hero-geo-layer"
          style={{ y: heroGeoY }}
          aria-hidden="true"
        >
          <svg viewBox="0 0 1320 620" fill="none" preserveAspectRatio="xMidYMid slice">
            <line x1="64" y1="54" x2="1256" y2="54" stroke="#292D34" strokeWidth="1" strokeDasharray="4 8" />
            <line x1="590" y1="24" x2="590" y2="596" stroke="#292D34" strokeWidth="1" strokeDasharray="3 9" />
            <rect x="64" y="54" width="22" height="22" stroke="#C5FF70" strokeOpacity="0.45" strokeWidth="1" />
            <path d="M 1244 48 L 1256 48 L 1256 60" stroke="#C5FF70" strokeOpacity="0.55" strokeWidth="1.2" />
            <path d="M 64 566 L 76 566 M 70 560 L 70 572" stroke="#858993" strokeOpacity="0.6" strokeWidth="1.1" />
            <circle cx="590" cy="310" r="142" stroke="#42556E" strokeOpacity="0.34" strokeWidth="1" strokeDasharray="6 6" />
          </svg>
        </motion.div>

        <div className="obsidian-hero-grid">
          <motion.div
            className="obsidian-hero-left"
            style={{ y: heroCopyY }}
            initial={prefersReducedMotion ? false : { opacity: 0, x: -28, y: 8 }}
            animate={{ opacity: 1, x: 0, y: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.54, ease: EDITORIAL_EASE }}
          >
            <h1 className="obsidian-hero-headline">
              <span className="obsidian-line-mask">
                <motion.span
                  className="obsidian-line-inner"
                  initial={prefersReducedMotion ? false : { y: '112%', opacity: 0.25 }}
                  animate={{ y: '0%', opacity: 1 }}
                  transition={{ duration: prefersReducedMotion ? 0 : 0.62, delay: 0.05, ease: EDITORIAL_EASE }}
                >
                  Make Your
                </motion.span>
              </span>{' '}
              <span className="obsidian-line-mask">
                <motion.span
                  className="obsidian-line-inner"
                  initial={prefersReducedMotion ? false : { y: '112%', opacity: 0.25 }}
                  animate={{ y: '0%', opacity: 1 }}
                  transition={{ duration: prefersReducedMotion ? 0 : 0.64, delay: 0.14, ease: EDITORIAL_EASE }}
                >
                  <em>Ideas</em> Visible.
                </motion.span>
              </span>
            </h1>

            <p className="obsidian-hero-subcopy">
              Sketch ideas, create diagrams, connect concepts, and organize information on one clean digital canvas.
            </p>

            <div className="obsidian-hero-actions">
              <button
                className="obsidian-btn-primary"
                type="button"
                onClick={() => navigateWithTransition('/dashboard')}
              >
                Open your canvas <ArrowUpRight size={16} />
              </button>
              <button
                className="obsidian-btn-secondary"
                type="button"
                onClick={() => scrollToSection('#story')}
              >
                See how it works <ArrowDown size={15} />
              </button>
            </div>
          </motion.div>

          <motion.div
            className="obsidian-hero-preview"
            style={{ y: heroPreviewY }}
            initial={prefersReducedMotion ? false : { opacity: 0, x: 36, y: 12 }}
            animate={{ opacity: 1, x: 0, y: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.58, delay: 0.1, ease: EDITORIAL_EASE }}
          >
            <div className="obsidian-board-widget" data-hero-step={heroStageStep}>
              <div className="obsidian-board-bar">
                <div className="obsidian-board-title">
                  <span
                    className="obsidian-board-swatch"
                    style={{ background: '#C5FF70' }}
                    aria-hidden="true"
                  />
                  <span>Interactive Board</span>
                </div>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                  <span className="obsidian-hero-sequence-pills" aria-hidden="true">
                    {[1, 2, 3, 4, 5, 6].map((step) => (
                      <i
                        key={step}
                        className={`obsidian-seq-dot${heroStageStep >= step ? ' is-done' : ''}`}
                      />
                    ))}
                  </span>
                  {hasCustomHeroLayout && (
                    <button
                      className="obsidian-mini-btn"
                      type="button"
                      onClick={() => {
                        setNodeOffsets({})
                        setHeroLayoutVersion((prev) => prev + 1)
                      }}
                    >
                      Reset
                    </button>
                  )}
                  <button
                    className="obsidian-mini-btn"
                    type="button"
                    onClick={replayHeroSketch}
                  >
                    <RotateCcw size={11} />
                    Replay
                  </button>
                </div>
              </div>

              <div className="obsidian-board-stage" ref={heroStageRef}>
                {!prefersReducedMotion && (
                  <motion.div
                    key={`hero-wipe-${heroReplayKey}`}
                    className="obsidian-hero-lime-curtain"
                    initial={{ scaleX: 1 }}
                    animate={{ scaleX: 0 }}
                    transition={{ duration: 0.56, ease: EDITORIAL_EASE }}
                    style={{ transformOrigin: 'right center' }}
                    aria-hidden="true"
                  />
                )}
                <div className={`obsidian-stage-origin${heroStageStep >= 2 ? ' is-faded' : ''}`} aria-hidden="true">
                  Blank Canvas
                </div>

                <DiagramConnectorLayer
                  containerRef={heroStageRef}
                  edges={heroStageStep >= 4 ? HERO_EDGES : []}
                  activeNodeId={hoveredHeroNodeId ? `hero-${hoveredHeroNodeId}` : null}
                  replayKey={heroReplayKey}
                  layoutVersion={heroLayoutVersion}
                  reducedMotion={prefersReducedMotion}
                />

                {HERO_NODES.map((node) => {
                  const isSelected = selectedHeroNodeId === node.id && heroStageStep >= 6
                  const isVisible = heroStageStep >= 2
                  const isSettled = heroStageStep >= 3
                  const labelsHidden = heroStageStep < 5
                  const offset = nodeOffsets[node.id] ?? { x: 0, y: 0 }
                  const isDragging = draggingNodeId === node.id
                  const enterDelay =
                    prefersReducedMotion || heroStageStep >= 6
                      ? undefined
                      : `${(node.enterOrder - 1) * 75}ms`
                  const nodeTransform = !isVisible
                    ? `translate3d(${node.scatterOffset.x}px, ${node.scatterOffset.y}px, 0) scale(0.9)`
                    : !isSettled
                      ? `translate3d(${node.scatterOffset.x}px, ${node.scatterOffset.y}px, 0) rotate(${node.scatterOffset.rotate}deg)`
                      : `translate3d(${offset.x}px, ${offset.y}px, 0)`

                  return (
                    <button
                      key={node.id}
                      type="button"
                      data-node-id={`hero-${node.id}`}
                      aria-pressed={selectedHeroNodeId === node.id}
                      className={`obsidian-hero-node${selectedHeroNodeId === node.id ? ' is-selected' : ''}${
                        node.variant === 'sticky' ? ' is-sticky' : ''
                      }${!isVisible ? ' is-undrawn' : ''}${labelsHidden ? ' is-labels-hidden' : ''}${
                        isDragging ? ' is-dragging' : ''
                      }`}
                      onPointerDown={(event) => startNodeDrag(node.id, event)}
                      onMouseEnter={() => setHoveredHeroNodeId(node.id)}
                      onMouseLeave={() => setHoveredHeroNodeId((curr) => (curr === node.id ? null : curr))}
                      onFocus={() => setHoveredHeroNodeId(node.id)}
                      onBlur={() => setHoveredHeroNodeId((curr) => (curr === node.id ? null : curr))}
                      onClick={() => {
                        if (suppressClickNodeRef.current === node.id) {
                          suppressClickNodeRef.current = null
                          return
                        }
                        setSelectedHeroNodeId(node.id)
                      }}
                      style={{
                        ...node.position,
                        borderColor: isSelected ? '#08090B' : node.accent,
                        borderStyle: node.borderStyle ?? 'solid',
                        transitionDelay: enterDelay,
                        transform: nodeTransform,
                      }}
                    >
                      <span className="obsidian-node-index">{node.index}</span>
                      <strong className="obsidian-node-label">{node.label}</strong>
                      {isSelected && (
                        <div className="obsidian-handles" aria-hidden="true"><i /><i /><i /><i /></div>
                      )}
                    </button>
                  )
                })}

                <span
                  className={`obsidian-hero-annotation${heroStageStep < 5 ? ' is-hidden' : ''}`}
                  style={{
                    position: 'absolute',
                    left: '6%',
                    bottom: '10%',
                    zIndex: 2,
                    color: '#292D34',
                    fontFamily: 'var(--font-mono)',
                    fontSize: '10px',
                    letterSpacing: '0.03em',
                  }}
                >
                  Click, hover, or drag cards to arrange
                </span>
              </div>

              <div className="obsidian-board-foot">
                <span>{hoveredHeroNode ? hoveredHeroNode.detail : activeHeroNode.detail}</span>
                <span>Drag cards to arrange</span>
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* 2. HOW IT WORKS — 5-STAGE SCROLL STORYTELLING. */}
      <section className="obsidian-editorial-wrap" id="story" aria-label="How It Works">
        <ScrollStorySection
          pageRef={pageRef}
          prefersReducedMotion={prefersReducedMotion}
        />

        {/* 3. INTERACTIVE EXAMPLE — HOW DOES THE INTERNET WORK? */}
        <div className="obsidian-demo-split" id="example">
          <motion.div
            className="obsidian-demo-stage-wrap"
            {...getSideEnterProps(prefersReducedMotion, 'left', 0, 44)}
          >
            <div className="obsidian-demo-workbench">
              <div className="obsidian-demo-workbench-head">
                <span>Example Diagram</span>
                <span>Topic: {activeAskPreset.label}</span>
              </div>
              <div className="obsidian-diagram-frame">
                {(() => {
                  const wipe = getLimeWipeProps(prefersReducedMotion, 0.14)
                  return wipe ? (
                    <motion.div className="obsidian-lime-reveal-sweep" aria-hidden="true" {...wipe} />
                  ) : null
                })()}
              <div style={{ display: 'grid', gap: '14px', alignContent: 'stretch' }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    border: '1.5px solid #292D34',
                    borderRadius: '2px',
                    padding: '9px 12px',
                    background: '#FFFFFF',
                    color: '#08090B',
                    fontFamily: 'var(--font-mono)',
                    fontSize: '11px',
                  }}
                >
                  <Terminal size={13} />
                  <strong>{activeAskPreset.prompt}</strong>
                </div>

                <div
                  ref={askStageRef}
                  style={{ position: 'relative', width: '100%', height: '210px' }}
                >
                  <DiagramConnectorLayer
                    containerRef={askStageRef}
                    edges={ASK_EDGES}
                    replayKey={askReplayKey}
                    reducedMotion={prefersReducedMotion}
                  />
                  <div
                    data-node-id="ask-a"
                    className="obsidian-node-box"
                    style={{
                      left: '3%',
                      top: '36%',
                      width: '26%',
                      minHeight: '58px',
                      background: '#FFFFFF',
                    }}
                  >
                    {activeAskPreset.nodes[0]}
                  </div>
                  <div
                    data-node-id="ask-b"
                    className="obsidian-node-box"
                    style={{
                      left: '37%',
                      top: '16%',
                      width: '26%',
                      minHeight: '58px',
                      background: '#121418',
                      color: '#C5FF70',
                      borderColor: '#08090B',
                    }}
                  >
                    {activeAskPreset.nodes[1]}
                  </div>
                  <div
                    data-node-id="ask-c"
                    className="obsidian-node-box"
                    style={{
                      right: '3%',
                      top: '46%',
                      width: '26%',
                      minHeight: '58px',
                      background: '#FFFFFF',
                    }}
                  >
                    {activeAskPreset.nodes[2]}
                  </div>
                </div>
                </div>
              </div>
            </div>
          </motion.div>

          <motion.div
            className="obsidian-demo-narrative"
            {...getSideEnterProps(prefersReducedMotion, 'right', 0.14, 44)}
          >
            <span className="obsidian-tag is-lime">See Ideas Come Together</span>
            <h3>How does the internet work?</h3>
            <p>
              Explore a simple diagram showing how a browser, address lookup, and web server connect.
            </p>
            <div className="obsidian-chip-group" role="group" aria-label="Example topics">
              {ASK_PRESETS.map((preset) => {
                const active = preset.id === askPresetId
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={active}
                    className="obsidian-chip-btn"
                    onClick={() => {
                      setAskPresetId(preset.id)
                      setAskReplayKey((prev) => prev + 1)
                    }}
                    style={{
                      borderColor: active ? '#C5FF70' : '#292D34',
                      background: active ? '#C5FF70' : '#121418',
                      color: active ? '#08090B' : '#A5A7AD',
                      fontWeight: active ? 700 : 500,
                    }}
                  >
                    {preset.label}
                  </button>
                )
              })}
            </div>
          </motion.div>
        </div>

        <StepsShowcaseSection
          prefersReducedMotion={prefersReducedMotion}
          navigateWithTransition={navigateWithTransition}
        />

        <CapabilitiesSection
          pageRef={pageRef}
          prefersReducedMotion={prefersReducedMotion}
        />
      </section>

      {/* 5. FINAL CTA AND FOOTER */}
      <section className="obsidian-final-wrap">
        <motion.div
          className="obsidian-final-card"
          {...viewportRevealProps}
        >
          <div className="obsidian-final-top">
            <span className="obsidian-tag is-lime">Ready to Start?</span>
            <span>WHITEBOARD</span>
          </div>
          <h2>Give your ideas <br />room to <em>grow.</em></h2>
          <p>Open a clean canvas and turn your next thought into something visual.</p>
          <button
            className="obsidian-btn-primary"
            type="button"
            onClick={() => navigateWithTransition('/dashboard')}
          >
            Create your first board <ArrowUpRight size={16} />
          </button>
        </motion.div>
      </section>

      <footer className="obsidian-footer">
        <div className="obsidian-footer-brand">
          <button className="obsidian-wordmark" type="button" onClick={scrollToTop}>
            <span className="obsidian-wordmark-badge" aria-hidden="true" />
            <span>WHITEBOARD</span>
          </button>
          <p>A simple space to think, draw, and connect ideas.</p>
        </div>
        <div>
          <span>Boards</span>
          <button type="button" onClick={() => navigateWithTransition('/dashboard')}>Canvas</button>
          <button type="button" onClick={() => navigateWithTransition('/templates')}>Templates</button>
          <button type="button" onClick={() => navigateWithTransition('/dashboard')}>My boards</button>
        </div>
        <div>
          <span>Info</span>
          <button type="button" onClick={() => setLegalTopic('privacy')}>Privacy</button>
          <button type="button" onClick={() => setLegalTopic('terms')}>Terms</button>
          <a href="mailto:hello@whiteboard.local">Contact</a>
        </div>
      </footer>

      {legalTopic && (
        <div
          className="obsidian-legal-backdrop"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) setLegalTopic(null)
          }}
        >
          <div
            className="obsidian-legal-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="obsidian-legal-title"
          >
            <div className="obsidian-legal-header">
              <span className="obsidian-tag is-lime">{legalTopic === 'privacy' ? 'Privacy' : 'Terms'}</span>
              <button type="button" aria-label="Close legal notice" onClick={() => setLegalTopic(null)}>
                <X size={16} />
              </button>
            </div>
            <h3 id="obsidian-legal-title">
              {legalTopic === 'privacy' ? 'Privacy Policy' : 'Terms of Use'}
            </h3>
            <p>
              {legalTopic === 'privacy'
                ? 'Whiteboard saves your boards, drawings, and templates directly inside your browser so your work stays private on your device unless you export or share it.'
                : 'Whiteboard is a visual workspace for sketching ideas, creating diagrams, and organizing projects. Everything you make remains yours.'}
            </p>
            <button className="obsidian-btn-primary" type="button" onClick={() => setLegalTopic(null)}>
              Done
            </button>
          </div>
        </div>
      )}

      <AnimatePresence>
        {transitionTarget && (
          <motion.div
            className="obsidian-route-wipe"
            role="status"
            aria-live="polite"
            initial={prefersReducedMotion ? false : { y: '100%' }}
            animate={{ y: '0%' }}
            exit={{ y: '100%' }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.2, ease: ARCHITECTURAL_EASE }}
          >
            <div className="obsidian-route-wipe-inner">
              <span className="obsidian-tag is-lime">WHITEBOARD</span>
              <strong>OPENING {ROUTE_LABELS[transitionTarget] ?? 'WORKSPACE'}</strong>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  )
}
