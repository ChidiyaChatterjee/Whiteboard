import { useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'

export function AuthPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const signup = location.pathname === '/signup'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')

  return (
    <main className="auth-page">
      <header className="simple-header">
        <button className="app-wordmark" type="button" onClick={() => navigate('/')}>
          <span /> WHITEBOARD
        </button>
      </header>
      <form className="auth-form" onSubmit={(event) => { event.preventDefault(); navigate('/dashboard') }}>
        <span className="section-kicker">{signup ? 'Create account' : 'Personal workspace'}</span>
        <h1>{signup ? 'Start a new board.' : 'Welcome back.'}</h1>
        <label>
          Email
          <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
        </label>
        <label>
          Password
          <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required minLength={6} />
        </label>
        <button className="command-primary" type="submit">
          {signup ? 'Create account' : 'Continue'}
        </button>
        <button className="auth-alternate" type="button" onClick={() => navigate(signup ? '/login' : '/signup')}>
          {signup ? 'Already have an account? Sign in' : 'New here? Create an account'}
        </button>
      </form>
    </main>
  )
}
