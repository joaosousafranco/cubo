import { z } from 'zod';

import type { AppPreview, AppView, OfficeSnapshot } from '#shared/contract/OfficeSnapshot';
import { type AppGrants, MAX_WALL_SCREENS } from '#shared/kernel/Apps';

export { MAX_WALL_SCREENS } from '#shared/kernel/Apps';

export { PAGE_POLICY, pageDocument } from '#shared/kernel/PageDocument';

/** The message a page gets with the app's state, and the one it sends to run a command. */
export const STATE_MESSAGE = 'cubo:state';
export const RUN_MESSAGE = 'cubo:run';

const preview = z.object({
  name: z.string(),
  title: z.string(),
  description: z.string(),
  page: z.string().optional(),
  lead: z.string().optional(),
  instructions: z.string(),
  commands: z.array(z.object({ name: z.string(), title: z.string(), run: z.string(), state: z.boolean() })),
});

/** What `apps.inspect` answers, when it reads as one. */
export function readAppPreview(value: unknown): AppPreview | undefined {
  const parsed = preview.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/** What `apps.page` answers, when it is a page. */
export function readPage(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/** What `apps.state` answers: the app's whole state on the floor, or undefined when it has none. */
export function readState(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/** What a page asks for: the name of a command to run. */
export function readRunRequest(value: unknown): string | undefined {
  const parsed = z.object({ type: z.literal(RUN_MESSAGE), command: z.string().min(1) }).safeParse(value);
  return parsed.success ? parsed.data.command : undefined;
}

/** The grants the install screen starts from: the page, the lead and every command on; people and automations off. */
export function defaultGrants(app: Pick<AppPreview, 'commands'>): AppGrants {
  return {
    page: true,
    lead: true,
    tools: false,
    automations: false,
    commands: app.commands.map((command) => command.name),
  };
}

/** Whether the app is on the floor: its own floor, or any floor when it is global. */
export function availableOn(app: Pick<AppView, 'floorId' | 'global'>, floorId: string): boolean {
  return app.floorId === floorId || app.global === true;
}

/** The app as it is on the floor: with the mark of what its last state command printed there. */
export function onFloor(app: AppView, floorId: string): AppView {
  if (floorId === app.floorId) return app;
  const { stateMark: _mark, ...rest } = app;
  const stateMark = app.stateMarks?.[floorId];
  return stateMark === undefined ? rest : { ...rest, stateMark };
}

/** The floor an app is used on from the floor the user is on: that floor when the app is there, else its own. */
export function floorFor(app: Pick<AppView, 'floorId' | 'global'>, currentFloorId: string | undefined): string {
  return currentFloorId !== undefined && availableOn(app, currentFloorId) ? currentFloorId : app.floorId;
}

/** A floor's apps, its own and the global ones, as they are on it, by title. */
export function appsOn(snapshot: Pick<OfficeSnapshot, 'apps'>, floorId: string): readonly AppView[] {
  return snapshot.apps.filter((app) => availableOn(app, floorId)).map((app) => onFloor(app, floorId));
}

/** The apps hung on a floor's wall as screens, as they are on it, by title. */
export function wallAppsOn(snapshot: Pick<OfficeSnapshot, 'apps'>, floorId: string): readonly AppView[] {
  return appsOn(snapshot, floorId).filter((app) => app.wallFloors?.includes(floorId) === true);
}

/** Whether a floor's wall holds as many screens as it can. */
export function wallFull(snapshot: Pick<OfficeSnapshot, 'apps'>, floorId: string): boolean {
  return wallAppsOn(snapshot, floorId).length >= MAX_WALL_SCREENS;
}

/** How an app's screen on the wall reads at a glance. */
export type WallStatus = 'running' | 'failed' | 'ok' | 'idle';

/** An app's status on the wall: a command running, its last run failed, it ran or has a state, or nothing yet. */
export function wallStatus(app: Pick<AppView, 'running' | 'runs' | 'stateMark'>): WallStatus {
  if (app.running.length > 0) return 'running';
  const last = app.runs.at(-1);
  if (last) return last.ok ? 'ok' : 'failed';
  return app.stateMark ? 'ok' : 'idle';
}

/** The floors an app can be copied to: every other floor without an app of its name. */
export function copyTargets<F extends { readonly id: string }>(
  snapshot: Pick<OfficeSnapshot, 'apps'> & { readonly floors: readonly F[] },
  app: Pick<AppView, 'id' | 'name' | 'floorId'>,
): readonly F[] {
  return snapshot.floors.filter(
    (floor) =>
      floor.id !== app.floorId &&
      !snapshot.apps.some((other) => other.name === app.name && availableOn(other, floor.id)),
  );
}

/** An app of another floor that can be copied onto a floor, with the floor it is on. */
export type CopyableApp<F> = { readonly app: AppView; readonly floor: F };

/**
 * The apps a floor can copy from other floors: never a global one (it is on the floor already), and none whose name an
 * app on the floor already has.
 */
export function copyableTo<F extends { readonly id: string }>(
  snapshot: Pick<OfficeSnapshot, 'apps'> & { readonly floors: readonly F[] },
  floorId: string,
): readonly CopyableApp<F>[] {
  return snapshot.apps.flatMap((app) => {
    const floor = snapshot.floors.find((each) => each.id === app.floorId);
    const offered =
      floor !== undefined && app.global !== true && copyTargets(snapshot, app).some((target) => target.id === floorId);
    return offered ? [{ app, floor }] : [];
  });
}

/** An app command an automation may run first: its key ("appId/command") and how it reads ("App: Command"). */
export type AppStep = { readonly key: string; readonly label: string };

/**
 * The app commands of a floor an automation's round may run first: switched on, of apps that let automations run them.
 * With `any`, every command of the floor's apps, for naming the one an automation already runs.
 */
export function appSteps(snapshot: Pick<OfficeSnapshot, 'apps'>, floorId: string, any = false): readonly AppStep[] {
  return appsOn(snapshot, floorId)
    .filter((app) => any || app.grants.automations)
    .flatMap((app) =>
      app.commands
        .filter((command) => any || app.grants.commands.includes(command.name))
        .map((command) => ({ key: `${app.id}/${command.name}`, label: `${app.title}: ${command.title}` })),
    );
}

/** The last run of each of an app's commands. */
export function lastRun(app: Pick<AppView, 'runs'>, command: string): AppView['runs'][number] | undefined {
  return app.runs.findLast((run) => run.command === command);
}
