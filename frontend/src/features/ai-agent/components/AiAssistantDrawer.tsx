import { useNavigate } from 'react-router-dom'
import { Check, RefreshCw, Send, Sparkles, X } from 'lucide-react'
import { useCanvasStore } from '../../../stores/canvasStore'
import type { WorkspaceScope } from '../../../services/authService'
import { useAiAgent } from '../hooks/useAiAgent'
import { AiPreviewCanvas } from '../preview/AiPreviewCanvas'
import type { AIMode, DiagramTypeHint } from '../types/aiAgent'

interface AiAssistantDrawerProps {
  scope: WorkspaceScope
  onGuestLimitExceeded?: () => void
}

const PROMPT_SUGGESTIONS: { label: string; prompt: string; hint: DiagramTypeHint; mode: AIMode }[] = [
  {
    label: 'Auth flowchart',
    prompt: 'Create a user authentication flowchart with login, email verification check, and dashboard.',
    hint: 'flowchart',
    mode: 'generate',
  },
  {
    label: 'Launch mind map',
    prompt: 'Build a product launch mind map covering docs, marketing, QA, and rollout.',
    hint: 'mindmap',
    mode: 'generate',
  },
  {
    label: 'API architecture',
    prompt: 'Draw a web app architecture with client, API gateway, worker, and PostgreSQL database.',
    hint: 'architecture',
    mode: 'generate',
  },
  {
    label: 'SaaS wireframe',
    prompt: 'Create a simple SaaS landing page wireframe with navigation bar, hero CTA, and 3 feature cards.',
    hint: 'wireframe',
    mode: 'generate',
  },
  {
    label: 'Retro board',
    prompt: 'Create a retrospective board with What Went Well, What Could Improve, and Action Items columns of colored sticky notes.',
    hint: 'sticky_board',
    mode: 'generate',
  },
]

const DIAGRAM_HINTS: { id: DiagramTypeHint; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'flowchart', label: 'Flowchart' },
  { id: 'mindmap', label: 'Mind map' },
  { id: 'architecture', label: 'Architecture' },
  { id: 'wireframe', label: 'Wireframe' },
  { id: 'sticky_board', label: 'Sticky board' },
]

type AiAgentController = ReturnType<typeof useAiAgent>

