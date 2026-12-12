import { LandingPage } from '../features/marketing/pages/LandingPage'
import { DashboardPage } from '../features/dashboard/pages/DashboardPage'
import { WorkspacePage } from '../features/canvas/pages/WorkspacePage'
import { TemplatesPage } from '../features/templates/pages/TemplatesPage'
import { AuthPage } from '../features/auth/pages/AuthPage'
import { SettingsPage } from '../features/settings/pages/SettingsPage'

export interface AppRoute {
  path: string
  element: React.ReactNode
}

export const AppRouter: AppRoute[] = [
  { path: '/', element: <LandingPage /> },
  { path: '/login', element: <AuthPage /> },
  { path: '/signup', element: <AuthPage /> },
  { path: '/dashboard', element: <DashboardPage /> },
  { path: '/templates', element: <TemplatesPage /> },
  { path: '/board/:id', element: <WorkspacePage /> },
  { path: '/settings', element: <SettingsPage /> },
  { path: '/shared/:token', element: <WorkspacePage /> },
]
