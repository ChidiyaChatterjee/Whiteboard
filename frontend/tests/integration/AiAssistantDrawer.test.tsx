// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AiAssistantDrawer } from '../../src/features/ai-agent/components/AiAssistantDrawer'
import * as aiClient from '../../src/features/ai-agent/services/aiClient'
import type { AIResponsePayload } from '../../src/features/ai-agent/types/aiAgent'
import { useCanvasStore } from '../../src/stores/canvasStore'
import type { CanvasObject } from '../../src/types/canvas'

const mockNavigate = vi.fn()

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  }
})

function makeSampleResponse(label = 'API Gateway'): AIResponsePayload {
  return {
    explanation: `Generated ${label} node and connector.`,
    diagram_kind: 'architecture',
    preview_required: true,
    operations: [
      {
        kind: 'create',
        object_id: 'ai-node-1',
        object_type: 'rectangle',
        properties: {
          x: 120,
          y: 120,
          width: 170,
          height: 80,
          rotation: 0,
          fill: '#EEF3F9',
          stroke: '#526E9B',
          strokeWidth: 2,
          text: label,
        },
      },
      {
        kind: 'create',
        object_id: 'ai-arrow-1',
        object_type: 'arrow',
        properties: {
          x: 290,
          y: 160,
          width: 80,
          height: 0,
          rotation: 0,
          fill: 'transparent',
          stroke: '#222522',
          strokeWidth: 2,
          points: [0, 0, 80, 0],
        },
      },
    ],
  }
}

