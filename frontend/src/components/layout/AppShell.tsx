import type { ReactNode } from 'react'
import { Sparkles } from 'lucide-react'

interface AppShellProps {
  children: ReactNode
  title?: string
  status?: string
}

export function AppShell({
  children,
  title = 'Application shell',
  status = 'Foundation ready',
}: AppShellProps) {
  return (
    <main className="wb-shell">
      <header className="wb-topbar">
        <div className="wb-brand" aria-label="Whiteboard">
          <span className="wb-brand-mark" aria-hidden="true">
            <Sparkles size={16} strokeWidth={1.8} />
          </span>
          <span>Whiteboard</span>
        </div>
        <div className="wb-topbar-title">{title}</div>
        <div className="wb-status">
          <span className="wb-status-dot" />
          {status}
        </div>
      </header>
      <div className="wb-shell-content">{children}</div>
    </main>
  )
}
