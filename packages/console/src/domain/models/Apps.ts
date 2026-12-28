import type { AppPreview, AppView, OfficeSnapshot } from '@cubo/contract/contract/OfficeSnapshot';
import type { AppInput, AppInputProblem } from '@cubo/contract/kernel/AppInput';
import { APP_RUN_NOTE_KINDS, type AppGrants, MAX_WALL_SCREENS } from '@cubo/contract/kernel/Apps';
import type { CommandRefusal } from '@cubo/contract/kernel/CommandRefusal';
import { z } from 'zod';

export { MAX_WALL_SCREENS } from '@cubo/contract/kernel/Apps';

export { PAGE_POLICY } from '@cubo/contract/kernel/PageDocument';

const runNote = z.object({
  kind: z.enum(APP_RUN_NOTE_KINDS),
  taskId: z.string().optional(),
  app: z.string().optional(),
  agentType: z.string().optional(),
  detail: z.string().optional(),
});

/** The keys under `apps.note`: each kind of a run's note, and the one that carries the office's own words. */
type NoteKey = (typeof APP_RUN_NOTE_KINDS)[number] | 'notStartedBecause';

/** The message a page gets with the app's state, and the one it sends to run a command. */
export const STATE_MESSAGE = 'cubo:state';
export const RUN_MESSAGE = 'cubo:run';

const preview = z.object({
  name: z.string(),
  title: z.string(),
  description: z.string(),
  page: z.string().optional(),
  lead: z.string().optional(),
  leads: z.array(z.string()).optional(),
  instructions: z.string(),
  commands: z.array(
    z.object({
      name: z.string(),
      title: z.string(),
      run: z.string(),
      state: z.boolean(),
      lead: z.boolean().optional(),
    }),
  ),
});

/** How an app's screen on the wall reads at a glance. */
export type WallStatus = 'running' | 'failed' | 'ok' | 'idle';

/** An app of another floor that can be copied onto a floor, with the floor it is on. */
export type CopyableApp<F> = { readonly app: AppView; readonly floor: F };

/**
 * What a page asks to run: a command's name, and the input it gives it as `CUBO_INPUT`; or, when that input may not reach
 * a command, why, so the reader is told instead of the page's ask being dropped.
 */
export type RunRequest =
  | { readonly command: string; readonly input?: string }
  | { readonly command: string; readonly refused: AppInputProblem };

const runRequest = z.object({
  type: z.literal(RUN_MESSAGE),
  command: z.string().min(1),
  input: z.string().optional(),
});

const refusedRun = z.object({
  refused: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('limit'), limit: z.string() }),
    z.object({ kind: z.literal('officeAddress') }),
  ]),
});

/** An app command an automation may run first: its key ("appId/command") and how it reads ("App: Command"). */
export type AppStep = { readonly key: string; readonly label: string };

/** What the office's apps are on each floor: where they show, what they let run, how their answers read. */
export class Apps {
  constructor(private readonly appInput: AppInput) {}

  /** What `apps.inspect` answers, when it reads as one. */
  readAppPreview(value: unknown): AppPreview | undefined {
    const parsed = preview.safeParse(value);
    return parsed.success ? parsed.data : undefined;
  }

  /** What `apps.page` answers, when it is a page. */
  readPage(value: unknown): string | undefined {
    return typeof value === 'string' ? value : undefined;
  }

  /** What `apps.state` answers: the app's whole state on the floor, or undefined when it has none. */
  readState(value: unknown): string | undefined {
    return typeof value === 'string' ? value : undefined;
  }

  /** Why the office did not start the run `apps.run` answered with, when it refused it. */
  readRefusal(value: unknown): CommandRefusal | undefined {
    const parsed = refusedRun.safeParse(value);
    return parsed.success ? parsed.data.refused : undefined;
  }

  /**
   * What a page asks for: a command to run, with the input it gives it; refused when the input is too long or holds a
   * control character, and nothing when it is not a run message.
   */
  readRunRequest(value: unknown): RunRequest | undefined {
    const parsed = runRequest.safeParse(value);
    if (!parsed.success) return undefined;
    const { command, input } = parsed.data;
    if (input === undefined) return { command };
    const refused = this.appInput.problem(input);
    return refused === undefined ? { command, input } : { command, refused };
  }

  /** The grants the install screen starts from: the page, the lead and every command on; people and automations off. */
  defaultGrants(app: Pick<AppPreview, 'commands'>): AppGrants {
    return {
      page: true,
      lead: true,
      tools: false,
      automations: false,
      commands: app.commands.map((command) => command.name),
    };
  }

  /** Whether the app is on the floor: its own floor, or any floor when it is global. */
  availableOn(app: Pick<AppView, 'floorId' | 'global'>, floorId: string): boolean {
    return app.floorId === floorId || app.global === true;
  }

