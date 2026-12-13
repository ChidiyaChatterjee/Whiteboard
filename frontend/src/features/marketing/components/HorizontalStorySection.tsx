import { useRef, useState } from 'react'
import { motion, useScroll, useTransform } from 'motion/react'
import { ArrowUpRight } from 'lucide-react'

interface HorizontalStorySectionProps {
  scrollContainerRef: React.RefObject<HTMLElement | null>
  prefersReducedMotion: boolean
  onStartCreating: () => void
}

interface StoryStep {
  id: 'ask' | 'draw' | 'edit'
  index: string
  tab: string
  title: string
  description: string
}

const STORY_STEPS: readonly StoryStep[] = [
  {
    id: 'ask',
    index: 'STEP 01 / ASK',
    tab: '01 Ask',
    title: 'Start with a question.',
    description:
      'Turn a plain-language prompt into a structured visual model instead of staring at an empty sheet.',
  },
  {
    id: 'draw',
    index: 'STEP 02 / DRAW & CONNECT',
    tab: '02 Draw & Connect',
    title: 'Draw & connect ideas.',
    description:
      'Sketch freehand notes, place architectural shapes, and wire directional arrows cleanly from edge to edge.',
  },
  {
    id: 'edit',
    index: 'STEP 03 / EDIT & EXPLAIN',
    tab: '03 Edit & Explain',
    title: 'Edit & explain every step.',
    description:
      'Refine styles directly on the canvas, inspect properties, and walk through complex systems step by step.',
  },
]

