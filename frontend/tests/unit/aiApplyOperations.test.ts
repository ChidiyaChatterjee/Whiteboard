import { describe, expect, it } from 'vitest'
import { stageAiOperations } from '../../src/features/ai-agent/generation/applyOperations'
import { aiResponseSchema } from '../../src/features/ai-agent/schemas/aiResponseSchema'
import type { CanvasObject } from '../../src/types/canvas'

function makeBox(id: string, x: number, y: number, locked = false): CanvasObject {
  return {
    id,
    type: 'rectangle',
    x,
    y,
    width: 140,
    height: 70,
    rotation: 0,
    fill: '#FAF9F5',
    stroke: '#222522',
    strokeWidth: 2,
    text: id,
    locked,
  }
}

describe('aiResponseSchema & stageAiOperations', () => {
  it('validates structured AI payloads and rejects unsafe or malformed operations', () => {
    const valid = aiResponseSchema.safeParse({
      explanation: 'Created a 2-step flow.',
      diagram_kind: 'flowchart',
      preview_required: true,
      operations: [
        {
          kind: 'create',
          object_id: 'step-1',
          object_type: 'rectangle',
          properties: { x: 100, y: 120, width: 160, height: 80, text: 'Start' },
        },
        {
          kind: 'create',
          object_id: 'edge-1',
          object_type: 'arrow',
          properties: { x: 260, y: 160, width: 80, height: 0, points: [0, 0, 80, 0] },
        },
      ],
    })
    expect(valid.success).toBe(true)

    // preview_required must be true
    expect(
      aiResponseSchema.safeParse({
        explanation: 'Bypass',
        diagram_kind: 'custom',
        preview_required: false,
        operations: [],
      }).success,
    ).toBe(false)

    // Unsupported object_type ('image') rejected
    expect(
      aiResponseSchema.safeParse({
        explanation: 'Bad image',
        diagram_kind: 'custom',
        preview_required: true,
        operations: [
          {
            kind: 'create',
            object_id: 'img-1',
            object_type: 'image',
            properties: { x: 0, y: 0, width: 100, height: 100 },
          },
        ],
      }).success,
    ).toBe(false)

    // Script markup rejected
    expect(
      aiResponseSchema.safeParse({
        explanation: 'XSS',
        diagram_kind: 'custom',
        preview_required: true,
        operations: [
          {
            kind: 'create',
            object_id: 'txt-1',
            object_type: 'text',
            properties: { x: 0, y: 0, width: 120, height: 30, text: '<script>alert(1)</script>' },
          },
        ],
      }).success,
    ).toBe(false)
  })

  it('stages create/update/layout/delete cleanly without mutating original objects or locked items', () => {
    const existing = [
      makeBox('box-1', 50, 50, false),
      makeBox('locked-1', 260, 50, true),
      makeBox('temp-1', 500, 50, false),
    ]

    const staged = stageAiOperations(existing, [
      {
        kind: 'create',
        object_id: 'box-1', // collides with existing ID -> generates unique fallback ID
        object_type: 'diamond',
        properties: {
          x: 120,
          y: 220,
          width: 170,
          height: 100,
          rotation: 0,
          fill: '#EEF3F9',
          stroke: '#526E9B',
          strokeWidth: 2,
          text: 'Decision',
        },
      },
      {
        kind: 'update',
        object_id: 'box-1',
        properties: { text: 'Updated Step' },
      },
      {
        kind: 'update',
        object_id: 'locked-1',
        properties: { text: 'Should be skipped' },
      },
      {
        kind: 'layout',
        properties: {
          arrangement: 'row',
          object_ids: ['box-1', 'locked-1'],
          positions: {
            'box-1': { x: 90, y: 90 },
            'locked-1': { x: 0, y: 0 },
          },
        },
      },
      {
        kind: 'delete',
        object_id: 'temp-1',
      },
      {
        kind: 'delete',
        object_id: 'locked-1',
      },
    ])

    // Original array untouched
    expect(existing).toHaveLength(3)
    expect(existing[0].text).toBe('box-1')

    expect(staged.createdIds).toHaveLength(1)
    expect(staged.createdIds[0]).not.toBe('box-1')
    expect(staged.updatedIds).toEqual(['box-1'])
    expect(staged.deletedIds).toEqual(['temp-1'])
    expect(staged.skippedCount).toBe(3)

    const updatedBox = staged.nextObjects.find((item) => item.id === 'box-1')
    expect(updatedBox?.text).toBe('Updated Step')
    expect(updatedBox?.x).toBe(90)

    const lockedBox = staged.nextObjects.find((item) => item.id === 'locked-1')
    expect(lockedBox?.text).toBe('locked-1')
    expect(lockedBox?.x).toBe(260)
  })

  it('validates and stages sticky note creation, styling updates, alignment, and ungrouping', () => {
    const parsed = aiResponseSchema.safeParse({
      explanation: 'Created and styled retrospective sticky notes.',
      diagram_kind: 'sticky_board',
      preview_required: true,
      operations: [
        {
          kind: 'create',
          object_id: 'note-new',
          object_type: 'sticky',
          properties: {
            x: 80,
            y: 120,
            width: 210,
            height: 128,
            fill: '#D9F2B4',
            stroke: '#D9F2B4',
            text: 'Launch Checklist\nDocs + QA ready',
            groupId: 'retro-team',
            textColor: '#1F3A1A',
            fontSize: 18,
            textAlign: 'center',
            fontWeight: 'bold',
            fontStyle: 'italic',
          },
        },
        {
          kind: 'update',
          object_id: 'existing-note',
          properties: {
            fill: '#F7D6E0',
            text: 'Updated Sticky',
            textColor: '#4A1D2C',
            fontSize: 22,
            groupId: null,
          },
        },
      ],
    })
    expect(parsed.success).toBe(true)
    if (!parsed.success) return

    const existing: CanvasObject[] = [
      {
        id: 'existing-note',
        type: 'sticky',
        x: 340,
        y: 120,
        width: 180,
        height: 140,
        rotation: 0,
        fill: '#E9C86A',
        stroke: '#E9C86A',
        strokeWidth: 2,
        text: 'Original',
        groupId: 'old-group',
      },
    ]

    const staged = stageAiOperations(existing, parsed.data.operations)
    const createdNote = staged.nextObjects.find((item) => item.id === 'note-new')
    const editedNote = staged.nextObjects.find((item) => item.id === 'existing-note')

    expect(createdNote).toMatchObject({
      type: 'sticky',
      fill: '#D9F2B4',
      groupId: 'retro-team',
      textColor: '#1F3A1A',
      fontSize: 18,
      textAlign: 'center',
      fontWeight: 'bold',
      fontStyle: 'italic',
    })
    expect(editedNote).toMatchObject({
      fill: '#F7D6E0',
      text: 'Updated Sticky',
      textColor: '#4A1D2C',
      fontSize: 22,
    })
    expect(editedNote?.groupId).toBeUndefined()

    // Reject unsupported sticky fontSize or unsafe textColor
    expect(
      aiResponseSchema.safeParse({
        explanation: 'Invalid sticky',
        diagram_kind: 'sticky_board',
        preview_required: true,
        operations: [
          {
            kind: 'create',
            object_id: 'bad-note',
            object_type: 'sticky',
            properties: { x: 0, y: 0, width: 200, height: 120, textColor: 'url(bad)', fontSize: 5 },
          },
        ],
      }).success,
    ).toBe(false)
  })
})
