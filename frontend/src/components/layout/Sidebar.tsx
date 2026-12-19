import {
  BrainCircuit,
  Database,
  FlaskConical,
  LayoutDashboard,
  PanelLeftClose,
  PanelLeftOpen,
  PlayCircle,
  Repeat2,
  Settings,
  Siren,
  X,
  type LucideIcon,
} from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'

import { useHealth } from '../../hooks/queries'
import { cn } from '../../lib/utils'
import { Tooltip } from '../ui/Overlays'

interface NavItem {
  label: string
  to: string
  icon: LucideIcon
  description: string
  end?: boolean
}

const navGroups: Array<{ label: string; items: NavItem[] }> = [
  {
    label: 'Operate',
    items: [
      {
        label: 'Command Center',
        to: '/',
        icon: LayoutDashboard,
        description: 'Operational overview and intake',
        end: true,
      },
      {
        label: 'Incident Workspace',
        to: '/incidents',
        icon: Siren,
        description: 'Submit, analyze, and record feedback',
      },
    ],
  },
  {
    label: 'Institutional memory',
    items: [
      {
        label: 'Memory Vault',
        to: '/memory',
        icon: Database,
        description: 'Search and inspect retained experiences',
      },
      {
        label: 'Failure Intelligence',
        to: '/intelligence',
        icon: BrainCircuit,
        description: 'Cross-incident failure patterns and risk checks',
      },
    ],
  },
  {
    label: 'Validate',
    items: [
      {
        label: 'Evaluation Arena',
        to: '/evaluation',
        icon: FlaskConical,
        description: 'Compare memory-aware analysis with baseline',
      },
      {
        label: 'Guided Demo',
        to: '/demo',
        icon: PlayCircle,
        description: 'Run the Redis OOM memory workflow',
      },
    ],
  },
]

export function Brand({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <Link to="/" className="flex min-w-0 items-center gap-3">
      <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-accent/35 bg-gradient-to-br from-accent/30 via-accent/10 to-cyan/10 shadow-[0_0_28px_-8px_rgba(139,92,246,0.65)]">
        <Repeat2 className="h-4.5 w-4.5 text-accent-bright" />
      </div>
      {!collapsed ? (
        <div className="min-w-0 leading-tight">
          <p className="truncate text-sm font-semibold tracking-tight text-ink">NeverTwice</p>
          <p className="truncate text-[10px] tracking-[0.12em] text-muted uppercase">
            Operational memory
          </p>
        </div>
      ) : null}
    </Link>
  )
}

