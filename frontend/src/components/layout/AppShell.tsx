import { Activity, Menu, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link, Outlet } from 'react-router-dom'

import { useHealth } from '../../hooks/queries'
import { cn, safeStorageGet, safeStorageSet } from '../../lib/utils'
import { buttonVariants } from '../ui/buttonVariants'
import { Sidebar } from './Sidebar'

export function AppShell() {
  const [collapsed, setCollapsed] = useState(
    () => safeStorageGet('nevertwice.sidebar.collapsed') === 'true',
  )
  const [mobileOpen, setMobileOpen] = useState(false)
  const health = useHealth()

  const toggleCollapsed = () => {
    setCollapsed((value) => {
      const next = !value
      safeStorageSet('nevertwice.sidebar.collapsed', String(next))
      return next
    })
  }

  const apiOnline = health.isSuccess && health.data.status === 'ok'
  const apiDegraded = health.isSuccess && health.data.status !== 'ok'
  const apiOffline = health.isError

  return (
    <div className="min-h-screen">
      <a
        href="#main-content"
        className="sr-only z-[100] rounded-lg border border-accent/50 bg-panel-raised px-4 py-2 text-sm font-medium text-ink focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to main content
      </a>
      <Sidebar
        collapsed={collapsed}
        onToggleCollapsed={toggleCollapsed}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div
        className={cn(
          'flex min-h-screen flex-col transition-[padding] duration-300 ease-out',
          collapsed ? 'lg:pl-[76px]' : 'lg:pl-[256px]',
        )}
      >
        <header className="glass sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-line/70 px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-line-strong bg-panel-raised/70 text-subtle hover:text-ink lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <p className="truncate text-[11px] font-medium tracking-[0.16em] text-muted uppercase">
              Memory-aware incident response
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Link
              to="/settings"
              className={cn(
                'hidden items-center gap-2 rounded-full border px-3 py-1.5 text-[11px] font-medium transition-colors sm:flex',
                apiOffline
                  ? 'border-rose/30 bg-rose/10 text-rose hover:bg-rose/15'
                  : apiDegraded
                    ? 'border-amber/30 bg-amber/10 text-amber hover:bg-amber/15'
                    : apiOnline
                      ? 'border-emerald/25 bg-emerald/[0.07] text-emerald hover:bg-emerald/10'
                      : 'border-line-strong bg-panel-raised/60 text-muted',
              )}
            >
              <span
                className={cn(
                  'h-1.5 w-1.5 rounded-full bg-current',
                  apiOnline && 'animate-pulse-soft',
                )}
              />
              {health.isPending
                ? 'Checking API'
                : apiOffline
                  ? 'API unreachable'
                  : apiDegraded
                    ? 'API degraded'
                    : 'All systems nominal'}
            </Link>

            <Link
              to="/incidents#new-incident"
              className={cn(buttonVariants({ variant: 'primary', size: 'sm' }))}
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">New incident</span>
              <span className="sm:hidden">New</span>
            </Link>
          </div>
        </header>

        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-[1560px] flex-1 px-4 py-6 outline-none sm:px-6 lg:px-8 lg:py-8"
        >
          <Outlet />
        </main>

        <footer className="mx-auto flex w-full max-w-[1560px] flex-wrap items-center justify-between gap-2 px-4 pb-6 text-[11px] text-muted sm:px-6 lg:px-8">
          <span className="inline-flex items-center gap-1.5">
            <Activity className="h-3 w-3" />
            NeverTwice is advisory only. It never executes production commands or remediation.
          </span>
          <span className="font-mono text-muted/70">
            {health.data ? `${health.data.app} v${health.data.version} · ${health.data.app_env}` : API_LABEL}
          </span>
        </footer>
      </div>
    </div>
  )
}

const API_LABEL = 'FastAPI · Hindsight · Groq'
