import { ArrowLeft, Compass, LoaderCircle } from 'lucide-react'
import { lazy, Suspense, type ReactNode } from 'react'
import { Link, Route, Routes } from 'react-router-dom'

import { AppShell } from './components/layout/AppShell'
import { buttonVariants } from './components/ui/Button'

const CommandCenter = lazy(() => import('./pages/CommandCenter'))
const EvaluationArena = lazy(() => import('./pages/EvaluationArena'))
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
              <MemoryVault key="intelligence" initialTab="patterns" />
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
  )
}

export default App
