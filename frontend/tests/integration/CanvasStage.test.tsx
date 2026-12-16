// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CanvasStage } from '../../src/features/canvas/components/CanvasStage'
import { useCanvasStore } from '../../src/stores/canvasStore'
import { useSettingsStore } from '../../src/stores/settingsStore'
import type { CanvasObject } from '../../src/types/canvas'

const originalCaptureDescriptor = Object.getOwnPropertyDescriptor(
  HTMLCanvasElement.prototype,
  'setPointerCapture',
)

const stroke: CanvasObject = {
  id: 'stroke',
  type: 'freehand',
  x: 0,
  y: 0,
  width: 100,
  height: 0,
  rotation: 0,
  fill: 'transparent',
  stroke: '#20211F',
  strokeWidth: 2,
  points: [0, 0, 0.2, 100, 0, 0.8],
  pointsFormat: 'xy-pressure-v1',
}

describe('CanvasStage interactions', () => {
  beforeEach(() => {
    window.localStorage.clear()
    useSettingsStore.getState().hydrateSettings()
    useCanvasStore.getState().reset([stroke])
    useCanvasStore.getState().setActiveTool('eraser')
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    Object.defineProperty(HTMLCanvasElement.prototype, 'setPointerCapture', {
      configurable: true,
      value: vi.fn(),
    })
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      disconnect() {}
    })
  })

  afterEach(() => {
    cleanup()
    window.localStorage.clear()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    if (originalCaptureDescriptor) {
      Object.defineProperty(HTMLCanvasElement.prototype, 'setPointerCapture', originalCaptureDescriptor)
    } else {
      delete (HTMLCanvasElement.prototype as Partial<HTMLCanvasElement>).setPointerCapture
    }
  })

  it('updates the zoom state for toolbar requests and respects zoom limits', () => {
    useCanvasStore.getState().reset([])
    render(<CanvasStage />)

    window.dispatchEvent(new CustomEvent('whiteboard:zoom-by', { detail: { delta: 0.1 } }))
    expect(useCanvasStore.getState().zoom).toBeCloseTo(1.1)

    window.dispatchEvent(new CustomEvent('whiteboard:zoom-by', { detail: { delta: 50 } }))
    expect(useCanvasStore.getState().zoom).toBe(3)

    window.dispatchEvent(new CustomEvent('whiteboard:zoom-by', { detail: { delta: -50 } }))
    expect(useCanvasStore.getState().zoom).toBe(0.2)
  })

  it('splits the stroke and records the complete gesture as one undoable change', () => {
    const { container } = render(<CanvasStage />)
    const canvas = container.querySelector('canvas')
    if (!canvas) throw new Error('CanvasStage did not render its canvas.')

    fireEvent.pointerDown(canvas, { pointerId: 1, clientX: 50, clientY: -20, buttons: 1 })
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 50, clientY: 20, buttons: 1 })
    fireEvent.pointerUp(canvas, { pointerId: 1, clientX: 50, clientY: 20 })

    const fragments = useCanvasStore.getState().objects
    expect(fragments).toHaveLength(2)
    expect(fragments[0].points?.[fragments[0].points!.length - 3]).toBeCloseTo(40)
    expect(fragments[1].points?.[0]).toBeCloseTo(60)

    useCanvasStore.getState().undo()
    expect(useCanvasStore.getState().objects).toEqual([stroke])
    useCanvasStore.getState().redo()
    expect(useCanvasStore.getState().objects).toEqual(fragments)
  })

  it('selects and moves a freehand path with an undoable transaction', () => {
    useCanvasStore.getState().setActiveTool('select')
    const { container } = render(<CanvasStage />)
    const canvas = container.querySelector('canvas')
    if (!canvas) throw new Error('CanvasStage did not render its canvas.')

    fireEvent.pointerDown(canvas, { pointerId: 2, clientX: 50, clientY: 0, buttons: 1 })
    fireEvent.pointerMove(canvas, { pointerId: 2, clientX: 70, clientY: 20, buttons: 1 })
    fireEvent.pointerUp(canvas, { pointerId: 2, clientX: 70, clientY: 20 })

    expect(useCanvasStore.getState().objects[0].x).toBe(20)
    expect(useCanvasStore.getState().objects[0].y).toBe(20)
    useCanvasStore.getState().undo()
    expect(useCanvasStore.getState().objects).toEqual([stroke])
  })

  it('creates a pressure-aware freehand object from a pencil gesture', () => {
    useCanvasStore.getState().reset([])
    useCanvasStore.getState().setActiveTool('pencil')
    const { container } = render(<CanvasStage />)
    const canvas = container.querySelector('canvas')
    if (!canvas) throw new Error('CanvasStage did not render its canvas.')

    fireEvent.pointerDown(canvas, { pointerId: 3, clientX: 10, clientY: 15, buttons: 1 })
    fireEvent.pointerMove(canvas, { pointerId: 3, clientX: 40, clientY: 25, buttons: 1 })
    fireEvent.pointerUp(canvas, { pointerId: 3, clientX: 40, clientY: 25 })

    const [created] = useCanvasStore.getState().objects
    expect(created.type).toBe('freehand')
    expect(created.pointsFormat).toBe('xy-pressure-v1')
    expect(created.points).toHaveLength(6)
    expect(created.points?.[0]).toBe(10)
    expect(created.points?.[3]).toBe(40)
  })

  it('resizes a selected shape and stores the original geometry for undo', () => {
    const rectangle: CanvasObject = {
      id: 'rectangle',
      type: 'rectangle',
      x: 10,
      y: 20,
      width: 100,
      height: 50,
      rotation: 0,
      fill: '#fff',
      stroke: '#000',
      strokeWidth: 1,
    }
    useCanvasStore.getState().reset([rectangle])
    useCanvasStore.getState().setSelectedIds(['rectangle'])
    useCanvasStore.getState().setActiveTool('select')
    const { container } = render(<CanvasStage />)
    const canvas = container.querySelector('canvas')
    if (!canvas) throw new Error('CanvasStage did not render its canvas.')

    fireEvent.pointerDown(canvas, { pointerId: 4, clientX: 110, clientY: 70, buttons: 1 })
    fireEvent.pointerMove(canvas, { pointerId: 4, clientX: 130, clientY: 90, buttons: 1 })
    fireEvent.pointerUp(canvas, { pointerId: 4, clientX: 130, clientY: 90 })

    expect(useCanvasStore.getState().objects[0].width).toBe(120)
    expect(useCanvasStore.getState().objects[0].height).toBe(70)
    useCanvasStore.getState().undo()
    expect(useCanvasStore.getState().objects).toEqual([rectangle])
  })

  it('lassos objects whose centers are enclosed by the selection path', () => {
    const inside: CanvasObject = {
      id: 'inside',
      type: 'rectangle',
      x: 20,
      y: 20,
      width: 20,
      height: 20,
      rotation: 0,
      fill: '#fff',
      stroke: '#000',
      strokeWidth: 1,
    }
    const outside = { ...inside, id: 'outside', x: 100, y: 100 }
    useCanvasStore.getState().reset([inside, outside])
    useCanvasStore.getState().setActiveTool('lasso')
    const { container } = render(<CanvasStage />)
    const canvas = container.querySelector('canvas')
    if (!canvas) throw new Error('CanvasStage did not render its canvas.')

    fireEvent.pointerDown(canvas, { pointerId: 5, clientX: 0, clientY: 0, buttons: 1 })
    fireEvent.pointerMove(canvas, { pointerId: 5, clientX: 80, clientY: 0, buttons: 1 })
    fireEvent.pointerMove(canvas, { pointerId: 5, clientX: 80, clientY: 80, buttons: 1 })
    fireEvent.pointerMove(canvas, { pointerId: 5, clientX: 0, clientY: 80, buttons: 1 })
    fireEvent.pointerUp(canvas, { pointerId: 5, clientX: 0, clientY: 80 })

    expect(useCanvasStore.getState().selectedIds).toEqual(['inside'])
  })

  it('keeps laser pointer gestures transient instead of adding board objects', () => {
    useCanvasStore.getState().reset([])
    useCanvasStore.getState().setActiveTool('laser')
    const { container } = render(<CanvasStage />)
    const canvas = container.querySelector('canvas')
    if (!canvas) throw new Error('CanvasStage did not render its canvas.')

    fireEvent.pointerDown(canvas, { pointerId: 6, clientX: 10, clientY: 10, buttons: 1 })
    fireEvent.pointerMove(canvas, { pointerId: 6, clientX: 40, clientY: 30, buttons: 1 })
    fireEvent.pointerUp(canvas, { pointerId: 6, clientX: 40, clientY: 30 })

    expect(useCanvasStore.getState().objects).toEqual([])
  })

  it('creates sticky notes with an inline editor instead of a browser prompt', () => {
    useCanvasStore.getState().reset([])
    useCanvasStore.getState().setActiveTool('sticky')
    const prompt = vi.spyOn(window, 'prompt')
    const { container, getByRole } = render(<CanvasStage />)
    const canvas = container.querySelector('canvas')
    if (!canvas) throw new Error('CanvasStage did not render its canvas.')

    fireEvent.click(canvas, { clientX: 120, clientY: 160 })
    const editor = getByRole('textbox', { name: 'Sticky note text' })
    expect(document.activeElement).toBe(editor)
    const globalKeydown = vi.fn()
    window.addEventListener('keydown', globalKeydown)
    fireEvent.keyDown(editor, { key: 'Backspace' })
    window.removeEventListener('keydown', globalKeydown)
    expect(globalKeydown).not.toHaveBeenCalled()
    fireEvent.change(editor, { target: { value: 'Plan the next release' } })
    fireEvent.keyDown(editor, { key: 'Enter' })

    expect(prompt).not.toHaveBeenCalled()
    expect(useCanvasStore.getState().objects).toMatchObject([
      { type: 'sticky', x: 120, y: 160, text: 'Plan the next release' },
    ])
    expect(useCanvasStore.getState().activeTool).toBe('select')
  })

  it('opens an empty, focused text editor ready for typing on canvas click', () => {
    useCanvasStore.getState().reset([])
    useCanvasStore.getState().setActiveTool('text')
    const { container, getByRole } = render(<CanvasStage />)
    const canvas = container.querySelector('canvas')
    if (!canvas) throw new Error('CanvasStage did not render its canvas.')

    fireEvent.pointerDown(canvas, { pointerId: 9, clientX: 120, clientY: 160, buttons: 1 })
    expect(container.querySelector('.canvas-text-editor')).toBeNull()
    fireEvent.pointerUp(canvas, { pointerId: 9, clientX: 120, clientY: 160 })
    fireEvent.click(canvas, { clientX: 120, clientY: 160 })

    const editor = getByRole('textbox', { name: 'Canvas text' }) as HTMLTextAreaElement
    expect(document.activeElement).toBe(editor)
    expect(editor.value).toBe('')
    expect(editor.placeholder).toBe('Type something')
    expect(editor.selectionStart).toBe(0)
    expect(editor.selectionEnd).toBe(0)

    fireEvent.change(editor, { target: { value: 'A clear plan' } })
    fireEvent.keyDown(editor, { key: 'Enter' })
    expect(useCanvasStore.getState().objects).toMatchObject([{ type: 'text', text: 'A clear plan' }])
  })

  it('cancels inline sticky-note editing with Escape', () => {
    useCanvasStore.getState().reset([])
    useCanvasStore.getState().setActiveTool('sticky')
    const { container, getByRole } = render(<CanvasStage />)
    const canvas = container.querySelector('canvas')
    if (!canvas) throw new Error('CanvasStage did not render its canvas.')

    fireEvent.click(canvas, { clientX: 120, clientY: 160 })
    fireEvent.change(getByRole('textbox', { name: 'Sticky note text' }), { target: { value: 'Discard' } })
    fireEvent.keyDown(getByRole('textbox', { name: 'Sticky note text' }), { key: 'Escape' })

    expect(useCanvasStore.getState().objects).toEqual([])
  })

  it('edits an existing sticky note on double-click without triggering canvas delete shortcuts', () => {
    const existing: CanvasObject = {
      id: 'existing-note',
      type: 'sticky',
      x: 100,
      y: 120,
      width: 180,
      height: 140,
      rotation: 0,
      fill: '#E9C86A',
      stroke: '#E9C86A',
      strokeWidth: 1,
      text: 'Old note',
    }
    useCanvasStore.getState().reset([existing])
    const { container, getByRole } = render(<CanvasStage />)
    const canvas = container.querySelector('canvas')
    if (!canvas) throw new Error('CanvasStage did not render its canvas.')

    fireEvent.doubleClick(canvas, { clientX: 120, clientY: 140 })
    const editor = getByRole('textbox', { name: 'Sticky note text' })
    expect((editor as HTMLTextAreaElement).value).toBe('Old note')
    fireEvent.change(editor, { target: { value: 'Updated note' } })
    fireEvent.keyDown(editor, { key: 'Enter' })

    expect(useCanvasStore.getState().objects).toMatchObject([
      { id: 'existing-note', type: 'sticky', text: 'Updated note' },
    ])
  })

  it('toggles canvas grid visibility class when canvasGrid setting changes', () => {
    const { container } = render(<CanvasStage />)
    const stage = container.querySelector('.canvas-stage')
    expect(stage?.classList.contains('is-grid-hidden')).toBe(false)

    act(() => {
      useSettingsStore.getState().setCanvasGrid(false)
    })
    expect(stage?.classList.contains('is-grid-hidden')).toBe(true)

    act(() => {
      useSettingsStore.getState().setCanvasGrid(true)
    })
    expect(stage?.classList.contains('is-grid-hidden')).toBe(false)
  })

  it('edits Process, Decision, and Start / end shape labels on double-click and preserves labels when moved', () => {
    const processShape: CanvasObject = {
      id: 'proc-1',
      type: 'rectangle',
      x: 100,
      y: 100,
      width: 180,
      height: 72,
      rotation: 0,
      fill: '#FAF9F5',
      stroke: '#20211F',
      strokeWidth: 2,
      text: 'Process',
    }
    const decisionShape: CanvasObject = {
      id: 'dec-1',
      type: 'diamond',
      x: 340,
      y: 100,
      width: 160,
      height: 100,
      rotation: 0,
      fill: '#FAF9F5',
      stroke: '#20211F',
      strokeWidth: 2,
      text: 'Decision',
    }
    const terminatorShape: CanvasObject = {
      id: 'term-1',
      type: 'ellipse',
      x: 560,
      y: 100,
      width: 160,
      height: 72,
      rotation: 0,
      fill: '#FAF9F5',
      stroke: '#20211F',
      strokeWidth: 2,
      text: 'Start / end',
    }

    useCanvasStore.getState().reset([processShape, decisionShape, terminatorShape])
    useCanvasStore.getState().setActiveTool('select')

    const { container, getByRole } = render(<CanvasStage />)
    const canvas = container.querySelector('canvas')
    if (!canvas) throw new Error('CanvasStage did not render its canvas.')

    // Double-click Process shape and commit with Enter
    fireEvent.doubleClick(canvas, { clientX: 160, clientY: 136 })
    const processEditor = getByRole('textbox', { name: 'Shape text' }) as HTMLTextAreaElement
    expect(processEditor.value).toBe('Process')
    fireEvent.change(processEditor, { target: { value: 'Validate Input' } })
    fireEvent.keyDown(processEditor, { key: 'Enter' })

    // Double-click Decision shape and cancel with Escape
    fireEvent.doubleClick(canvas, { clientX: 420, clientY: 150 })
    const decisionEditor = getByRole('textbox', { name: 'Shape text' }) as HTMLTextAreaElement
    expect(decisionEditor.value).toBe('Decision')
    fireEvent.change(decisionEditor, { target: { value: 'Aborted change' } })
    fireEvent.keyDown(decisionEditor, { key: 'Escape' })

    // Double-click Start / end shape and commit with blur
    fireEvent.doubleClick(canvas, { clientX: 640, clientY: 136 })
    const termEditor = getByRole('textbox', { name: 'Shape text' }) as HTMLTextAreaElement
    expect(termEditor.value).toBe('Start / end')
    fireEvent.change(termEditor, { target: { value: 'Launch' } })
    fireEvent.blur(termEditor)

    expect(useCanvasStore.getState().objects).toMatchObject([
      { id: 'proc-1', text: 'Validate Input' },
      { id: 'dec-1', text: 'Decision' },
      { id: 'term-1', text: 'Launch' },
    ])

    // Drag the renamed Process shape and verify updated label moves with the shape
    fireEvent.pointerDown(canvas, { pointerId: 12, clientX: 160, clientY: 136, buttons: 1 })
    fireEvent.pointerMove(canvas, { pointerId: 12, clientX: 210, clientY: 176, buttons: 1 })
    fireEvent.pointerUp(canvas, { pointerId: 12, clientX: 210, clientY: 176 })

    expect(useCanvasStore.getState().objects).toMatchObject([
      { id: 'proc-1', x: 150, y: 140, text: 'Validate Input' },
      { id: 'dec-1', text: 'Decision' },
      { id: 'term-1', text: 'Launch' },
    ])
  })

  it('opens inline shape text editor on Enter when selected and suppresses static canvas label while editing', () => {
    const fillText = vi.fn()
    const mockContext = {
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      rect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      scale: vi.fn(),
      rotate: vi.fn(),
      beginPath: vi.fn(),
      arc: vi.fn(),
      ellipse: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      clip: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      setLineDash: vi.fn(),
      drawImage: vi.fn(),
      fillText,
    } as unknown as CanvasRenderingContext2D
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockContext)

    const rafCallbacks: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafCallbacks.push(cb)
      return rafCallbacks.length
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())

    const shape: CanvasObject = {
      id: 'proc-enter',
      type: 'rectangle',
      x: 120,
      y: 120,
      width: 180,
      height: 72,
      rotation: 0,
      fill: '#FAF9F5',
      stroke: '#20211F',
      strokeWidth: 2,
      text: 'Process',
    }
    useCanvasStore.getState().reset([shape])
    useCanvasStore.getState().setActiveTool('select')
    useCanvasStore.getState().setSelectedIds(['proc-enter'])

    const { getByRole } = render(<CanvasStage />)
    rafCallbacks.shift()?.(0)
    expect(fillText).toHaveBeenCalledWith('Process', expect.any(Number), expect.any(Number))
    fillText.mockClear()

    fireEvent.keyDown(window, { key: 'Enter' })
    const editor = getByRole('textbox', { name: 'Shape text' }) as HTMLTextAreaElement
    expect(document.activeElement).toBe(editor)
    expect(editor.value).toBe('Process')

    // Redraw while editor is active: static label must be suppressed
    rafCallbacks.shift()?.(16)
    expect(fillText).not.toHaveBeenCalled()

    // Shift+Enter inserts newline without committing prematurely, Enter commits
    fireEvent.change(editor, { target: { value: 'Step 1\nStep 2' } })
    fireEvent.keyDown(editor, { key: 'Enter', shiftKey: true })
    expect(useCanvasStore.getState().objects[0]?.text).toBe('Process')

    fireEvent.keyDown(editor, { key: 'Enter' })
    expect(useCanvasStore.getState().objects[0]?.text).toBe('Step 1\nStep 2')
  })

  it('wraps long unbroken strings of h and j inside a Process box, clips to inner bounds, and supports select/edit/delete', () => {
    const fillText = vi.fn()
    const clip = vi.fn()
    const rect = vi.fn()
    const mockContext = {
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      rect,
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      scale: vi.fn(),
      rotate: vi.fn(),
      beginPath: vi.fn(),
      arc: vi.fn(),
      ellipse: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      clip,
      fill: vi.fn(),
      stroke: vi.fn(),
      setLineDash: vi.fn(),
      drawImage: vi.fn(),
      measureText: (value: string) => ({ width: value.length * 8 }),
      fillText,
    } as unknown as CanvasRenderingContext2D
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockContext)

    const rafCallbacks: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafCallbacks.push(cb)
      return rafCallbacks.length
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())

    const longUnbrokenText = `${'h'.repeat(120)}${'j'.repeat(120)}`
    const processShape: CanvasObject = {
      id: 'proc-long',
      type: 'rectangle',
      x: 100,
      y: 120,
      width: 180,
      height: 72,
      rotation: 0,
      fill: '#FAF9F5',
      stroke: '#20211F',
      strokeWidth: 2,
      text: 'Process',
    }
    useCanvasStore.getState().reset([processShape])
    useCanvasStore.getState().setActiveTool('select')

    const { container, getByRole } = render(<CanvasStage />)
    const canvas = container.querySelector('canvas')
    if (!canvas) throw new Error('CanvasStage did not render its canvas.')

    // Select and edit the Process box with a very long unbroken h/j string
    fireEvent.pointerDown(canvas, { pointerId: 20, clientX: 140, clientY: 150, buttons: 1 })
    fireEvent.pointerUp(canvas, { pointerId: 20, clientX: 140, clientY: 150 })
    expect(useCanvasStore.getState().selectedIds).toEqual(['proc-long'])

    fireEvent.doubleClick(canvas, { clientX: 140, clientY: 150 })
    const editor = getByRole('textbox', { name: 'Shape text' }) as HTMLTextAreaElement
    fireEvent.change(editor, { target: { value: longUnbrokenText } })
    fireEvent.keyDown(editor, { key: 'Enter' })

    expect(useCanvasStore.getState().objects[0]?.text).toBe(longUnbrokenText)

    fillText.mockClear()
    clip.mockClear()
    rect.mockClear()
    rafCallbacks.at(-1)?.(16)

    // Expect wrapped lines within 180 - 2 * (180 * 0.12) = 136.8px -> max 17 chars at 8px/char => 15 lines
    expect(fillText.mock.calls.length).toBeGreaterThan(10)
    for (const [renderedLine] of fillText.mock.calls) {
      expect(typeof renderedLine).toBe('string')
      expect((renderedLine as string).length * 8).toBeLessThanOrEqual(180 - 180 * 0.24)
    }

    // Verify inner-bounds clip rect was applied before drawing wrapped lines
    expect(clip).toHaveBeenCalledTimes(1)
    const paddingX = 180 * 0.12
    const paddingY = 8
    expect(rect).toHaveBeenCalledWith(
      paddingX,
      paddingY,
      180 - paddingX * 2,
      72 - paddingY * 2,
    )

    // Verify the shape can still be selected, edited again, and deleted normally
    fireEvent.doubleClick(canvas, { clientX: 140, clientY: 150 })
    const reopened = getByRole('textbox', { name: 'Shape text' }) as HTMLTextAreaElement
    expect(reopened.value).toBe(longUnbrokenText)
    fireEvent.change(reopened, { target: { value: 'Cleaned up' } })
    fireEvent.keyDown(reopened, { key: 'Enter' })
    expect(useCanvasStore.getState().objects[0]?.text).toBe('Cleaned up')

    useCanvasStore.getState().commitObjects([])
    expect(useCanvasStore.getState().objects).toEqual([])
  })

  it('marquee-selects multiple shapes and connectors, moves them via group bounding interior, and supports atomic undo/redo', () => {
    const boxA: CanvasObject = {
      id: 'box-a',
      type: 'rectangle',
      x: 40,
      y: 40,
      width: 80,
      height: 50,
      rotation: 0,
      fill: '#fff',
      stroke: '#000',
      strokeWidth: 2,
    }
    const connector: CanvasObject = {
      id: 'conn-ab',
      type: 'arrow',
      x: 120,
      y: 65,
      width: 100,
      height: 0,
      rotation: 0,
      fill: 'transparent',
      stroke: '#000',
      strokeWidth: 2,
      points: [0, 0, 100, 0],
      sourceId: 'box-a',
      targetId: 'box-b',
    }
    const boxB: CanvasObject = {
      id: 'box-b',
      type: 'rectangle',
      x: 220,
      y: 40,
      width: 80,
      height: 50,
      rotation: 0,
      fill: '#fff',
      stroke: '#000',
      strokeWidth: 2,
    }
    const lockedInside: CanvasObject = {
      id: 'locked-box',
      type: 'rectangle',
      x: 140,
      y: 120,
      width: 60,
      height: 40,
      rotation: 0,
      fill: '#fff',
      stroke: '#000',
      strokeWidth: 2,
      locked: true,
    }
    const outside: CanvasObject = {
      id: 'outside-box',
      type: 'rectangle',
      x: 500,
      y: 500,
      width: 80,
      height: 50,
      rotation: 0,
      fill: '#fff',
      stroke: '#000',
      strokeWidth: 2,
    }

    useCanvasStore.getState().reset([boxA, connector, boxB, lockedInside, outside])
    useCanvasStore.getState().setActiveTool('select')

    const { container } = render(<CanvasStage />)
    const canvas = container.querySelector('canvas')
    if (!canvas) throw new Error('CanvasStage did not render its canvas.')

    // Marquee drag over boxA, connector, boxB, lockedInside — excluding outside
    fireEvent.pointerDown(canvas, { pointerId: 30, clientX: 20, clientY: 20, buttons: 1 })
    fireEvent.pointerMove(canvas, { pointerId: 30, clientX: 320, clientY: 180, buttons: 1 })
    fireEvent.pointerUp(canvas, { pointerId: 30, clientX: 320, clientY: 180 })

    expect(useCanvasStore.getState().selectedIds).toEqual(['box-a', 'conn-ab', 'box-b'])

    // Drag from empty interior inside group bounding box (x=170, y=130 doesn't hit connector or shapes)
    fireEvent.pointerDown(canvas, { pointerId: 31, clientX: 170, clientY: 75, buttons: 1 })
    fireEvent.pointerMove(canvas, { pointerId: 31, clientX: 220, clientY: 115, buttons: 1 })
    fireEvent.pointerUp(canvas, { pointerId: 31, clientX: 220, clientY: 115 })

    const moved = useCanvasStore.getState().objects
    expect(moved.find((o) => o.id === 'box-a')).toMatchObject({ x: 90, y: 80 })
    expect(moved.find((o) => o.id === 'conn-ab')).toMatchObject({ x: 170, y: 105, points: [0, 0, 100, 0] })
    expect(moved.find((o) => o.id === 'box-b')).toMatchObject({ x: 270, y: 80 })
    // Locked and unselected items stay put
    expect(moved.find((o) => o.id === 'locked-box')).toMatchObject({ x: 140, y: 120 })
    expect(moved.find((o) => o.id === 'outside-box')).toMatchObject({ x: 500, y: 500 })

    // Undo restores all moved diagram items in one step
    useCanvasStore.getState().undo()
    expect(useCanvasStore.getState().objects.find((o) => o.id === 'box-a')).toMatchObject({ x: 40, y: 40 })
    expect(useCanvasStore.getState().objects.find((o) => o.id === 'conn-ab')).toMatchObject({ x: 120, y: 65 })
    expect(useCanvasStore.getState().objects.find((o) => o.id === 'box-b')).toMatchObject({ x: 220, y: 40 })

    useCanvasStore.getState().redo()
    expect(useCanvasStore.getState().objects.find((o) => o.id === 'box-a')).toMatchObject({ x: 90, y: 80 })

    // Click outside to deselect
    fireEvent.pointerDown(canvas, { pointerId: 32, clientX: 10, clientY: 10, buttons: 1 })
    fireEvent.pointerUp(canvas, { pointerId: 32, clientX: 10, clientY: 10 })
    expect(useCanvasStore.getState().selectedIds).toEqual([])
  })

  it('supports Shift-click multi-selection, Ctrl+G grouping, and Ctrl+Shift+G ungrouping', () => {
    const first: CanvasObject = {
      id: 'first',
      type: 'rectangle',
      x: 20,
      y: 20,
      width: 60,
      height: 40,
      rotation: 0,
      fill: '#fff',
      stroke: '#000',
      strokeWidth: 2,
    }
    const second: CanvasObject = {
      id: 'second',
      type: 'rectangle',
      x: 120,
      y: 20,
      width: 60,
      height: 40,
      rotation: 0,
      fill: '#fff',
      stroke: '#000',
      strokeWidth: 2,
    }
    useCanvasStore.getState().reset([first, second])
    useCanvasStore.getState().setActiveTool('select')

    const { container } = render(<CanvasStage />)
    const canvas = container.querySelector('canvas')
    if (!canvas) throw new Error('CanvasStage did not render its canvas.')

    // Click first, then Shift+click second
    fireEvent.pointerDown(canvas, { pointerId: 40, clientX: 40, clientY: 40, buttons: 1 })
    fireEvent.pointerUp(canvas, { pointerId: 40, clientX: 40, clientY: 40 })
    fireEvent.pointerDown(canvas, { pointerId: 41, clientX: 140, clientY: 40, buttons: 1, shiftKey: true })
    fireEvent.pointerUp(canvas, { pointerId: 41, clientX: 140, clientY: 40, shiftKey: true })
    expect(useCanvasStore.getState().selectedIds).toEqual(['first', 'second'])

    // Group with Ctrl+G
    fireEvent.keyDown(window, { key: 'g', ctrlKey: true })
    expect(useCanvasStore.getState().objects[0].groupId).toBeTruthy()
    expect(useCanvasStore.getState().objects[1].groupId).toBe(useCanvasStore.getState().objects[0].groupId)

    // Clear selection, click first -> whole group becomes selected and moves together
    act(() => {
      useCanvasStore.getState().clearSelection()
    })
    fireEvent.pointerDown(canvas, { pointerId: 42, clientX: 40, clientY: 40, buttons: 1 })
    fireEvent.pointerMove(canvas, { pointerId: 42, clientX: 60, clientY: 50, buttons: 1 })
    fireEvent.pointerUp(canvas, { pointerId: 42, clientX: 60, clientY: 50 })

    expect(useCanvasStore.getState().selectedIds).toEqual(['first', 'second'])
    expect(useCanvasStore.getState().objects[0]).toMatchObject({ x: 40, y: 30 })
    expect(useCanvasStore.getState().objects[1]).toMatchObject({ x: 140, y: 30 })

    // Ungroup with Ctrl+Shift+G -> clicking first selects only first
    fireEvent.keyDown(window, { key: 'G', ctrlKey: true, shiftKey: true })
    act(() => {
      useCanvasStore.getState().clearSelection()
    })
    fireEvent.pointerDown(canvas, { pointerId: 43, clientX: 50, clientY: 40, buttons: 1 })
    fireEvent.pointerUp(canvas, { pointerId: 43, clientX: 50, clientY: 40 })
    expect(useCanvasStore.getState().selectedIds).toEqual(['first'])
  })

  it('preserves default sticky rendering and renders custom sticky colors and typography across moves', () => {
    const fillRect = vi.fn()
    const fillText = vi.fn()
    const fontsObserved: string[] = []
    const fillStylesObserved: string[] = []

    let currentFont = ''
    let currentFill = ''
    const mockContext: Record<string, unknown> = {
      save: vi.fn(),
      restore: vi.fn(),
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      fillRect: (...args: unknown[]) => {
        fillStylesObserved.push(currentFill)
        fillRect(...args)
      },
      strokeRect: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      translate: vi.fn(),
      scale: vi.fn(),
      rotate: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      setLineDash: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      ellipse: vi.fn(),
      measureText: (val: string) => ({ width: val.length * 7 }),
      fillText: (...args: unknown[]) => {
        fontsObserved.push(currentFont)
        fillStylesObserved.push(currentFill)
        fillText(...args)
      },
      lineWidth: 1,
      lineCap: 'round',
      lineJoin: 'round',
      globalAlpha: 1,
      strokeStyle: '',
      textAlign: 'left',
      textBaseline: 'top',
    }
    Object.defineProperty(mockContext, 'font', {
      get: () => currentFont,
      set: (value: string) => {
        currentFont = value
      },
    })
    Object.defineProperty(mockContext, 'fillStyle', {
      get: () => currentFill,
      set: (value: string) => {
        currentFill = value
      },
    })

    const rafCallbacks: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafCallbacks.push(cb)
      return rafCallbacks.length
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      mockContext as unknown as CanvasRenderingContext2D,
    )

    const legacyNote: CanvasObject = {
      id: 'legacy-sticky',
      type: 'sticky',
      x: 40,
      y: 40,
      width: 180,
      height: 140,
      rotation: 0,
      fill: '#E9C86A',
      stroke: '#E9C86A',
      strokeWidth: 2,
      text: 'Legacy note',
    }
    const customNote: CanvasObject = {
      id: 'styled-sticky',
      type: 'sticky',
      x: 260,
      y: 40,
      width: 210,
      height: 140,
      rotation: 0,
      fill: '#D8E8FA',
      stroke: '#D8E8FA',
      strokeWidth: 2,
      text: 'Custom note',
      textColor: '#102A43',
      fontSize: 20,
      textAlign: 'center',
      fontWeight: 'bold',
      fontStyle: 'italic',
    }

    useCanvasStore.getState().reset([legacyNote, customNote])
    useCanvasStore.getState().setActiveTool('select')

    const { container } = render(<CanvasStage />)
    const canvas = container.querySelector('canvas')
    if (!canvas) throw new Error('CanvasStage did not render its canvas.')

    rafCallbacks.at(-1)?.(16)

    expect(fontsObserved).toContain('16px Caveat')
    expect(fontsObserved).toContain('italic bold 20px Caveat')
    expect(fillStylesObserved).toContain('#E9C86A')
    expect(fillStylesObserved).toContain('#20211F')
    expect(fillStylesObserved).toContain('#D8E8FA')
    expect(fillStylesObserved).toContain('#102A43')

    // Drag custom sticky note and confirm all styling props remain intact
    fireEvent.pointerDown(canvas, { pointerId: 50, clientX: 300, clientY: 90, buttons: 1 })
    fireEvent.pointerMove(canvas, { pointerId: 50, clientX: 340, clientY: 120, buttons: 1 })
    fireEvent.pointerUp(canvas, { pointerId: 50, clientX: 340, clientY: 120 })

    const moved = useCanvasStore.getState().objects.find((item) => item.id === 'styled-sticky')
    expect(moved).toMatchObject({
      x: 300,
      y: 70,
      fill: '#D8E8FA',
      textColor: '#102A43',
      fontSize: 20,
      textAlign: 'center',
      fontWeight: 'bold',
      fontStyle: 'italic',
    })
  })
})
