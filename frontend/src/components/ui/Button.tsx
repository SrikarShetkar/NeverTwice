import { cva, type VariantProps } from 'class-variance-authority'
import { LoaderCircle } from 'lucide-react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'

import { cn } from '../../lib/utils'

export const buttonVariants = cva(
  'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg border text-sm font-medium transition-all duration-200 outline-none focus-visible:ring-2 focus-visible:ring-accent-bright/60 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas disabled:pointer-events-none disabled:opacity-45',
  {
    variants: {
      variant: {
        primary:
          'border-accent/40 bg-accent text-white shadow-[0_10px_30px_-14px_rgba(47,111,78,0.55)] hover:border-accent-bright/60 hover:bg-accent-deep active:translate-y-px',
        secondary:
          'border-line-strong bg-panel-raised/80 text-ink hover:border-accent/40 hover:bg-panel-raised hover:text-accent-bright',
        outline:
          'border-line-strong bg-transparent text-subtle hover:border-accent/40 hover:bg-accent/5 hover:text-ink',
        ghost: 'border-transparent bg-transparent text-muted hover:bg-panel-raised/70 hover:text-ink',
        danger:
          'border-rose/35 bg-rose/10 text-rose hover:border-rose/60 hover:bg-rose/20',
        success:
          'border-emerald/35 bg-emerald/10 text-emerald hover:border-emerald/60 hover:bg-emerald/20',
      },
      size: {
        sm: 'h-8 px-3 text-xs',
        md: 'h-10 px-4',
        lg: 'h-11 px-5 text-sm',
        icon: 'h-9 w-9',
        'icon-sm': 'h-8 w-8',
      },
    },
    defaultVariants: {
      variant: 'secondary',
      size: 'md',
    },
  },
)

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  loading?: boolean
  icon?: ReactNode
}

export function Button({
  className,
  variant,
  size,
  loading = false,
  icon,
  children,
  disabled,
  ...props
}: ButtonProps) {
  return (
    <button
      className={cn(buttonVariants({ variant, size }), className)}
      disabled={disabled || loading || props['aria-disabled'] === true}
      {...props}
    >
      {loading ? <LoaderCircle className="h-4 w-4 animate-spin" /> : icon}
      {children}
    </button>
  )
}