export function Sidebar({
  collapsed,
  onToggleCollapsed,
  mobileOpen,
  onCloseMobile,
}: {
  collapsed: boolean
  onToggleCollapsed: () => void
  mobileOpen: boolean
  onCloseMobile: () => void
}) {
  const location = useLocation()
  const health = useHealth()

  const isActive = (item: NavItem) =>
    item.end
      ? location.pathname === item.to
      : location.pathname === item.to || location.pathname.startsWith(`${item.to}/`)

  return (
    <>
      <div
        className={cn(
          'fixed inset-0 z-40 bg-black/65 backdrop-blur-sm transition-opacity lg:hidden',
          mobileOpen ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
        onClick={onCloseMobile}
        aria-hidden="true"
      />

      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex flex-col border-r border-line/80 bg-surface/95 backdrop-blur-xl transition-[width,transform] duration-300 ease-out lg:translate-x-0',
          collapsed ? 'lg:w-[76px]' : 'lg:w-[256px]',
          mobileOpen ? 'w-[280px] translate-x-0' : 'w-[280px] -translate-x-full',
        )}
      >
        <div
          className={cn(
            'flex h-16 shrink-0 items-center border-b border-line/70 px-4',
            collapsed && 'lg:justify-center lg:px-3',
          )}
        >
          <div className={cn('min-w-0 flex-1', collapsed && 'lg:hidden')}>
            <Brand collapsed={false} />
          </div>
          <div className={cn('hidden', collapsed && 'lg:flex lg:justify-center')}>
            <Brand collapsed />
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            className="ml-2 flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-panel-raised hover:text-ink lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav
          className={cn(
            'flex-1 space-y-5 overflow-y-auto px-3 py-5 scrollbar-none',
            collapsed && 'lg:px-2.5',
          )}
        >
          {navGroups.map((group) => (
            <div key={group.label}>
              {!collapsed ? (
                <p className="mb-2 px-3 text-[10px] font-semibold tracking-[0.18em] text-muted/80 uppercase">
                  {group.label}
                </p>
              ) : (
                <div className="mx-auto mb-2 h-px w-7 bg-line" />
              )}
              <div className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon
                  const active = isActive(item)
                  const link = (
                    <Link
                      key={item.label}
                      to={item.to}
                      onClick={onCloseMobile}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-all',
                        collapsed && 'lg:justify-center lg:px-2',
                        active
                          ? 'bg-accent/12 font-medium text-ink'
                          : 'text-muted hover:bg-panel-raised/70 hover:text-ink',
                      )}
                    >
                      {active ? (
                        <span className="absolute top-1/2 left-0 h-5 w-0.5 -translate-y-1/2 rounded-full bg-accent-bright shadow-[0_0_12px_rgba(167,139,250,0.9)]" />
                      ) : null}
                      <Icon
                        className={cn(
                          'h-4 w-4 shrink-0 transition-colors',
                          active ? 'text-accent-bright' : 'text-muted group-hover:text-subtle',
                        )}
                      />
                      {!collapsed ? (
                        <span className="truncate">{item.label}</span>
                      ) : (
                        <span className="sr-only">{item.label}</span>
                      )}
                    </Link>
                  )
                  return collapsed ? (
                    <Tooltip key={item.label} content={item.label}>
                      {link}
                    </Tooltip>
                  ) : (
                    link
                  )
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="shrink-0 border-t border-line/70 p-3">
          {!collapsed ? (
            <div className="mb-3 rounded-xl border border-line/80 bg-panel/70 px-3 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-semibold tracking-[0.14em] text-muted uppercase">
                  Hindsight
                </span>
                <span
                  className={cn(
                    'flex items-center gap-1.5 text-[10px] font-medium',
                    health.isError ? 'text-rose' : health.data?.hindsight_configured ? 'text-emerald' : 'text-amber',
                  )}
                >
                  <span
                    className={cn(
                      'h-1.5 w-1.5 rounded-full bg-current',
                      !health.isError && health.data?.hindsight_configured && 'animate-pulse-soft',
                    )}
                  />
                  {health.isError ? 'Offline' : health.data?.hindsight_configured ? 'Connected' : 'Not configured'}
                </span>
              </div>
              <p className="mt-1.5 truncate font-mono text-[10px] text-subtle">
                bank · {health.data?.hindsight_bank_id ?? '—'}
              </p>
            </div>
          ) : null}
          <div className={cn('flex items-center gap-1', collapsed && 'lg:flex-col')}>
            <Link
              to="/settings"
              onClick={onCloseMobile}
              className={cn(
                'flex h-9 flex-1 items-center gap-2 rounded-lg px-2.5 text-xs text-muted transition-colors hover:bg-panel-raised hover:text-ink',
                collapsed && 'lg:flex-none lg:justify-center lg:px-2',
                location.pathname === '/settings' && 'bg-panel-raised text-ink',
              )}
              title="Settings"
            >
              <Settings className="h-4 w-4" />
              {!collapsed ? 'Settings' : <span className="sr-only">Settings</span>}
            </Link>
            <button
              type="button"
              onClick={onToggleCollapsed}
              className="hidden h-9 w-9 items-center justify-center rounded-lg text-muted transition-colors hover:bg-panel-raised hover:text-ink lg:flex"
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>
      </aside>
    </>
  )
}
