import type { Inbox } from 'lucide-react';
import { NavLink } from 'react-router-dom';

import { cn } from '../../components/primitives/utils';

/**
 * A link of the main navigation: icon and label. The bar (`compact`) holds them from 1024px, below that the menu does.
 * In the bar every label shows only on very wide screens; below that the current page's shows from 1280px and the others
 * are icons with a tooltip, keeping the label as their accessible name. In the menu every label shows.
 */
export function NavItem({
  to,
  icon: Icon,
  label,
  badge,
  compact = false,
  end = true,
}: {
  to: string;
  icon: typeof Inbox;
  label: string;
  badge?: number;
  compact?: boolean;
  /** Off for a page whose own pages (a task's room under Tasks) keep it current. */
  end?: boolean;
}) {
  return (
    <NavLink
      to={to}
      end={end}
      aria-label={label}
      title={compact ? label : undefined}
      className={({ isActive }) =>
        cn(
          'inline-flex h-9 shrink-0 items-center gap-2 rounded-md px-3 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground pointer-coarse:h-11',
          isActive && 'bg-accent text-foreground',
        )
      }
    >
      {({ isActive }) => (
        <>
          <Icon className="size-4 shrink-0" aria-hidden />
          <span
            className={
              compact ? cn('hidden min-[1680px]:inline', isActive && 'xl:inline') : undefined
            }
          >
            {label}
          </span>
          {badge ? (
            <span className="rounded-full bg-warning px-1.5 text-[11px] font-semibold text-warning-foreground tabular-nums">
              {badge}
            </span>
          ) : null}
        </>
      )}
    </NavLink>
  );
}
