import { lazy, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { ThemeProvider } from './theme.tsx'
import { AuthGate } from './components/auth/AuthGate.tsx'
import { installFreshPage } from './lib/fresh-page.ts'
import { installSessionWatcher } from './lib/session.ts'

// The workspace is downloaded after the session is known: visitors never need it.
const App = lazy(() => import('./App.tsx'))

installSessionWatcher()
installFreshPage()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <AuthGate>{(session) => <App session={session} />}</AuthGate>
    </ThemeProvider>
  </StrictMode>,
)
