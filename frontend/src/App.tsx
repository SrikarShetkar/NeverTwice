import { ArrowLeft, Compass, LoaderCircle } from 'lucide-react'
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react'
import { Link, Route, Routes } from 'react-router-dom'

import { AppShell } from './components/layout/AppShell'
import { buttonVariants } from './components/ui/buttonVariants'
import { api, ApiError } from './lib/api'
import type { AccessSessionStatus } from './lib/types'

const CommandCenter = lazy(() => import('./pages/CommandCenter'))
const EvaluationArena = lazy(() => import('./pages/EvaluationArena'))
const FailureIntelligence = lazy(() => import('./pages/FailureIntelligence'))
const GuidedDemo = lazy(() => import('./pages/GuidedDemo'))
const IncidentDetail = lazy(() => import('./pages/IncidentDetail'))
const IncidentWorkspace = lazy(() => import('./pages/IncidentWorkspace'))
const MemoryVault = lazy(() => import('./pages/MemoryVault'))
const Settings = lazy(() => import('./pages/Settings'))

function RouteLoader() {
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-muted">
      <LoaderCircle className="h-5 w-5 animate-spin" />
      <p className="text-xs tracking-wide">Loading workspace…</p>
    </div>
  )
}

function LazyPage({ children }: { children: ReactNode }) {
  return <Suspense fallback={<RouteLoader />}>{children}</Suspense>
}

function AccessGate({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AccessSessionStatus | null>(null)
  const [checking, setChecking] = useState(true)
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const loadSession = useCallback(async () => {
    setChecking(true)
    setError('')
    try {
      setSession(await api.accessSession())
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Could not verify application access.',
      )
    } finally {
      setChecking(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    api.accessSession()
      .then((result) => {
        if (active) setSession(result)
      })
      .catch((requestError: unknown) => {
        if (active) {
          setError(
            requestError instanceof Error
              ? requestError.message
              : 'Could not verify application access.',
          )
        }
      })
      .finally(() => {
        if (active) setChecking(false)
      })
    return () => {
      active = false
    }
  }, [])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSubmitting(true)
    setError('')
    try {
      setSession(await api.createAccessSession(password))
      setPassword('')
    } catch (requestError) {
      setError(
        requestError instanceof ApiError
          ? requestError.message
          : 'Could not sign in. Try again.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  if (checking) {
    return <RouteLoader />
  }

  if (error && import.meta.env.PROD) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-canvas px-4 text-ink">
        <section className="w-full max-w-md rounded-2xl border border-line-strong bg-panel-raised p-6">
          <h1 className="text-lg font-semibold">Unable to verify access</h1>
          <p role="alert" className="mt-2 text-sm text-muted">{error}</p>
          <button
            type="button"
            className={`${buttonVariants({ variant: 'primary', size: 'md' })} mt-5`}
            onClick={() => void loadSession()}
          >
            Retry
          </button>
        </section>
      </main>
    )
  }

  if (session?.required && !session.authenticated) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-canvas px-4 text-ink">
        <form
          className="w-full max-w-md rounded-2xl border border-line-strong bg-panel-raised p-6"
          onSubmit={(event) => void handleSubmit(event)}
        >
          <p className="font-mono text-xs tracking-[0.18em] text-accent-bright uppercase">
            NeverTwice
          </p>
          <h1 className="mt-3 text-xl font-semibold">Sign in to continue</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Enter the application access password provided by your administrator.
          </p>
          <label htmlFor="access-password" className="mt-5 block text-sm font-medium text-ink">
            Access password
          </label>
          <input
            id="access-password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="mt-2 w-full rounded-lg border border-line-strong bg-canvas px-3 py-2.5 text-sm text-ink outline-none focus:border-accent-bright"
          />
          {error && <p role="alert" className="mt-3 text-sm text-rose">{error}</p>}
          <button
            type="submit"
            disabled={submitting}
            className={`${buttonVariants({ variant: 'primary', size: 'md' })} mt-5 w-full`}
          >
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </main>
    )
  }

  return children
}

function NotFound() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-line-strong bg-panel-raised text-accent-bright">
        <Compass className="h-6 w-6" />
      </div>
      <p className="mt-5 font-mono text-xs tracking-[0.2em] text-muted uppercase">Error 404</p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink">Route not found</h1>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-subtle">
        The page you requested does not exist. Return to the Overview to continue triaging incidents.
      </p>
      <Link to="/" className={`${buttonVariants({ variant: 'primary', size: 'md' })} mt-6`}>
        <ArrowLeft className="h-4 w-4" />
        Back to Overview
      </Link>
    </div>
  )
}

function App() {
  return (
    <AccessGate>
      <Routes>
        <Route element={<AppShell />}>
          <Route
            index
            element={
              <LazyPage>
                <CommandCenter />
              </LazyPage>
            }
          />
          <Route
            path="incidents"
            element={
              <LazyPage>
                <IncidentWorkspace />
              </LazyPage>
            }
          />
          <Route
            path="incidents/:incidentId"
            element={
              <LazyPage>
                <IncidentDetail />
              </LazyPage>
            }
          />
          <Route
            path="memory"
            element={
              <LazyPage>
                <MemoryVault key="memory" />
              </LazyPage>
            }
          />
          <Route
            path="intelligence"
            element={
              <LazyPage>
                <FailureIntelligence />
              </LazyPage>
            }
          />
          <Route
            path="evaluation"
            element={
              <LazyPage>
                <EvaluationArena />
              </LazyPage>
            }
          />
          <Route
            path="demo"
            element={
              <LazyPage>
                <GuidedDemo />
              </LazyPage>
            }
          />
          <Route
            path="settings"
            element={
              <LazyPage>
                <Settings />
              </LazyPage>
            }
          />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </AccessGate>
  )
}

export default App
