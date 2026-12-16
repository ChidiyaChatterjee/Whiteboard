import { z } from 'zod'
import type { AIResponsePayload, ValidatedAIOperation } from '../types/aiAgent'

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/
const UNSAFE_MARKUP_RE = /<\s*\/?\s*script|javascript:|onerror\s*=|onload\s*=/i

const hexColorSchema = z
  .string()
  .trim()
  .refine((value) => HEX_COLOR_RE.test(value), 'Unsupported hex color format.')

const colorSchema = z
  .string()
  .trim()
  .refine(
    (value) => value === 'transparent' || HEX_COLOR_RE.test(value),
    'Unsupported color format.',
  )

const textAlignSchema = z.enum(['left', 'center', 'right'])
const fontWeightSchema = z.enum(['normal', 'bold'])
const fontStyleSchema = z.enum(['normal', 'italic'])

const safeTextSchema = z
  .string()
  .max(1000)
  .refine((value) => !UNSAFE_MARKUP_RE.test(value), 'Disallowed text content.')

export const allowedAIObjectTypeSchema = z.enum([
  'rectangle',
  'ellipse',
  'diamond',
  'line',
  'arrow',
  'text',
  'sticky',
  'frame',
])

const createPropertiesSchema = z
  .object({
    x: z.number().finite().min(-50000).max(50000),
    y: z.number().finite().min(-50000).max(50000),
    width: z.number().finite().min(0).max(5000),
    height: z.number().finite().min(0).max(5000),
    rotation: z.number().finite().min(-360).max(360).default(0),
    fill: colorSchema.default('#FAF9F5'),
    stroke: colorSchema.default('#222522'),
    strokeWidth: z.number().finite().min(0).max(24).default(2),
    text: safeTextSchema.optional(),
    label: safeTextSchema.max(500).optional(),
    opacity: z.number().finite().min(0.05).max(1).optional(),
    groupId: z.string().trim().min(1).max(200).optional(),
    textColor: hexColorSchema.optional(),
    fontSize: z.number().finite().min(10).max(72).optional(),
    textAlign: textAlignSchema.optional(),
    fontWeight: fontWeightSchema.optional(),
    fontStyle: fontStyleSchema.optional(),
    points: z.tuple([z.number().finite(), z.number().finite(), z.number().finite(), z.number().finite()]).optional(),
  })
  .strict()

const updatePropertiesSchema = z
  .object({
    x: z.number().finite().min(-50000).max(50000).optional(),
    y: z.number().finite().min(-50000).max(50000).optional(),
    width: z.number().finite().min(1).max(5000).optional(),
    height: z.number().finite().min(1).max(5000).optional(),
    rotation: z.number().finite().min(-360).max(360).optional(),
    fill: colorSchema.optional(),
    stroke: colorSchema.optional(),
    strokeWidth: z.number().finite().min(0).max(24).optional(),
    text: safeTextSchema.optional(),
    label: safeTextSchema.max(500).optional(),
    opacity: z.number().finite().min(0.05).max(1).optional(),
    groupId: z.string().trim().min(1).max(200).nullish(),
    textColor: hexColorSchema.optional(),
    fontSize: z.number().finite().min(10).max(72).optional(),
    textAlign: textAlignSchema.optional(),
    fontWeight: fontWeightSchema.optional(),
    fontStyle: fontStyleSchema.optional(),
  })
  .strict()

const layoutPropertiesSchema = z
  .object({
    arrangement: z.enum([
      'row',
      'column',
      'grid',
      'radial',
      'align_left',
      'align_center',
      'align_right',
      'align_top',
      'align_middle',
      'align_bottom',
      'distribute_horizontal',
      'distribute_vertical',
    ]),
    object_ids: z.array(z.string().min(1).max(200)).max(200),
    positions: z.record(
      z.string().min(1),
      z
        .object({
          x: z.number().finite().min(-50000).max(50000),
          y: z.number().finite().min(-50000).max(50000),
        })
        .strict(),
    ),
  })
  .strict()

export const aiOperationSchema: z.ZodType<ValidatedAIOperation> = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('create'),
      object_id: z.string().min(1).max(200),
      object_type: allowedAIObjectTypeSchema,
      properties: createPropertiesSchema,
    })
    .superRefine((op, ctx) => {
      if ((op.object_type === 'line' || op.object_type === 'arrow') && !op.properties.points) {
        ctx.addIssue({
          code: 'custom',
          path: ['properties', 'points'],
          message: 'Connectors must include 4 point coordinates.',
        })
      }
      if (
        op.object_type !== 'line' &&
        op.object_type !== 'arrow' &&
        (op.properties.width < 1 || op.properties.height < 1)
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['properties'],
          message: 'Shape dimensions must be positive.',
        })
      }
    }),
  z.object({
    kind: z.literal('update'),
    object_id: z.string().min(1).max(200),
    object_type: allowedAIObjectTypeSchema.nullish(),
    properties: updatePropertiesSchema,
  }),
  z.object({
    kind: z.literal('delete'),
    object_id: z.string().min(1).max(200),
    object_type: allowedAIObjectTypeSchema.nullish(),
    properties: z.object({}).strict().optional(),
  }),
  z.object({
    kind: z.literal('layout'),
    object_id: z.string().min(1).max(200).nullish(),
    object_type: allowedAIObjectTypeSchema.nullish(),
    properties: layoutPropertiesSchema,
  }),
])

export const aiResponseSchema: z.ZodType<AIResponsePayload> = z.object({
  explanation: z.string().min(1).max(4000),
  diagram_kind: z.enum([
    'flowchart',
    'mindmap',
    'architecture',
    'wireframe',
    'sticky_board',
    'custom',
    'explanation',
  ]),
  operations: z.array(aiOperationSchema).max(120),
  preview_required: z.literal(true),
})
