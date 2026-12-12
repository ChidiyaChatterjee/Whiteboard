import { Navigate, Route, Routes } from 'react-router-dom'
import { ThemeProvider } from './app/providers/ThemeProvider'
import { AppRouter } from './app/router'

function App() {
  return (
    <ThemeProvider>
      <Routes>
        {AppRouter.map((route) => (
          <Route key={route.path} path={route.path} element={route.element} />
        ))}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </ThemeProvider>
  )
}

export default App