describe('AiAssistantDrawer', () => {
  beforeEach(() => {
    mockNavigate.mockReset()
    useCanvasStore.getState().reset([])
    vi.restoreAllMocks()
  })

  afterEach(() => {
    cleanup()
  })

  it('previews generated diagrams before committing and applies/undoes cleanly on approval', async () => {
    const requestSpy = vi
      .spyOn(aiClient, 'requestAiDiagram')
      .mockResolvedValueOnce(makeSampleResponse('Client'))
      .mockResolvedValueOnce(makeSampleResponse('Worker'))

    render(
      <MemoryRouter>
        <AiAssistantDrawer scope={{ mode: 'account', userId: 'user-1' }} />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Open AI diagram assistant' }))
    expect(screen.getByRole('complementary', { name: 'AI diagram assistant' })).toBeTruthy()

    const textarea = screen.getByLabelText('AI drawing instruction') as HTMLTextAreaElement
    fireEvent.change(textarea, { target: { value: 'Draw a system node' } })
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }))

    await waitFor(() => {
      expect(screen.getByRole('region', { name: 'Diagram preview approval' })).toBeTruthy()
    })
    expect(requestSpy).toHaveBeenCalledTimes(1)
    // Canvas MUST remain untouched until explicit user approval
    expect(useCanvasStore.getState().objects).toHaveLength(0)

    // Reject leaves canvas empty
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }))
    expect(screen.queryByRole('region', { name: 'Diagram preview approval' })).toBeNull()
    expect(useCanvasStore.getState().objects).toHaveLength(0)

    // Regenerate re-requests last prompt
    fireEvent.click(screen.getByRole('button', { name: 'Regenerate' }))
    await waitFor(() => {
      expect(screen.getByRole('region', { name: 'Diagram preview approval' })).toBeTruthy()
    })
    expect(requestSpy).toHaveBeenCalledTimes(2)
    expect(useCanvasStore.getState().objects).toHaveLength(0)

    // Approve & Apply commits atomically and supports one-step Undo
    fireEvent.click(screen.getByRole('button', { name: 'Approve & Apply' }))
    expect(useCanvasStore.getState().objects).toHaveLength(2)
    expect(useCanvasStore.getState().objects[0].text).toBe('Worker')
    expect(useCanvasStore.getState().history).toHaveLength(1)

    act(() => {
      useCanvasStore.getState().undo()
    })
    expect(useCanvasStore.getState().objects).toHaveLength(0)
  })

  it('supports cancelling in-flight generation and handles UNAUTHORIZED errors safely', async () => {
    vi.spyOn(aiClient, 'requestAiDiagram').mockImplementation(
      ({ signal }) =>
        new Promise((_, reject) => {
          signal?.addEventListener('abort', () => {
            reject(new aiClient.AiClientError('Generation cancelled.', 0, 'CANCELLED'))
          })
        }),
    )

    render(
      <MemoryRouter>
        <Routes>
          <Route
            path="*"
            element={<AiAssistantDrawer scope={{ mode: 'guest' }} />}
          />
        </Routes>
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Open AI diagram assistant' }))
    fireEvent.change(screen.getByLabelText('AI drawing instruction'), {
      target: { value: 'Draw wireframe' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }))

    const cancelBtn = await screen.findByRole('button', { name: 'Cancel' })
    fireEvent.click(cancelBtn)

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toBe('Generation cancelled.')
    })
    expect(useCanvasStore.getState().objects).toHaveLength(0)

    // Now simulate 401 UNAUTHORIZED
    vi.spyOn(aiClient, 'requestAiDiagram').mockRejectedValue(
      new aiClient.AiClientError('Sign in to use AI features.', 401, 'UNAUTHORIZED'),
    )
    fireEvent.change(screen.getByLabelText('AI drawing instruction'), {
      target: { value: 'Retry prompt' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }))

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Sign in to use AI features.')
    })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(mockNavigate).toHaveBeenCalledWith('/login')
  })

  it('prevents guest approvals that would exceed the 50-element guest board cap', async () => {
    const fortyNine: CanvasObject[] = Array.from({ length: 49 }, (_, idx) => ({
      id: `g-${idx}`,
      type: 'rectangle',
      x: idx * 10,
      y: 20,
      width: 60,
      height: 40,
      rotation: 0,
      fill: '#FAF9F5',
      stroke: '#222522',
      strokeWidth: 2,
    }))
    useCanvasStore.getState().reset(fortyNine)

    const limitCallback = vi.fn()
    vi.spyOn(aiClient, 'requestAiDiagram').mockResolvedValue(makeSampleResponse('Overflow'))

    render(
      <MemoryRouter>
        <AiAssistantDrawer scope={{ mode: 'guest' }} onGuestLimitExceeded={limitCallback} />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Open AI diagram assistant' }))
    fireEvent.change(screen.getByLabelText('AI drawing instruction'), {
      target: { value: 'Add 2 elements' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Approve & Apply' })).toBeTruthy()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Approve & Apply' }))
    expect(limitCallback).toHaveBeenCalledTimes(1)
    expect(useCanvasStore.getState().objects).toHaveLength(49)
    expect(screen.getByRole('alert').textContent).toContain('50-element guest board limit')
  })

  it('tracks generated diagram element IDs per AI turn so users can select and group a specific generated diagram', async () => {
    const manualBox: CanvasObject = {
      id: 'manual-existing',
      type: 'rectangle',
      x: 10,
      y: 10,
      width: 60,
      height: 40,
      rotation: 0,
      fill: '#fff',
      stroke: '#000',
      strokeWidth: 2,
      text: 'Manual',
    }
    useCanvasStore.getState().reset([manualBox])

    vi.spyOn(aiClient, 'requestAiDiagram').mockResolvedValueOnce(makeSampleResponse('AuthFlow'))

    render(
      <MemoryRouter>
        <AiAssistantDrawer scope={{ mode: 'account', userId: 'user-1' }} />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Open AI diagram assistant' }))
    const drawer = screen.getByRole('complementary', { name: 'AI diagram assistant' })
    expect(drawer.className).toContain('ai-drawer')

    fireEvent.change(screen.getByLabelText('AI drawing instruction'), {
      target: { value: 'Create auth flowchart' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Approve & Apply' })).toBeTruthy()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Approve & Apply' }))

    const objectsAfterApply = useCanvasStore.getState().objects
    expect(objectsAfterApply).toHaveLength(3)
    const generatedIds = objectsAfterApply
      .filter((object) => object.id !== 'manual-existing')
      .map((object) => object.id)

    expect(useCanvasStore.getState().selectedIds).toEqual(generatedIds)
    expect(useCanvasStore.getState().activeTool).toBe('select')

    // Deselect everything and verify "Select diagram (2)" re-selects ONLY the AI-generated elements
    act(() => {
      useCanvasStore.getState().clearSelection()
    })
    expect(useCanvasStore.getState().selectedIds).toEqual([])

    fireEvent.click(screen.getByRole('button', { name: 'Select diagram (2)' }))
    expect(useCanvasStore.getState().selectedIds).toEqual(generatedIds)
    expect(useCanvasStore.getState().selectedIds).not.toContain('manual-existing')

    // Group and ungroup the selected AI diagram directly from the drawer controls
    fireEvent.click(screen.getByRole('button', { name: 'Group selected' }))
    const groupedObjects = useCanvasStore.getState().objects
    const groupId = groupedObjects.find((object) => object.id === generatedIds[0])?.groupId
    expect(groupId).toBeTruthy()
    expect(groupedObjects.find((object) => object.id === generatedIds[1])?.groupId).toBe(groupId)
    expect(groupedObjects.find((object) => object.id === 'manual-existing')?.groupId).toBeUndefined()

    fireEvent.click(screen.getByRole('button', { name: 'Ungroup' }))
    expect(useCanvasStore.getState().objects.every((object) => object.groupId === undefined)).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Close AI diagram assistant' }))
    expect(screen.queryByRole('complementary', { name: 'AI diagram assistant' })).toBeNull()
  })

  it('previews colorful styled sticky notes with matching SVG attributes before applying cleanly', async () => {
    const stickyResponse: AIResponsePayload = {
      explanation: 'Created a blue action-item sticky note.',
      diagram_kind: 'sticky_board',
      preview_required: true,
      operations: [
        {
          kind: 'create',
          object_id: 'retro-sticky-1',
          object_type: 'sticky',
          properties: {
            x: 100,
            y: 120,
            width: 210,
            height: 128,
            rotation: 0,
            fill: '#D8E8FA',
            stroke: '#D8E8FA',
            strokeWidth: 2,
            text: 'Action Item\nShip sticky notes',
            groupId: 'retro-col-1',
            textColor: '#102A43',
            fontSize: 18,
            textAlign: 'center',
            fontWeight: 'bold',
            fontStyle: 'normal',
          },
        },
      ],
    }

    vi.spyOn(aiClient, 'requestAiDiagram').mockResolvedValueOnce(stickyResponse)

    const { container } = render(
      <MemoryRouter>
        <AiAssistantDrawer scope={{ mode: 'account', userId: 'user-1' }} />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Open AI diagram assistant' }))
    fireEvent.click(screen.getByRole('button', { name: 'Retro board' }))
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }))

    await waitFor(() => {
      expect(screen.getByRole('region', { name: 'Diagram preview approval' })).toBeTruthy()
    })

    const previewRect = container.querySelector('.ai-preview-stage svg rect')
    const previewText = container.querySelector('.ai-preview-stage svg text')
    expect(previewRect?.getAttribute('fill')).toBe('#D8E8FA')
    expect(previewText?.getAttribute('fill')).toBe('#102A43')
    expect(previewText?.getAttribute('font-weight')).toBe('bold')
    expect(useCanvasStore.getState().objects).toHaveLength(0)

    fireEvent.click(screen.getByRole('button', { name: 'Approve & Apply' }))
    expect(useCanvasStore.getState().objects).toHaveLength(1)
    expect(useCanvasStore.getState().objects[0]).toMatchObject({
      type: 'sticky',
      fill: '#D8E8FA',
      groupId: 'retro-col-1',
      textColor: '#102A43',
      fontSize: 18,
      textAlign: 'center',
      fontWeight: 'bold',
    })
  })
})
