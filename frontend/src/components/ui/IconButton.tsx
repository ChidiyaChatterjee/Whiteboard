import type { ButtonHTMLAttributes, ReactNode } from 'react'

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: ReactNode
  label: string
  active?: boolean
}

export function IconButton({
  icon,
  label,
  active = false,
  className = '',
  ...props
}: IconButtonProps) {
  return (
    <button
      className={`wb-icon-button ${active ? 'is-active' : ''} ${className}`}
      type="button"
      aria-label={label}
      title={label}
      {...props}
    >
      {icon}
    </button>
  )
}