  /** The app as it is on the floor: with the mark of what its last state command printed there. */
  onFloor(app: AppView, floorId: string): AppView {
    if (floorId === app.floorId) return app;
    const { stateMark: _mark, ...rest } = app;
    const stateMark = app.stateMarks?.[floorId];
    return stateMark === undefined ? rest : { ...rest, stateMark };
  }

  /** The floor an app is used on from the floor the user is on: that floor when the app is there, else its own. */
  floorFor(app: Pick<AppView, 'floorId' | 'global'>, currentFloorId: string | undefined): string {
    return currentFloorId !== undefined && this.availableOn(app, currentFloorId)
      ? currentFloorId
      : app.floorId;
  }

  /** A floor's apps, its own and the global ones, as they are on it, by title. */
  appsOn(snapshot: Pick<OfficeSnapshot, 'apps'>, floorId: string): readonly AppView[] {
    return snapshot.apps
      .filter((app) => this.availableOn(app, floorId))
      .map((app) => this.onFloor(app, floorId));
  }

  /** The apps hung on a floor's wall as screens, as they are on it, by title. */
  wallAppsOn(snapshot: Pick<OfficeSnapshot, 'apps'>, floorId: string): readonly AppView[] {
    return this.appsOn(snapshot, floorId).filter(
      (app) => app.wallFloors?.includes(floorId) === true,
    );
  }

  /** Whether a floor's wall holds as many screens as it can. */
  wallFull(snapshot: Pick<OfficeSnapshot, 'apps'>, floorId: string): boolean {
    return this.wallAppsOn(snapshot, floorId).length >= MAX_WALL_SCREENS;
  }

  /** An app's status on the wall: a command running, its last run failed, it ran or has a state, or nothing yet. */
  wallStatus(app: Pick<AppView, 'running' | 'runs' | 'stateMark'>): WallStatus {
    if (app.running.length > 0) return 'running';
    const last = app.runs.at(-1);
    if (last) return last.ok ? 'ok' : 'failed';
    return app.stateMark ? 'ok' : 'idle';
  }

  /** The floors an app can be copied to: every other floor without an app of its name. */
  copyTargets<F extends { readonly id: string }>(
    snapshot: Pick<OfficeSnapshot, 'apps'> & { readonly floors: readonly F[] },
    app: Pick<AppView, 'id' | 'name' | 'floorId'>,
  ): readonly F[] {
    return snapshot.floors.filter(
      (floor) =>
        floor.id !== app.floorId &&
        !snapshot.apps.some(
          (other) => other.name === app.name && this.availableOn(other, floor.id),
        ),
    );
  }

  /**
   * The apps a floor can copy from other floors: never a global one (it is on the floor already), and none whose name an
   * app on the floor already has.
   */
  copyableTo<F extends { readonly id: string }>(
    snapshot: Pick<OfficeSnapshot, 'apps'> & { readonly floors: readonly F[] },
    floorId: string,
  ): readonly CopyableApp<F>[] {
    return snapshot.apps.flatMap((app) => {
      const floor = snapshot.floors.find((each) => each.id === app.floorId);
      const offered =
        floor !== undefined &&
        app.global !== true &&
        this.copyTargets(snapshot, app).some((target) => target.id === floorId);
      return offered ? [{ app, floor }] : [];
    });
  }

  /**
   * The app commands of a floor an automation's round may run first: switched on, of apps that let automations run them.
   * With `any`, every command of the floor's apps, for naming the one an automation already runs.
   */
  appSteps(
    snapshot: Pick<OfficeSnapshot, 'apps'>,
    floorId: string,
    any = false,
  ): readonly AppStep[] {
    return this.appsOn(snapshot, floorId)
      .filter((app) => any || app.grants.automations)
      .flatMap((app) =>
        app.commands
          .filter((command) => any || app.grants.commands.includes(command.name))
          .map((command) => ({
            key: `${app.id}/${command.name}`,
            label: `${app.title}: ${command.title}`,
          })),
      );
  }

  /**
   * How a run's note reads: the key under `apps.note` and its params, or nothing for a note this console does not know
   * (one an older office kept as plain text).
   */
  noteText(
    note: unknown,
  ): { readonly kind: NoteKey; readonly params: z.infer<typeof runNote> } | undefined {
    const read = runNote.safeParse(note);
    if (!read.success) return undefined;
    const { kind } = read.data;
    return {
      kind: kind === 'notStarted' && read.data.detail !== undefined ? 'notStartedBecause' : kind,
      params: read.data,
    };
  }

  /** The last run of each of an app's commands. */
  lastRun(app: Pick<AppView, 'runs'>, command: string): AppView['runs'][number] | undefined {
    return app.runs.findLast((run) => run.command === command);
  }
}
