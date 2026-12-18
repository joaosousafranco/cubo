import { useInjection } from '@jsfsi-core/ts-react';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { PreferencesService } from '../../../domain/services/preferences-service/PreferencesService';

import { useSnapshot } from '../OfficeHooks';
import { useCurrentFloor } from '../useCurrentFloor';

type Phase = 'open' | 'closing' | 'closed' | 'opening';

/** The floor the doors open on: its number and name, shown on the plate while they are shut. */
export type Stop = { readonly n: number; readonly name: string };

export const CLOSE_MS = 300;
export const HOLD_MS = 260;
export const OPEN_MS = 480;

/** Whether the user's system lets things move. */
export function motionAllowed(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: no-preference)').matches
  );
}

type Travel = (stop: Stop, go: () => void) => void;

type Ride = { readonly travel: Travel; readonly phase: Phase; readonly stop: Stop | undefined };

const DoorsContext = createContext<Ride>({
  travel: (_stop, go) => go(),
  phase: 'open',
  stop: undefined,
});

/** Rides to another floor: the doors close, the floor changes behind them, and they open on it. */
export function useTravel(): Travel {
  return useContext(DoorsContext).travel;
}

/**
 * Lift doors over the page when the floor changes. Called from the floors rail, they close first and the floor changes
 * behind them; a floor changed from anywhere else shows them shut on its number, then they open. Nothing moves when the
 * system asks for less motion, or on the board look.
 */
export function FloorDoorsProvider({ children }: { children: ReactNode }) {
  const snapshot = useSnapshot();
  const floor = useCurrentFloor();
  const [phase, setPhase] = useState<Phase>('open');
  const [stop, setStop] = useState<Stop>();
  const riding = useRef(false);
  const timers = useRef<number[]>([]);
  const lastFloor = useRef(floor?.id);
  const preferences = useInjection(PreferencesService);
  /** The doors stay still when the system asks for less motion, and on the board look. */
  const still = useCallback(
    () => !motionAllowed() || preferences.kept('floorLook') === 'board',
    [preferences],
  );

  const later = useCallback((ms: number, then: () => void) => {
    timers.current.push(window.setTimeout(then, ms));
  }, []);
  const part = useCallback(() => {
    setPhase('closed');
    later(HOLD_MS, () => {
      setPhase('opening');
      later(OPEN_MS, () => {
        setPhase('open');
        riding.current = false;
      });
    });
  }, [later]);

  const travel = useCallback<Travel>(
    (to, go) => {
      if (riding.current || still()) return go();
      riding.current = true;
      setStop(to);
      setPhase('closing');
      later(CLOSE_MS, () => {
        go();
        part();
      });
    },
    [later, part, still],
  );

  useEffect(() => {
    const from = lastFloor.current;
    lastFloor.current = floor?.id;
    if (!floor || !from || from === floor.id || riding.current || still()) return;
    // Changed from somewhere else: the doors part on the floor that came.
    riding.current = true;
    setStop({ n: snapshot.floors.findIndex((each) => each.id === floor.id) + 1, name: floor.name });
    part();
  }, [floor, snapshot.floors, part, still]);

  useEffect(
    () => () => {
      for (const timer of timers.current) window.clearTimeout(timer);
    },
    [],
  );

  const ride = useMemo(() => ({ travel, phase, stop }), [travel, phase, stop]);
  return <DoorsContext.Provider value={ride}>{children}</DoorsContext.Provider>;
}

/** The doors themselves, over the page and the dock; they take no clicks while they are shut. */
export function FloorDoors() {
  const { phase, stop } = useContext(DoorsContext);
  if (phase === 'open' || !stop) return null;
  return (
    <div className={`floor-doors ${phase}`} aria-hidden="true" data-testid="floor-doors">
      <span className="floor-door left" />
      <span className="floor-door right" />
      <span className="floor-plate">
        <b>{stop.n}</b>
        <small>{stop.name}</small>
      </span>
    </div>
  );
}