function AiAssistantOpenPanel({
  agent,
  onClose,
}: {
  agent: AiAgentController
  onClose: () => void
}) {
  const navigate = useNavigate()
  const objects = useCanvasStore((state) => state.objects)
  const selectedIds = useCanvasStore((state) => state.selectedIds)
  const groupSelected = useCanvasStore((state) => state.groupSelected)
  const ungroupSelected = useCanvasStore((state) => state.ungroupSelected)
  const selectedCount = selectedIds.length
  const unlockedSelected = objects.filter((object) => !object.locked && selectedIds.includes(object.id))
  const canGroupSelection = unlockedSelected.length >= 2
  const hasGroupedSelection = unlockedSelected.some((object) => Boolean(object.groupId))

  const {
    mode,
    setMode,
    diagramType,
    setDiagramType,
    prompt,
    setPrompt,
    messages,
    isGenerating,
    error,
    pendingPreview,
    canRegenerate,
    submitPrompt,
    cancel,
    regenerate,
    approvePreview,
    rejectPreview,
    selectGeneratedDiagram,
  } = agent

  return (
        <aside className="ai-drawer" aria-label="AI diagram assistant">
          <header className="ai-drawer-head">
            <div className="ai-drawer-title">
              <Sparkles size={14} />
              <span>AI DIAGRAM AGENT</span>
              {selectedCount > 0 && (
                <span className="ai-selection-tag">{selectedCount} selected</span>
              )}
            </div>
            <button
              type="button"
              className="ai-drawer-close"
              aria-label="Close AI diagram assistant"
              onClick={onClose}
            >
              <X size={15} />
            </button>
          </header>

          <div className="ai-drawer-controls">
            <div className="ai-mode-tabs" role="tablist" aria-label="AI mode">
              {(['generate', 'modify', 'explain'] as AIMode[]).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={mode === tab}
                  className={mode === tab ? 'is-active' : ''}
                  onClick={() => setMode(tab)}
                >
                  {tab}
                </button>
              ))}
            </div>

            {mode === 'generate' && (
              <div className="ai-hint-row" aria-label="Diagram type">
                {DIAGRAM_HINTS.map((hint) => (
                  <button
                    key={hint.id}
                    type="button"
                    className={diagramType === hint.id ? 'is-active' : ''}
                    onClick={() => setDiagramType(hint.id)}
                  >
                    {hint.label}
                  </button>
                ))}
              </div>
            )}

            {(canGroupSelection || hasGroupedSelection) && (
              <div className="ai-selection-actions" aria-label="Selection group controls">
                {canGroupSelection && (
                  <button type="button" onClick={groupSelected}>
                    Group selected
                  </button>
                )}
                {hasGroupedSelection && (
                  <button type="button" onClick={ungroupSelected}>
                    Ungroup
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="ai-drawer-body">
            {messages.length === 0 && !pendingPreview && (
              <div className="ai-suggestions">
                <p>Describe a diagram, wireframe, mind map, or layout update. Changes preview before touching your canvas.</p>
                <div className="ai-suggestion-chips">
                  {PROMPT_SUGGESTIONS.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      disabled={isGenerating}
                      onClick={() => {
                        setMode(item.mode)
                        setDiagramType(item.hint)
                        setPrompt(item.prompt)
                      }}
                    >
                      {item.label}
                    </button>
                  ))}
                  {selectedCount >= 2 && (
                    <button
                      type="button"
                      disabled={isGenerating}
                      onClick={() => {
                        setMode('modify')
                        setPrompt('Arrange the selected elements cleanly into a balanced row.')
                      }}
                    >
                      Arrange selected
                    </button>
                  )}
                </div>
              </div>
            )}

            {messages.length > 0 && (
              <div className="ai-history" aria-label="Conversation history">
                {messages.map((turn) => {
                  const createdSet = turn.createdIds?.length ? new Set(turn.createdIds) : null
                  const liveCreatedCount = createdSet
                    ? objects.filter((object) => !object.locked && createdSet.has(object.id)).length
                    : 0

                  return (
                    <div key={turn.id} className={`ai-turn is-${turn.role}`}>
                      <span className="ai-turn-role">
                        {turn.role === 'user' ? 'YOU' : `GEMINI · ${turn.diagramKind?.toUpperCase() ?? 'PLAN'}`}
                      </span>
                      <p>{turn.text}</p>
                      {turn.summary && (
                        <div className="ai-turn-meta">
                          <span>{turn.summary}</span>
                          <div className="ai-turn-meta-actions">
                            {turn.status === 'applied' && liveCreatedCount > 0 && turn.createdIds && (
                              <button
                                type="button"
                                className="ai-turn-action-btn"
                                onClick={() => selectGeneratedDiagram(turn.createdIds!)}
                              >
                                Select diagram ({liveCreatedCount})
                              </button>
                            )}
                            {turn.status === 'applied' && <span className="is-applied">Applied</span>}
                            {turn.status === 'rejected' && <span className="is-rejected">Discarded</span>}
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}

            {isGenerating && (
              <div className="ai-loading-box" role="status" aria-live="polite">
                <span>Generating structured diagram plan…</span>
                <button type="button" className="ai-cancel-btn" onClick={cancel}>
                  Cancel
                </button>
              </div>
            )}

            {error && (
              <div className="ai-error-box" role="alert">
                <p>{error.message}</p>
                {error.code === 'UNAUTHORIZED' && (
                  <div className="ai-error-actions">
                    <button type="button" onClick={() => navigate('/login')}>
                      Sign in
                    </button>
                    <button type="button" onClick={() => navigate('/signup')}>
                      Create account
                    </button>
                  </div>
                )}
              </div>
            )}

            {pendingPreview && (
              <section className="ai-preview-card" aria-label="Diagram preview approval">
                <div className="ai-preview-head">
                  <strong>Preview Ready</strong>
                  <span>
                    +{pendingPreview.staged.createdIds.length} · ~{pendingPreview.staged.updatedIds.length} · -{pendingPreview.staged.deletedIds.length}
                  </span>
                </div>

                <AiPreviewCanvas
                  objects={pendingPreview.staged.nextObjects}
                  highlightedIds={[
                    ...pendingPreview.staged.createdIds,
                    ...pendingPreview.staged.updatedIds,
                  ]}
                />

                <div className="ai-preview-actions">
                  <button
                    type="button"
                    className="command-primary"
                    onClick={approvePreview}
                  >
                    <Check size={14} />
                    <span>Approve &amp; Apply</span>
                  </button>
                  <button type="button" className="ai-secondary-btn" onClick={rejectPreview}>
                    Reject
                  </button>
                  {canRegenerate && (
                    <button
                      type="button"
                      className="ai-secondary-btn"
                      onClick={() => {
                        void regenerate()
                      }}
                    >
                      <RefreshCw size={13} />
                      <span>Regenerate</span>
                    </button>
                  )}
                </div>
              </section>
            )}
          </div>

          <form
            className="ai-prompt-form"
            onSubmit={(event) => {
              event.preventDefault()
              void submitPrompt()
            }}
          >
            <textarea
              rows={2}
              value={prompt}
              disabled={isGenerating}
              placeholder={
                mode === 'explain'
                  ? 'Ask about the elements on this board…'
                  : mode === 'modify'
                    ? 'Edit notes, change colors/typography, sort, align, or arrange…'
                    : 'Describe a flowchart, sticky board, mind map, architecture, or wireframe…'
              }
              aria-label="AI drawing instruction"
              onChange={(event) => setPrompt(event.target.value)}
              onKeyDown={(event) => {
                if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
                  event.preventDefault()
                  void submitPrompt()
                }
              }}
            />
            <div className="ai-prompt-footer">
              {canRegenerate && !pendingPreview && (
                <button
                  type="button"
                  className="ai-secondary-btn"
                  disabled={isGenerating}
                  onClick={() => {
                    void regenerate()
                  }}
                >
                  <RefreshCw size={13} />
                  <span>Regenerate</span>
                </button>
              )}
              <button
                type="submit"
                className="command-primary ai-send-btn"
                disabled={isGenerating || !prompt.trim()}
              >
                <Send size={13} />
                <span>{isGenerating ? 'Generating…' : 'Generate'}</span>
              </button>
            </div>
          </form>
        </aside>
  )
}

export function AiAssistantDrawer({ scope, onGuestLimitExceeded }: AiAssistantDrawerProps) {
  const agent = useAiAgent({ scope, onGuestLimitExceeded })

  return agent.isOpen ? (
    <AiAssistantOpenPanel agent={agent} onClose={() => agent.setIsOpen(false)} />
  ) : (
    <button
      type="button"
      className="ai-launcher-btn"
      onClick={() => agent.setIsOpen(true)}
      aria-label="Open AI diagram assistant"
    >
      <Sparkles size={15} />
      <span>AI Diagram</span>
    </button>
  )
}
