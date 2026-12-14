import { Siren } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { FloorView, StaffMemberView } from '#shared/contract/OfficeSnapshot';

import { handoffs, huddles, needsYou } from '../../../domain/models/LivingFloor';
import { type DepartmentGroup, personById, personStatus } from '../../../domain/models/Selectors';
import { useSnapshot } from '../../app/OfficeHooks';
import { motionAllowed } from '../../app/shell/FloorDoors';
import { useDialogs } from '../../dialogs/DialogsContext';
import { layoutFuture, scaled, VIEW } from './FutureLayout';
import { FutureMap } from './FutureMap';
import { Console, HoloPanel, Hud, Priority, Whiteboard } from './FuturePanels';
import { QueueTray } from './QueueTray';
import { useHoloMap } from './useHolo';

type FutureProps = {
  readonly floor: FloorView;
  readonly groups: readonly DepartmentGroup[];
  /** Whoever has no work: they wait on the lounge's pad. */
  readonly lounge: readonly StaffMemberView[];
  readonly onPerson: (person: StaffMemberView, anchor: Element) => void;
  /** The whiteboard panel or the clock was picked; the floor's whiteboard opens over the view. */
  readonly onOpenBoard: () => void;
};

/** The dots of light that trail the pointer over the glass, like lit fingertips. */
const TRAIL = [0, 1, 2, 3, 4, 5] as const;

/**
 * The floor as a base seen from above at an angle, through a curved sheet of glass in a dark room: a pad per department
 * with its building of tinted glass and its people standing in front, each person's task rising from where they stand as
 * a column of light, lines of light where work is handed on, and the lounge's pad for whoever has no work. Pointing at a
 * department brings it forward and lets the rest recede; lights trail the pointer. Along the bottom a console reads out
 * whoever is pointed at, with a minimap of the base; who needs the user floats on frosted glass at the side, the queue
 * and the visitors at the door on the same glass. In the dark theme the room is dark and the glass lit from within; in
 * the light theme the room is bright and the glass frosted white, its ink dark.
 */
export function FutureView({ floor, groups, lounge, onPerson, onOpenBoard }: FutureProps) {
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const { openDialog } = useDialogs();
  const onHire = (departmentId: string) => openDialog({ kind: 'hire', floorId: floor.id, departmentId });
  const box = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const { view, size, handlers, zoomBy, home, centerOn } = useHoloMap(box);
  const layout = useMemo(() => layoutFuture(groups, lounge), [groups, lounge]);
  const [flowing] = useState(motionAllowed);
  const [hot, setHot] = useState<string | undefined>(undefined);
  const [picked, setPicked] = useState<string | undefined>(undefined);
  const links = handoffs(snapshot, floor.id);
  const tables = huddles(snapshot, floor.id);
  const huddled = new Set(tables.flatMap((table) => table.people.map((person) => person.id)));
  /** Who works with the person pointed at: whoever they handed work to, and whoever handed work to them. */
  const kin = new Set(
    links.flatMap((link) => (link.from.id === picked ? [link.to.id] : link.to.id === picked ? [link.from.id] : [])),
  );
  const everyone = groups.flatMap((group) => group.staff);
  const alerts = [
    ...everyone.filter((person) => needsYou(snapshot, person)),
    ...everyone.filter((person) => personStatus(snapshot, person.id) === 'failed'),
  ];
  const units = layout.zones.flatMap((zone) => zone.units);
  const selected =
    personById(snapshot, picked) ??
    alerts[0] ??
    everyone.find((person) => personStatus(snapshot, person.id) === 'working') ??
    units[0]?.person;
  const focus = (person: StaffMemberView) => setPicked(person.id);
  const find = (person: StaffMemberView) => {
    const unit = units.find((each) => each.person.id === person.id)!;
    centerOn(scaled(unit.at, layout.scale));
  };

  /** The light follows the pointer over the glass: its trail, and the sheen on the sheet. */
  const track = (event: React.PointerEvent<HTMLElement>) => {
    handlers.onPointerMove(event);
    const rect = event.currentTarget.getBoundingClientRect();
    const lights = stage.current!;
    lights.style.setProperty('--tx', `${Math.round(event.clientX - rect.left)}px`);
    lights.style.setProperty('--ty', `${Math.round(event.clientY - rect.top)}px`);
    lights.dataset.touch = '';
  };

  return (
    <div className="future-deck relative h-full overflow-hidden">
      <div aria-hidden className="fx-bokeh" />
      <div ref={stage} className="fx-stage absolute inset-0">
        <section
          ref={box}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: the base moves and zooms from the keyboard
          tabIndex={0}
          aria-label={t('future.map')}
          aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown + - 0"
          title={t('future.hint')}
          {...handlers}
          onPointerMove={track}
          onPointerLeave={() => {
            delete stage.current!.dataset.touch;
            setHot(undefined);
          }}
          className="fx-map absolute inset-0 cursor-grab touch-none outline-none active:cursor-grabbing"
        >
          {/* biome-ignore lint/a11y/useSemanticElements: an <svg> drawing cannot be a <fieldset>; role="group" names it for screen readers. */}
          <svg
            role="group"
            aria-label={t('future.label', { name: floor.name })}
            viewBox={`0 0 ${VIEW.width} ${VIEW.height}`}
            className="block h-full w-full select-none"
          >
            <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
              <FutureMap
                layout={layout}
                huddled={huddled}
                kin={kin}
                selected={selected?.id}
                hot={hot}
                flowing={flowing}
                onPerson={onPerson}
                onHire={onHire}
                onFocusPerson={focus}
                onHot={setHot}
              />
            </g>
          </svg>
        </section>
        <div aria-hidden className="fx-sheet" />
        {flowing && (
          <div aria-hidden className="fx-trail">
            {TRAIL.map((dot) => (
              <span key={dot} data-dot={dot} />
            ))}
          </div>
        )}
        <Hud floor={floor} people={everyone.length} hot={groups.find((group) => group.department.id === hot)} />
        <Whiteboard floor={floor} onOpenBoard={onOpenBoard} />
        <div className="fx-queue">
          <QueueTray floorId={floor.id} />
        </div>
        {alerts.length + links.length + tables.length > 0 && (
          <HoloPanel title={t('status.waiting')} icon={Siren} delay={1.2} className="fx-from-right top-16 right-4 w-60">
            <Priority alerts={alerts} handoffs={links} huddles={tables} onPerson={onPerson} onFocusPerson={focus} />
          </HoloPanel>
        )}
        <Console
          person={selected}
          layout={layout}
          view={view}
          size={size}
          onCenter={centerOn}
          onZoom={zoomBy}
          onHome={home}
          onPerson={onPerson}
          onFind={find}
          onHire={onHire}
        />
      </div>
      <div aria-hidden className="fx-vignette" />
    </div>
  );
}
