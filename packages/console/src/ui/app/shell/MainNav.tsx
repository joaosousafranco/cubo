import { useInjection } from '@jsfsi-core/ts-react';
import {
  BookOpen,
  ChartColumn,
  CircleHelp,
  ClipboardCheck,
  Ellipsis,
  FolderOpen,
  LayoutGrid,
  ListTodo,
  PlugZap,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { NavLink, useLocation } from 'react-router-dom';
import { Review } from '../../../domain/models/Review';

import { Button } from '../../components/primitives/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../components/primitives/dropdown-menu';
import { cn } from '../../components/primitives/utils';
import { useSnapshot } from '../OfficeHooks';
import { useCurrentFloor } from '../useCurrentFloor';
import { NavItem } from './NavItem';

/** Where one group of pages ends and the next begins. */
function Divider({ compact }: { compact: boolean }) {
  return (
    <span
      aria-hidden
      className={compact ? 'mx-1 h-5 w-px shrink-0 bg-border' : 'my-1 h-px bg-border'}
    />
  );
}

/** How the office is set up: the harnesses its people run on and the tokens they use; and the docs that explain it. */
const SETUP = [
  { to: '/harnesses', icon: PlugZap, label: 'nav.harnesses' },
  { to: '/usage', icon: ChartColumn, label: 'nav.usage' },
  { to: '/docs', icon: CircleHelp, label: 'nav.docs' },
] as const;

/** The bar keeps the setup pages under More, which shows as current while one of them is open. */
function MorePages() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const current = SETUP.some((page) => pathname.startsWith(page.to));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          aria-label={t('nav.more')}
          title={t('nav.more')}
          className={cn('text-muted-foreground', current && 'bg-accent text-foreground')}
        >
          <Ellipsis />
          <span className="hidden min-[1680px]:inline">{t('nav.more')}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {SETUP.map(({ to, icon: Icon, label }) => (
          <DropdownMenuItem key={to} asChild>
            <NavLink to={to}>
              <Icon aria-hidden />
              {t(label)}
            </NavLink>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * The office's pages: the work (the floor, its tasks, what waits for review, the files it made), the library its people
 * learn from — its playbooks, connections, apps, agent types, skills and the floor's rules; then how the office is set
 * up, which the bar keeps under More.
 */
export function MainNav({ compact = false, className }: { compact?: boolean; className?: string }) {
  const reviews = useInjection(Review);
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const floor = useCurrentFloor();
  return (
    <nav className={className} aria-label={t('nav.main')}>
      {floor && (
        <NavItem
          compact={compact}
          to={`/floors/${floor.id}`}
          icon={LayoutGrid}
          label={t('nav.floor')}
        />
      )}
      {floor && (
        <NavItem
          compact={compact}
          to={`/floors/${floor.id}/tasks`}
          end={false}
          icon={ListTodo}
          label={t('nav.tasks')}
        />
      )}
      <NavItem
        compact={compact}
        to="/review"
        icon={ClipboardCheck}
        label={t('nav.review')}
        badge={reviews.waitingPackets(snapshot).length}
      />
      {floor && (
        <NavItem
          compact={compact}
          to={`/floors/${floor.id}/files`}
          icon={FolderOpen}
          label={t('nav.files')}
        />
      )}
      <NavItem compact={compact} to="/library" icon={BookOpen} label={t('nav.library')} />
      <Divider compact={compact} />
      {compact ? (
        <MorePages />
      ) : (
        SETUP.map(({ to, icon, label }) => (
          <NavItem key={to} to={to} icon={icon} label={t(label)} />
        ))
      )}
    </nav>
  );
}
