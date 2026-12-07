import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { ThemeProvider } from './theme.tsx'
import { AuthGate } from './components/auth/AuthGate.tsx'
import { installSessionWatcher } from './lib/session.ts'

installSessionWatcher()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <AuthGate>{(session) => <App session={session} />}</AuthGate>
    </ThemeProvider>
  </StrictMode>,
)
