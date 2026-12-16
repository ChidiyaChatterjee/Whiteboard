import { memo } from 'react'
import {
  ArrowRight,
  Circle,
  Diamond,
  Eraser,
  Frame,
  Hand,
  Image as ImageIcon,
  Lasso,
  Minus,
  MousePointer2,
  MousePointerClick,
  Pencil,
  RectangleHorizontal,
  Shapes,
  StickyNote,
  TextCursorInput,
} from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'
import type { CanvasTool } from '../../types/canvas'

export type ToolIconKind = CanvasTool | 'library'

const TOOL_ICONS = {
  select: MousePointer2,
  hand: Hand,
  lasso: Lasso,
  rectangle: RectangleHorizontal,
  ellipse: Circle,
  diamond: Diamond,
  line: Minus,
  arrow: ArrowRight,
  pencil: Pencil,
  text: TextCursorInput,
  eraser: Eraser,
  sticky: StickyNote,
  frame: Frame,
  image: ImageIcon,
  laser: MousePointerClick,
  library: Shapes,
} as const

interface AnimatedToolIconProps {
  kind: ToolIconKind
  active?: boolean
}

export const AnimatedToolIcon = memo(function AnimatedToolIcon({
  kind,
  active = false,
}: AnimatedToolIconProps) {
  const motionReduced = useReducedMotion()
  const prefersReducedMotion =
    Boolean(motionReduced) ||
    (typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const Icon = TOOL_ICONS[kind]

  return (
    <motion.span
      className="tool-icon-motion"
      data-tool-icon={kind}
      data-active={active ? 'true' : undefined}
      data-reduced-motion={prefersReducedMotion ? 'true' : undefined}
      aria-hidden="true"
      whileTap={prefersReducedMotion ? undefined : { scale: 0.9 }}
      transition={
        prefersReducedMotion
          ? { duration: 0 }
          : { duration: 0.11, ease: [0.22, 1, 0.36, 1] }
      }
    >
      <Icon size={17} strokeWidth={1.7} />
    </motion.span>
  )
})