export function HorizontalStorySection({
  scrollContainerRef,
  prefersReducedMotion,
  onStartCreating,
}: HorizontalStorySectionProps) {
  const storyRef = useRef<HTMLElement>(null)
  const trackViewportRef = useRef<HTMLDivElement>(null)
  const [activeChapter, setActiveChapter] = useState(0)

  const { scrollYProgress } = useScroll({
    target: storyRef,
    container: scrollContainerRef,
    offset: ['start start', 'end end'],
  })

  const trackX = useTransform(
    scrollYProgress,
    [0, 1],
    prefersReducedMotion ? ['0%', '0%'] : ['0%', '-62%'],
  )

  const jumpToChapter = (index: number) => {
    setActiveChapter(index)
    const section = storyRef.current
    const container = scrollContainerRef.current
    if (!section || !container) return

    // On narrow screens or reduced motion, scroll the horizontal viewport directly.
    if (prefersReducedMotion || window.innerWidth <= 900) {
      const card = trackViewportRef.current?.querySelectorAll<HTMLElement>('.atelier-story-card')[index]
      if (card && typeof card.scrollIntoView === 'function') {
        card.scrollIntoView({ behavior: 'smooth', inline: 'start', block: 'nearest' })
      }
      return
    }

    const sectionTop = section.offsetTop
    const scrollableDistance = Math.max(0, section.offsetHeight - window.innerHeight)
    const targetScroll = sectionTop + (scrollableDistance * index) / (STORY_STEPS.length - 1)
    if (typeof container.scrollTo === 'function') {
      container.scrollTo({ top: targetScroll, behavior: 'smooth' })
    }
  }

  return (
    <section
      className={`atelier-story${prefersReducedMotion ? ' is-reduced-motion' : ''}`}
      id="story"
      ref={storyRef}
      aria-label="Core workflow storytelling"
    >
      <div className="atelier-story-sticky">
        <div className="atelier-story-header">
          <div className="atelier-story-heading">
            <span className="atelier-index">WORKFLOW / 01 — 03</span>
            <h2>From question to clarity.</h2>
          </div>
          <div className="atelier-story-tabs" role="tablist" aria-label="Workflow chapters">
            {STORY_STEPS.map((step, index) => (
              <button
                key={step.id}
                type="button"
                role="tab"
                aria-selected={activeChapter === index}
                className={activeChapter === index ? 'is-active' : undefined}
                onClick={() => jumpToChapter(index)}
              >
                {step.tab}
              </button>
            ))}
          </div>
          <motion.div
            className="atelier-story-rail"
            style={{ scaleX: prefersReducedMotion ? 1 : scrollYProgress }}
            aria-hidden="true"
          />
        </div>

        <div className="atelier-story-viewport" ref={trackViewportRef}>
          <motion.div
            className="atelier-story-track"
            style={prefersReducedMotion ? undefined : { x: trackX }}
          >
            {STORY_STEPS.map((step, index) => (
              <article
                key={step.id}
                className="atelier-story-card"
                onMouseEnter={() => setActiveChapter(index)}
              >
                <div className="atelier-story-copy">
                  <span className="atelier-index">{step.index}</span>
                  <h3>{step.title}</h3>
                  <p>{step.description}</p>
                  {step.id === 'edit' && (
                    <button
                      className="atelier-story-cta"
                      type="button"
                      onClick={onStartCreating}
                    >
                      Try in workspace <ArrowUpRight size={14} />
                    </button>
                  )}
                </div>

                <div className="story-panel-frame" aria-hidden="true">
                  {step.id === 'ask' && (
                    <div className="story-scene story-scene-ask">
                      <div className="story-mini-prompt">
                        <span>PROMPT</span>
                        <strong>&gt; How do webhooks work?</strong>
                      </div>
                      <svg className="story-scene-svg" viewBox="0 0 360 140">
                        <defs>
                          <marker id="story-arrow-ask" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                            <path d="M 1 1.5 L 8.5 5 L 1 8.5" fill="none" stroke="#222522" strokeWidth="1.8" strokeLinecap="round" />
                          </marker>
                        </defs>
                        <line x1="106" y1="74" x2="140" y2="74" stroke="#222522" strokeWidth="1.6" markerEnd="url(#story-arrow-ask)" />
                        <line x1="226" y1="74" x2="258" y2="74" stroke="#222522" strokeWidth="1.6" markerEnd="url(#story-arrow-ask)" />
                        <rect x="20" y="48" width="86" height="52" rx="4" fill="#FFFFFF" stroke="#222522" strokeWidth="1.5" />
                        <rect x="142" y="48" width="84" height="52" rx="4" fill="#FAF9F5" stroke="#D85B45" strokeWidth="1.5" />
                        <rect x="260" y="48" width="82" height="52" rx="4" fill="#FFFFFF" stroke="#526B91" strokeWidth="1.5" />
                        <text x="63" y="78" textAnchor="middle" fontFamily="IBM Plex Mono, monospace" fontSize="9" fill="#20211F">EVENT</text>
                        <text x="184" y="78" textAnchor="middle" fontFamily="IBM Plex Mono, monospace" fontSize="9" fill="#20211F">POST /HOOK</text>
                        <text x="301" y="78" textAnchor="middle" fontFamily="IBM Plex Mono, monospace" fontSize="9" fill="#20211F">WORKER</text>
                      </svg>
                    </div>
                  )}

                  {step.id === 'draw' && (
                    <div className="story-scene story-scene-draw">
                      <svg className="story-scene-svg" viewBox="0 0 360 180">
                        <defs>
                          <marker id="story-arrow-draw" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                            <path d="M 1 1.5 L 8.5 5 L 1 8.5" fill="none" stroke="#222522" strokeWidth="1.8" strokeLinecap="round" />
                          </marker>
                        </defs>
                        <path d="M 52 46 C 122 18, 224 38, 294 28" fill="none" stroke="#D85B45" strokeWidth="2" strokeLinecap="round" />
                        <line x1="106" y1="112" x2="140" y2="96" stroke="#222522" strokeWidth="1.6" markerEnd="url(#story-arrow-draw)" />
                        <line x1="224" y1="96" x2="258" y2="112" stroke="#222522" strokeWidth="1.6" markerEnd="url(#story-arrow-draw)" />
                        <rect x="22" y="92" width="84" height="50" rx="4" fill="#FFFFFF" stroke="#222522" strokeWidth="1.5" />
                        <rect x="142" y="64" width="82" height="50" rx="4" fill="#FFFFFF" stroke="#526B91" strokeWidth="1.5" />
                        <rect x="260" y="92" width="82" height="50" rx="4" fill="#FAF9F5" stroke="#222522" strokeWidth="1.5" />
                        <text x="64" y="121" textAnchor="middle" fontFamily="IBM Plex Mono, monospace" fontSize="9" fill="#20211F">IDEA</text>
                        <text x="183" y="93" textAnchor="middle" fontFamily="IBM Plex Mono, monospace" fontSize="9" fill="#20211F">DRAFT</text>
                        <text x="301" y="121" textAnchor="middle" fontFamily="IBM Plex Mono, monospace" fontSize="9" fill="#20211F">SYSTEM</text>
                      </svg>
                    </div>
                  )}

                  {step.id === 'edit' && (
                    <div className="story-scene story-scene-edit">
                      <div className="story-edit-box">
                        <span>SELECTED</span>
                        <strong>Token Gate</strong>
                        <i /><i /><i /><i />
                      </div>
                      <div className="story-edit-meta">
                        <div><small>STROKE</small><span className="story-swatch-coral" /></div>
                        <div><small>TRACE</small><strong>3 / 3 READY</strong></div>
                      </div>
                    </div>
                  )}
                </div>
              </article>
            ))}
          </motion.div>
        </div>
      </div>
    </section>
  )
}
