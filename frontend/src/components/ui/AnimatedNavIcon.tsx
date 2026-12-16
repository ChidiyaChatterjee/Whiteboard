import { Grid2X2, LayoutTemplate, LogIn, LogOut, Settings } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'

export type NavIconKind = 'boards' | 'templates' | 'settings' | 'signin' | 'signout'

const ICONS = {
  boards: Grid2X2,
  templates: LayoutTemplate,
  settings: Settings,
  signin: LogIn,
  signout: LogOut,
} as const

interface AnimatedNavIconProps {
  kind: NavIconKind
  active?: boolean
}

export function AnimatedNavIcon({ kind, active = false }: AnimatedNavIconProps) {
  const motionReduced = useReducedMotion()
  const prefersReducedMotion =
    Boolean(motionReduced) ||
    (typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const Icon = ICONS[kind]

  return (
    <motion.span
      className="nav-icon-motion"
      data-nav-icon={kind}
      data-active={active ? 'true' : undefined}
      data-reduced-motion={prefersReducedMotion ? 'true' : undefined}
      aria-hidden="true"
      whileTap={prefersReducedMotion ? undefined : { scale: 0.92 }}
      transition={{ duration: 0.12, ease: [0.22, 1, 0.36, 1] }}
    >
      <Icon size={16} />
    </motion.span>
  )
}
