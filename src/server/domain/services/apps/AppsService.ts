import { Fail, type Failure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { type AppGrants, type AppRun, type AppRunner, MAX_WALL_SCREENS } from '#shared/kernel/Apps';

import type { AgentType } from '../../models/agent-type/AgentType';
import {
  APP_FILE,
  type App,
  type AppManifest,
  availableOn,
  buildBrief,
  copyOf,
  grantsFor,
  leadBrief,
  MAX_APP_PAGE,
  MAX_APP_TEXT,
  madeGrants,
  onWallOf,
  parseApp,
  regrant,
  stateOn,
  withGlobal,
  withRun,
  withWall,
} from '../../models/app/App';
import type { AppFolderFailure } from '../../models/app/failures/AppFolderFailure';
import { AppNotFoundFailure } from '../../models/app/failures/AppNotFoundFailure';
import { InvalidAppFailure } from '../../models/app/failures/InvalidAppFailure';
import type { Floor } from '../../models/floor/Floor';
import { FloorNotFoundFailure } from '../../models/floor/failures/FloorNotFoundFailure';
import type { StorageFailure } from '../../models/shared/failures/StorageFailure';
import type { AppFolders } from '../../ports/AppFolders';
import type { CheckCommands } from '../../ports/CheckCommands';
import type { OfficeEvents } from '../../ports/OfficeEvents';
import type { Repository } from '../../ports/Repository';
import type { Clock, IdGenerator } from '../../ports/System';
import type { NewTaskInput, TaskStart } from '../tasks/TasksService';

/** The longest an app's command may run. */
export const APP_COMMAND_TIMEOUT_MS = 120_000;

type Read = Result<AppManifest & { readonly pageHtml?: string }, InvalidAppFailure | AppFolderFailure | StorageFailure>;

type Found = Result<App, AppNotFoundFailure>;

type Installed = Result<App, InvalidAppFailure | AppFolderFailure | FloorNotFoundFailure | StorageFailure>;

/** Starts the work an app's lead does. */
export type AppTaskStarter = { create(input: NewTaskInput): Promise<Result<TaskStart, Failure>> };

/**
 * The apps on the floors, each made by an agent from the user's description or installed from a folder. Each runs the project's own shell commands in its floor's folder, with no model, keeps
 * what a state command printed as its live state, and hands what needs judgment to its lead. It does only what the user
 * switched on.
 */
export class AppsService {
  private readonly apps = new Map<string, App>();
  private readonly running = new Set<string>();
  /** The wall changes, one after another, so two apps pinned at once cannot both take the last screen. */
  private walls: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly repository: Repository<App>,
    private readonly folders: AppFolders,
    private readonly floors: Repository<Floor>,
    private readonly agentTypes: Repository<AgentType>,
    private readonly commands: CheckCommands,
    private readonly tasks: AppTaskStarter,
    private readonly events: OfficeEvents,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
    /** The user's apps folder: where a global app an agent makes is written, outside any project. */
    private readonly appsHome: string,
  ) {}

  async load(): Promise<Result<void, StorageFailure>> {
    const [apps, failure] = await this.repository.list();
    if (failure) return Fail(failure);
    for (const app of apps) this.apps.set(app.id, app);
    return Ok(undefined);
  }

  /** The apps, by title. */
  list(): readonly App[] {
    return [...this.apps.values()].sort((a, b) => a.title.localeCompare(b.title));
  }

  /** The commands of an app that are running now. */
  runningOf(appId: string): readonly string[] {
    return [...this.running].filter((key) => key.startsWith(`${appId}:`)).map((key) => key.slice(appId.length + 1));
  }

  /** What an app's folder offers, before it is installed: what the install screen asks the user to grant. */
  async inspect(folder: string): Promise<Read> {
    const [text, unread] = await this.folders.read(folder, APP_FILE, MAX_APP_TEXT);
    if (unread) return Fail(unread);
    const [types, typesFailure] = await this.agentTypes.list();
    if (typesFailure) return Fail(typesFailure);
    const [manifest, invalid] = parseApp(
      text,
      types.filter((type) => !type.temporary).map((type) => type.id),
    );
    if (invalid) return Fail(invalid);
    if (!manifest.page) return Ok(manifest);
    const [pageHtml, noPage] = await this.folders.read(folder, manifest.page, MAX_APP_PAGE);
    if (noPage) return Fail(noPage);
    return Ok({ ...manifest, pageHtml });
  }

  /**
   * Starts the work of making an app: a task on the floor whose person writes the app the user describes, with the tools
   * they already have, and puts it on the floor with the office tool `apps_install`. A global app is written in the
   * user's apps folder and goes on every floor.
   */
  async create(
    floorId: string,
    request: string,
    global = false,
  ): Promise<Result<{ readonly taskId: string }, InvalidAppFailure | FloorNotFoundFailure | Failure>> {
    const [floor, floorFailure] = await this.floors.get(floorId);
    if (floorFailure) return Fail(floorFailure);
    if (!floor) return Fail(new FloorNotFoundFailure(floorId));
    if (!request.trim()) return Fail(new InvalidAppFailure('Say what the app should do.'));
    const [started, failure] = await this.tasks.create({
      floorId,
      prompt: buildBrief(request.trim(), global ? { global, folder: this.appsHome } : { global }),
      target: { kind: 'auto' },
      maySplit: false,
    });
    if (failure) return Fail(failure);
    return Ok({ taskId: started.task.id });
  }

  /**
   * Installs an app from its folder on a floor, with what the user switched on; a global one on every floor. Its name is
   * free on the floor, or anywhere for a global one.
   */
  async install(floorId: string, folder: string, grants: AppGrants, global = false): Promise<Installed> {
    const [floor, floorFailure] = await this.floors.get(floorId);
    if (floorFailure) return Fail(floorFailure);
    if (!floor) return Fail(new FloorNotFoundFailure(floorId));
    const [read, unread] = await this.inspect(folder);
    if (unread) return Fail(unread);
    if (global && this.list().some((app) => app.name === read.name)) {
      return Fail(new InvalidAppFailure(`A floor has an app called ${read.name}; it cannot be on every floor.`));
    }
    if (this.taken(read.name, floorId)) {
      return Fail(new InvalidAppFailure(`${floor.name} already has an app called ${read.name}.`));
    }
    const now = this.clock.now();
    return this.keep({
      ...read,
      id: this.ids.newId(),
      floorId,
      ...(global ? { global } : {}),
      folder,
      grants: grantsFor(read, grants),
      runs: [],
      installedAt: now,
      updatedAt: now,
    });
  }

  /**
   * Puts the app an agent made on its floor, or on every floor: a new one with its page, its lead and its commands
   * switched on, but not for people's tools or automations; or, when an app on the floor has its name, that app as the
   * folder has it now, made global when asked.
   */
  async put(floorId: string, folder: string, global = false): Promise<Installed> {
    const [read, unread] = await this.inspect(folder);
    if (unread) return Fail(unread);
    const own = this.list().find((app) => app.name === read.name && availableOn(app, floorId));
    if (!own) return this.install(floorId, folder, madeGrants(read), global);
    const [updated, failure] = await this.refresh(own, folder, read);
    if (failure) return Fail(failure);
    return global && !updated.global ? this.globalize(updated, true) : Ok(updated);
  }

  /**
   * Installs an app again from its folder, as it is there now. Its name stays; a command that changed, and a new one, start
   * switched off.
   */
  async reinstall(
    appId: string,
  ): Promise<Result<App, AppNotFoundFailure | InvalidAppFailure | AppFolderFailure | StorageFailure>> {
    const [app, missing] = this.find(appId);
    if (missing) return Fail(missing);
    const [read, unread] = await this.inspect(app.folder);
    if (unread) return Fail(unread);
    return this.refresh(app, app.folder, read);
  }

  /** Makes the app global, on every floor, or only on its own floor again. A global app's name is its own. */
  async setGlobal(
    appId: string,
    global: boolean,
  ): Promise<Result<App, AppNotFoundFailure | InvalidAppFailure | StorageFailure>> {
    const [app, missing] = this.find(appId);
    if (missing) return Fail(missing);
    return this.globalize(app, global);
  }

  /**
   * Hangs the app on the floor's wall as a screen, or takes it down. The app is on the floor, and a wall holds at most
   * {@link MAX_WALL_SCREENS} screens.
   */
  setOnWall(
    appId: string,
    floorId: string,
    onWall: boolean,
  ): Promise<Result<App, AppNotFoundFailure | InvalidAppFailure | StorageFailure>> {
    const turn = this.walls.then(() => this.hang(appId, floorId, onWall));
    this.walls = turn.catch(() => undefined);
    return turn;
  }

  /** Copies the app to another floor, with what it may do; the copy runs there and keeps its own state. */
  async copy(
    appId: string,
    floorId: string,
  ): Promise<Result<App, AppNotFoundFailure | InvalidAppFailure | FloorNotFoundFailure | StorageFailure>> {
    const [app, missing] = this.find(appId);
    if (missing) return Fail(missing);
    const [floor, floorFailure] = await this.floors.get(floorId);
    if (floorFailure) return Fail(floorFailure);
    if (!floor) return Fail(new FloorNotFoundFailure(floorId));
    if (this.taken(app.name, floorId)) {
      return Fail(new InvalidAppFailure(`${floor.name} already has an app called ${app.name}.`));
    }
    return this.keep(copyOf(app, this.ids.newId(), floorId, this.clock.now()));
  }

  /** What the user lets the app do now. */
  async grant(appId: string, grants: AppGrants): Promise<Result<App, AppNotFoundFailure | StorageFailure>> {
    const [app, missing] = this.find(appId);
    if (missing) return Fail(missing);
    return this.keep({ ...app, grants: grantsFor(app, grants), updatedAt: this.clock.now() });
  }

  async remove(appId: string): Promise<Result<void, AppNotFoundFailure | StorageFailure>> {
    const [, missing] = this.find(appId);
    if (missing) return Fail(missing);
    const [, failure] = await this.repository.remove(appId);
    if (failure) return Fail(failure);
    this.apps.delete(appId);
    this.events.publish({ type: 'office.changed' });
    return Ok(undefined);
  }

  /** The app's page, when the user lets it show one. */
  page(appId: string): Result<string, AppNotFoundFailure | InvalidAppFailure> {
    const [app, missing] = this.find(appId);
    if (missing) return Fail(missing);
    if (!app.grants.page || app.pageHtml === undefined) {
      return Fail(new InvalidAppFailure(`${app.title} may not show its page.`));
    }
    return Ok(app.pageHtml);
  }

  /** What the app's last state command printed on the floor, or null when none has: its page reads it on its own. */
  state(appId: string, floorId: string): Result<string | null, AppNotFoundFailure | InvalidAppFailure> {
    const [app, missing] = this.find(appId);
    if (missing) return Fail(missing);
    if (!availableOn(app, floorId)) return Fail(new InvalidAppFailure(`${app.title} is not on that floor.`));
    return Ok(stateOn(app, floorId) ?? null);
  }

  /**
   * Runs one of the app's commands in its floor's folder, with no model: by the user, by a person's tool or by an
   * automation, each only as far as the user let it. What a state command printed becomes the app's state.
   */
  async run(
    appId: string,
    commandName: string,
    by: AppRunner,
    on?: string,
  ): Promise<Result<AppRun, AppNotFoundFailure | InvalidAppFailure | FloorNotFoundFailure | StorageFailure>> {
    const [app, missing] = this.find(appId);
    if (missing) return Fail(missing);
    const floorId = on ?? app.floorId;
    if (!availableOn(app, floorId)) return Fail(new InvalidAppFailure(`${app.title} is not on that floor.`));
    const command = app.commands.find((each) => each.name === commandName);
    if (!command) return Fail(new InvalidAppFailure(`${app.title} has no command ${commandName}.`));
    if (!app.grants.commands.includes(command.name)) {
      return Fail(new InvalidAppFailure(`${command.title} of ${app.title} is switched off.`));
    }
    if (by === 'tool' && !app.grants.tools) {
      return Fail(new InvalidAppFailure(`People may not run ${app.title}'s commands.`));
    }
    if (by === 'automation' && !app.grants.automations) {
      return Fail(new InvalidAppFailure(`Automations may not run ${app.title}'s commands.`));
    }
    const key = `${app.id}:${command.name}`;
    if (this.running.has(key)) return Fail(new InvalidAppFailure(`${command.title} is running already.`));
    const [floor, floorFailure] = await this.floors.get(floorId);
    if (floorFailure) return Fail(floorFailure);
    if (!floor) return Fail(new FloorNotFoundFailure(floorId));
    this.running.add(key);
    this.events.publish({ type: 'office.changed' });
    const [printed, failed] = await this.commands.run(command.run, floor.path, APP_COMMAND_TIMEOUT_MS);
    this.running.delete(key);
    const run: AppRun = {
      command: command.name,
      at: this.clock.now(),
      by,
      ok: !failed,
      output: failed ? failed.message : printed,
    };
    // The app may have been removed or changed while the command ran.
    const latest = this.apps.get(app.id);
    if (!latest) {
      this.events.publish({ type: 'office.changed' });
      return Ok(run);
    }
    const [, saveFailure] = await this.keep(withRun(latest, command, run, failed ? undefined : printed, floorId));
    if (saveFailure) return Fail(saveFailure);
    return Ok(run);
  }

  /** What an automation's round on a floor looks at: what the app's command printed, or why it did not succeed. */
  async step(appId: string, commandName: string, floorId?: string): Promise<Result<string, Failure>> {
    const [run, failure] = await this.run(appId, commandName, 'automation', floorId);
    if (failure) return Fail(failure);
    return Ok(run.ok ? run.output : `The command did not succeed:\n${run.output}`);
  }

  /** Whether an automation on a floor may run the command: the app is there, has it, and lets automations run it. */
  steppable(appId: string, commandName: string, floorId?: string): boolean {
    const app = this.apps.get(appId);
    return (
      app?.grants.automations === true &&
      app.grants.commands.includes(commandName) &&
      availableOn(app, floorId ?? app.floorId)
    );
  }

  /**
   * Hands the user's request to the app's lead: a task on the floor the app is used on, for a person of that type, who
   * reads the app first.
   */
  async ask(
    appId: string,
    request: string,
    on?: string,
  ): Promise<Result<{ readonly taskId: string }, AppNotFoundFailure | InvalidAppFailure | Failure>> {
    const [app, missing] = this.find(appId);
    if (missing) return Fail(missing);
    const floorId = on ?? app.floorId;
    if (!availableOn(app, floorId)) return Fail(new InvalidAppFailure(`${app.title} is not on that floor.`));
    if (!app.lead || !app.grants.lead) return Fail(new InvalidAppFailure(`${app.title} has no lead to ask.`));
    if (!request.trim()) return Fail(new InvalidAppFailure('Say what the lead should do.'));
    const [started, failure] = await this.tasks.create({
      floorId,
      prompt: leadBrief(app, request.trim(), floorId),
      target: { kind: 'agentType', agentTypeId: app.lead },
      maySplit: false,
      startedByApp: app.id,
    });
    if (failure) return Fail(failure);
    return Ok({ taskId: started.task.id });
  }

  /** The app on every floor, or only on its own floor again; on every floor only when no other app has its name. */
  private async globalize(app: App, global: boolean): Promise<Result<App, InvalidAppFailure | StorageFailure>> {
    if (global && this.list().some((other) => other.id !== app.id && other.name === app.name)) {
      return Fail(new InvalidAppFailure(`Another floor has an app called ${app.name}; it cannot be on every floor.`));
    }
    return this.keep(withGlobal(app, global, this.clock.now()));
  }

  /** Whether an app on the floor has the name already: one of its own, or a global one. */
  private taken(name: string, floorId: string): boolean {
    return this.list().some((app) => app.name === name && availableOn(app, floorId));
  }

  /** The app as its folder has it now. Its name stays; a command that changed, and a new one, start switched off. */
  private async refresh(
    app: App,
    folder: string,
    read: AppManifest & { readonly pageHtml?: string },
  ): Promise<Result<App, InvalidAppFailure | StorageFailure>> {
    if (read.name !== app.name) {
      return Fail(new InvalidAppFailure(`Keep the app's name ${app.name}; install it as a new app for another name.`));
    }
    const { id, floorId, runs, installedAt } = app;
    return this.keep({
      ...read,
      id,
      floorId,
      folder,
      runs,
      ...(app.global ? { global: true } : {}),
      ...(app.state === undefined ? {} : { state: app.state }),
      ...(app.states === undefined ? {} : { states: app.states }),
      ...(app.stateAt === undefined ? {} : { stateAt: app.stateAt }),
      ...(app.statesAt === undefined ? {} : { statesAt: app.statesAt }),
      ...(app.wallFloors === undefined ? {} : { wallFloors: app.wallFloors }),
      grants: regrant(app, read),
      installedAt,
      updatedAt: this.clock.now(),
    });
  }

  private async hang(
    appId: string,
    floorId: string,
    onWall: boolean,
  ): Promise<Result<App, AppNotFoundFailure | InvalidAppFailure | StorageFailure>> {
    const [app, missing] = this.find(appId);
    if (missing) return Fail(missing);
    if (!availableOn(app, floorId)) return Fail(new InvalidAppFailure(`${app.title} is not on that floor.`));
    const hung = this.list().filter((each) => each.id !== app.id && onWallOf(each, floorId));
    if (onWall && hung.length >= MAX_WALL_SCREENS) {
      return Fail(new InvalidAppFailure(`The wall has ${MAX_WALL_SCREENS} screens already: take one down first.`));
    }
    return this.keep(withWall(app, floorId, onWall, this.clock.now()));
  }

  private find(appId: string): Found {
    const app = this.apps.get(appId);
    return app ? Ok(app) : Fail(new AppNotFoundFailure(appId));
  }

  private async keep(app: App): Promise<Result<App, StorageFailure>> {
    const [, failure] = await this.repository.save(app);
    if (failure) return Fail(failure);
    this.apps.set(app.id, app);
    this.events.publish({ type: 'office.changed' });
    return Ok(app);
  }
}
