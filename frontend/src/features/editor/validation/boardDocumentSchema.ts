import { z } from 'zod'

export const canvasObjectSchema = z.object({
  id: z.string().min(1).max(200),
  type: z.enum([
    'rectangle',
    'ellipse',
    'diamond',
    'line',
    'arrow',
    'text',
    'sticky',
    'freehand',
    'frame',
    'image',
  ]),
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().finite().min(-100000).max(100000),
  height: z.number().finite().min(-100000).max(100000),
  rotation: z.number().finite(),
  fill: z.string().max(100),
  stroke: z.string().max(100),
  strokeWidth: z.number().finite().min(0).max(100),
  text: z.string().max(10000).optional(),
  points: z.array(z.number().finite()).max(10000).optional(),
  pointsFormat: z.enum(['xy-v1', 'xy-pressure-v1']).optional(),
  locked: z.boolean().optional(),
  groupId: z.string().max(200).optional(),
  opacity: z.number().finite().min(0).max(1).optional(),
  textColor: z.string().regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/, 'Invalid text color').optional(),
  fontSize: z.number().finite().min(10).max(72).optional(),
  textAlign: z.enum(['left', 'center', 'right']).optional(),
  fontWeight: z.enum(['normal', 'bold']).optional(),
  fontStyle: z.enum(['normal', 'italic']).optional(),
  sourceId: z.string().max(200).optional(),
  targetId: z.string().max(200).optional(),
  label: z.string().max(500).optional(),
  imageUrl: z.string().refine(
    (value) => /^data:image\/(png|jpeg|webp);base64,/.test(value),
    'Unsafe image data',
  ).max(14_000_000).optional(),
})

export const CURRENT_BOARD_SCHEMA_VERSION = 2

export const boardImportSchema = z.object({
  version: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  id: z.string().max(200).optional(),
  title: z.string().max(300),
  objects: z.array(canvasObjectSchema).max(5000),
  updatedAt: z.string().optional(),
}).superRefine((board, context) => {
  board.objects.forEach((object, index) => {
    if (object.type !== 'freehand' || !object.points) return
    const format = object.pointsFormat ??
      (board.version === 0 ? 'xy-v1' : board.version === 2 ? undefined : 'xy-pressure-v1')
    if (!format) {
      context.addIssue({
        code: 'custom',
        path: ['objects', index, 'pointsFormat'],
        message: 'Version 2 freehand objects must declare their point format.',
      })
      return
    }
    const stride = format === 'xy-v1' ? 2 : 3
    if (object.points.length % stride !== 0) {
      context.addIssue({
        code: 'custom',
        path: ['objects', index, 'points'],
        message: `Freehand points must be encoded as ${format}.`,
      })
    }
  })
})

export function migrateBoardDocument(value: unknown) {
  const board = boardImportSchema.parse(value)
  return {
    ...board,
    objects: board.objects.map((object) =>
      object.type === 'freehand' && !object.pointsFormat
        ? {
          ...object,
          pointsFormat: board.version === 0 ? 'xy-v1' as const : 'xy-pressure-v1' as const,
        }
        : object,
    ),
  }
}
