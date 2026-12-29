import {
  type AppGrants,
  type AppRun,
  type AppRunNote,
  type AppRunner,
  MAX_WALL_SCREENS,
} from '@cubo/contract/kernel/Apps';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { WrittenOutTexts } from '@cubo/contract/kernel/WrittenOutTexts';
import { Fail, type Failure, isFailure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../../app/office-data-folder/OfficeDataFolder';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesRepository } from '../../../repositories/agent-types-repository/AgentTypesRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AppsRepository } from '../../../repositories/apps-repository/AppsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
import { APP_FILE, type App, type AppManifest, MAX_APP_PAGE, MAX_APP_TEXT } from '../../models/App';
import type { AppFolderFailure } from '../../models/AppFolderFailure';
import { AppNotFoundFailure } from '../../models/AppNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AppRules } from '../../models/AppRules';
import { CheckFailure } from '../../models/CheckFailure';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import { InvalidAppFailure } from '../../models/InvalidAppFailure';
import type { StorageFailure } from '../../models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AppCommands } from '../../ports/AppCommands';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AppFolders } from '../../ports/AppFolders';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, IdGenerator } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RulesService } from '../rules-service/RulesService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TasksService } from '../tasks-service/TasksService';

/** The longest an app's command may run. */
export const APP_COMMAND_TIMEOUT_MS = 120_000;

type Read = Result<
  AppManifest & { readonly pageHtml?: string },
  InvalidAppFailure | AppFolderFailure | StorageFailure
>;

type Found = Result<App, AppNotFoundFailure>;

type RefusedPageRun = { readonly line: string; readonly run: AppRun; readonly saving: boolean };

type Installed = Result<
  App,
  InvalidAppFailure | AppFolderFailure | FloorNotFoundFailure | StorageFailure
>;

/**
 * The apps on the floors, each made by an agent from the user's description or installed from a folder. Each runs the project's own shell commands in its floor's folder, with no model, keeps
 * what a state command printed as its live state, and hands what needs judgment to its lead. It does only what the user
 * switched on.
 */
@Injectable()
export class AppsService {
  private readonly apps = new Map<string, App>();
  private readonly running = new Set<string>();
  /**
   * The last run refused to each page's ask, by floor, app and command, as the app keeps it, with the command line that
   * was refused: while the app still keeps it, a repeat of it is dropped.
   */
  private readonly refusedPageRuns = new Map<string, RefusedPageRun>();
  /** The wall changes, one after another, so two apps pinned at once cannot both take the last screen. */
  private walls: Promise<unknown> = Promise.resolve();
  /** The user's apps folder: where a global app an agent makes is written, outside any project. */
  private readonly appsHome: string;

  constructor(
    private readonly repository: AppsRepository,
    private readonly folders: AppFolders,
    private readonly floors: FloorsRepository,
    private readonly agentTypes: AgentTypesRepository,
    /** An app's commands print without a limit, so all they print reaches the app. */
    private readonly commands: AppCommands,
    private readonly tasks: TasksService,
    private readonly events: OfficeEvents,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
    dataFolder: OfficeDataFolder,
    private readonly appRules: AppRules,
    private readonly rules: RulesService,
    private readonly written: WrittenOutTexts,
  ) {
    this.appsHome = dataFolder.globalPath('apps');
  }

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
    return [...this.running]
      .filter((key) => key.startsWith(`${appId}:`))
      .map((key) => key.slice(appId.length + 1));
  }

  /** What an app's folder offers, before it is installed: what the install screen asks the user to grant. */
  async inspect(folder: string): Promise<Read> {
    const [text, unread] = await this.folders.read(folder, APP_FILE, MAX_APP_TEXT);
    if (unread) return Fail(unread);
    const [types, typesFailure] = await this.agentTypes.list();
    if (typesFailure) return Fail(typesFailure);
    const [manifest, invalid] = this.appRules.parseApp(
      text,
      types
        .filter((type) => !type.temporary && !type.hidden && !type.proposal)
        .map((type) => type.id),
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
  ): Promise<
    Result<{ readonly taskId: string }, InvalidAppFailure | FloorNotFoundFailure | Failure>
  > {
    const [floor, floorFailure] = await this.floors.get(floorId);
    if (floorFailure) return Fail(floorFailure);
    if (!floor) return Fail(new FloorNotFoundFailure(floorId));
    if (!request.trim()) return Fail(new InvalidAppFailure('Say what the app should do.'));
    const [started, failure] = await this.tasks.create({
      floorId,
      prompt: this.appRules.buildBrief(
        request.trim(),
        global ? { global, folder: this.appsHome } : { global },
      ),
      target: { kind: 'auto' },
      maySplit: false,
    });
    if (failure) return Fail(failure);
    return Ok({ taskId: started.task.id });
  }

  /** Starts the work of changing an app as the user asks, as a task on the app's own floor that edits its folder. */
  async change(
    appId: string,
    request: string,
  ): Promise<
    Result<{ readonly taskId: string }, AppNotFoundFailure | InvalidAppFailure | Failure>
  > {
    const [app, missing] = this.find(appId);
    if (missing) return Fail(missing);
    if (!request.trim()) return Fail(new InvalidAppFailure('Say what should change.'));
    const [started, failure] = await this.tasks.create({
      floorId: app.floorId,
      prompt: this.appRules.buildChangeBrief(app, request.trim()),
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
  async install(
    floorId: string,
    folder: string,
    grants: AppGrants,
    global = false,
  ): Promise<Installed> {
    const [floor, floorFailure] = await this.floors.get(floorId);
    if (floorFailure) return Fail(floorFailure);
    if (!floor) return Fail(new FloorNotFoundFailure(floorId));
    const [read, unread] = await this.inspect(folder);
    if (unread) return Fail(unread);
    if (global && this.list().some((app) => app.name === read.name)) {
      return Fail(
        new InvalidAppFailure(
          `A floor has an app called ${read.name}; it cannot be on every floor.`,
        ),
      );
    }
    if (this.taken(read.name, floorId)) {
      return Fail(new InvalidAppFailure(`${floor.name} already has an app called ${read.name}.`));
    }
    const now = this.clock.now();
    return this.keep({
      ...read,
      id: this.ids.newId('app'),
      floorId,
      ...(global ? { global } : {}),
      folder,
      grants: this.appRules.grantsFor(read, grants),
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
    const own = this.list().find(
      (app) => app.name === read.name && this.appRules.availableOn(app, floorId),
    );
    if (!own) return this.install(floorId, folder, this.appRules.madeGrants(read), global);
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
  ): Promise<
    Result<App, AppNotFoundFailure | InvalidAppFailure | AppFolderFailure | StorageFailure>
  > {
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
  ): Promise<
    Result<App, AppNotFoundFailure | InvalidAppFailure | FloorNotFoundFailure | StorageFailure>
  > {
    const [app, missing] = this.find(appId);
    if (missing) return Fail(missing);
    const [floor, floorFailure] = await this.floors.get(floorId);
    if (floorFailure) return Fail(floorFailure);
    if (!floor) return Fail(new FloorNotFoundFailure(floorId));
    if (this.taken(app.name, floorId)) {
      return Fail(new InvalidAppFailure(`${floor.name} already has an app called ${app.name}.`));
    }
    return this.keep(this.appRules.copyOf(app, this.ids.newId('app'), floorId, this.clock.now()));
  }

  /** What the user lets the app do now. */
  async grant(
    appId: string,
    grants: AppGrants,
  ): Promise<Result<App, AppNotFoundFailure | StorageFailure>> {
    const [app, missing] = this.find(appId);
    if (missing) return Fail(missing);
    return this.keep({
      ...app,
      grants: this.appRules.grantsFor(app, grants),
      updatedAt: this.clock.now(),
    });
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
      return Fail(
        new InvalidAppFailure(`${this.written.quotable(app.title)} may not show its page.`),
      );
    }
    return Ok(app.pageHtml);
  }

  /** What the app's last state command printed on the floor, or null when none has: its page reads it on its own. */
  state(
    appId: string,
    floorId: string,
  ): Result<string | null, AppNotFoundFailure | InvalidAppFailure> {
    const [app, missing] = this.find(appId);
    if (missing) return Fail(missing);
    if (!this.appRules.availableOn(app, floorId))
      return Fail(
        new InvalidAppFailure(`${this.written.quotable(app.title)} is not on that floor.`),
      );
    return Ok(this.appRules.stateOn(app, floorId) ?? null);
  }

  /**
   * Runs one of the app's commands in its floor's folder, with no model: by the user, by the app's page, by a person's
   * tool or by an automation, each only as far as the user let it. What a state command printed becomes the app's state. A
   * page's `input` reaches the command only as the env var `CUBO_INPUT`. When a command that starts its lead succeeds and
   * prints something, a task for its lead starts with what it printed, if the user lets the app hand work to its lead; the
   * run notes whether it started and why not. A command you did not run yourself, one your app's page asked for without
   * your click included, starts only if its line does not name the office's own address and no limit of the floor, or of
   * the agent type that asks, denies it as the limits are now; one that may not start is a run that failed, saying why. A
   * page asking again for a refusal the app still keeps (same command line, same reason) gets that run back and nothing
   * is recorded, so a page cannot push the other runs out with refusals.
   */
  async run(
    appId: string,
    commandName: string,
    by: AppRunner,
    on?: string,
    input?: string,
    agentTypeId = '',
  ): Promise<
    Result<AppRun, AppNotFoundFailure | InvalidAppFailure | FloorNotFoundFailure | StorageFailure>
  > {
    const [app, missing] = this.find(appId);
    if (missing) return Fail(missing);
    const floorId = on ?? app.floorId;
    if (!this.appRules.availableOn(app, floorId))
      return Fail(
        new InvalidAppFailure(`${this.written.quotable(app.title)} is not on that floor.`),
      );
    const command = app.commands.find((each) => each.name === commandName);
    if (!command)
      return Fail(
        new InvalidAppFailure(
          `${this.written.quotable(app.title)} has no command ${this.written.quotable(commandName)}.`,
        ),
      );
    const badInput = this.appRules.inputProblem(input);
    if (badInput !== undefined) return Fail(new InvalidAppFailure(badInput));
    if (!app.grants.commands.includes(command.name)) {
      return Fail(
        new InvalidAppFailure(
          `${this.written.quotable(command.title)} of ${this.written.quotable(app.title)} is switched off.`,
        ),
      );
    }
    if (by === 'tool' && !app.grants.tools) {
      return Fail(
        new InvalidAppFailure(`People may not run ${this.written.quotable(app.title)}'s commands.`),
      );
    }
    if (by === 'automation' && !app.grants.automations) {
      return Fail(
        new InvalidAppFailure(
          `Automations may not run ${this.written.quotable(app.title)}'s commands.`,
        ),
      );
    }
    const key = `${app.id}:${command.name}`;
    if (this.running.has(key))
      return Fail(
        new InvalidAppFailure(`${this.written.quotable(command.title)} is running already.`),
      );
    const [floor, floorFailure] = await this.floors.get(floorId);
    if (floorFailure) return Fail(floorFailure);
    if (!floor) return Fail(new FloorNotFoundFailure(floorId));
    const refusal =
      by === 'you' ? undefined : this.rules.lineRefusal({ floorId, agentTypeId }, command.run);
    const pageKey = `${floorId}:${key}`;
    if (by === 'page' && refusal) {
      const earlier = this.keptRefusal(app, pageKey, command.run, refusal.explanation);
      if (earlier) return Ok(earlier);
    }
    this.running.add(key);
    this.events.publish({ type: 'office.changed' });
    const [printed, failed] = refusal
      ? this.refused(key, refusal.explanation)
      : await this.runCommand(key, command.run, floor.path, input);
    const note = command.lead && !failed ? await this.handOff(app.id, printed, floorId) : undefined;
    const run: AppRun = {
      command: command.name,
      at: this.clock.now(),
      by,
      ok: !failed,
      output: failed ? failed.message : printed,
      ...(note === undefined ? {} : { note }),
      ...(refusal ? { refused: refusal.refusal } : {}),
    };
    // The app may have been removed or changed while the command ran.
    const latest = this.apps.get(app.id);
    if (!latest) {
      this.events.publish({ type: 'office.changed' });
      return Ok(run);
    }
    const next = this.appRules.withRun(latest, command, run, failed ? undefined : printed, floorId);
    // Remembered before anything is awaited, so a page's next ask finds it.
    const refused =
      by === 'page' && refusal ? { line: command.run, run: next.runs.at(-1)! } : undefined;
    if (refused) this.refusedPageRuns.set(pageKey, { ...refused, saving: true });
    const [, saveFailure] = await this.keep(next);
    if (saveFailure) {
      this.refusedPageRuns.delete(pageKey);
      return Fail(saveFailure);
    }
    if (refused) this.refusedPageRuns.set(pageKey, { ...refused, saving: false });
    return Ok(run);
  }

  /** The same refusal of the page's run, the line and the reason alike, if the app still keeps it. */
  private keptRefusal(app: App, pageKey: string, line: string, why: string): AppRun | undefined {
    const last = this.refusedPageRuns.get(pageKey);
    if (last?.line !== line || last.run.output !== why) return undefined;
    // Until its save answers, the app does not hold it yet.
    return last.saving || app.runs.includes(last.run) ? last.run : undefined;
  }

  /** A run the office refused: nothing started, so it is no longer running. */
  private refused(key: string, why: string): Result<string, CheckFailure> {
    this.running.delete(key);
    return Fail(new CheckFailure(why));
  }

  /**
   * Runs the command in the folder; however it ends, even when its process cannot start (a NUL in its environment), it
   * is no longer running, and a run that could not start is one that failed.
   */
  private async runCommand(
    key: string,
    run: string,
    cwd: string,
    input: string | undefined,
  ): Promise<Result<string, CheckFailure>> {
    try {
      return await this.commands.run(run, cwd, APP_COMMAND_TIMEOUT_MS, input);
    } catch {
      return Fail(new CheckFailure('The command could not start.'));
    } finally {
      this.running.delete(key);
    }
  }

  /**
   * What an automation's round on a floor looks at: what the app's command printed, or why it did not succeed, and what
   * came of handing it to its lead.
   */
  async step(
    appId: string,
    commandName: string,
    floorId?: string,
    input?: string,
    agentTypeId?: string,
  ): Promise<Result<string, Failure>> {
    const [run, failure] = await this.run(
      appId,
      commandName,
      'automation',
      floorId,
      input,
      agentTypeId,
    );
    if (failure) return Fail(failure);
    const looked = run.ok ? run.output : `The command did not succeed:\n${run.output}`;
    return Ok(run.note ? `${looked}\n\n${this.appRules.noteText(run.note)}` : looked);
  }

  /** Whether an automation on a floor may run the command: the app is there, has it, and lets automations run it. */
  steppable(appId: string, commandName: string, floorId?: string): boolean {
    const app = this.apps.get(appId);
    return (
      app?.grants.automations === true &&
      app.grants.commands.includes(commandName) &&
      this.appRules.availableOn(app, floorId ?? app.floorId)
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
  ): Promise<
    Result<{ readonly taskId: string }, AppNotFoundFailure | InvalidAppFailure | Failure>
  > {
    const [app, missing] = this.find(appId);
    if (missing) return Fail(missing);
    const floorId = on ?? app.floorId;
    if (!this.appRules.availableOn(app, floorId))
      return Fail(
        new InvalidAppFailure(`${this.written.quotable(app.title)} is not on that floor.`),
      );
    if (!app.lead || !app.grants.lead)
      return Fail(new InvalidAppFailure(`${this.written.quotable(app.title)} has no lead to ask.`));
    if (!request.trim()) return Fail(new InvalidAppFailure('Say what the lead should do.'));
    return this.startLead(app, request.trim(), floorId, app.lead);
  }

  /** A task on the floor for a person of the lead's agent type, who reads the app first. */
  private async startLead(
    app: App,
    request: string,
    floorId: string,
    agentTypeId: string,
  ): Promise<Result<{ readonly taskId: string }, Failure>> {
    const [started, failure] = await this.tasks.create({
      floorId,
      prompt: this.appRules.leadBrief(app, request, floorId),
      target: { kind: 'agentType', agentTypeId },
      maySplit: false,
      startedByApp: app.id,
    });
    if (failure) return Fail(failure);
    return Ok({ taskId: started.task.id });
  }

  /**
   * Hands what a command that starts its lead printed to a lead, as the app is now: what came of it, for its run. The
   * lead is the agent type a first `Lead: <type>` line names, which must be the app's own lead or one of its leads and
   * still one of the office's, or else the app's own.
   * Either way the user must have let the app hand work to its lead, which an app without its own lead cannot be.
   */
  private async handOff(appId: string, printed: string, floorId: string): Promise<AppRunNote> {
    const app = this.apps.get(appId);
    if (!app) return { kind: 'appRemoved' };
    const { request, agentTypeId } = this.appRules.leadRequest(printed);
    if (!request) return { kind: 'nothingPrinted' };
    if (!app.lead) return { kind: 'noLead', app: app.title };
    if (!app.grants.lead) return { kind: 'leadOff', app: app.title };
    if (agentTypeId !== undefined && !this.appRules.mayLead(app, agentTypeId))
      return { kind: 'leadNotAllowed', app: app.title, agentType: agentTypeId };
    if (agentTypeId !== undefined) {
      const [types, unread] = await this.agentTypes.list();
      if (unread) return { kind: 'agentTypesUnread' };
      if (!types.some((type) => !type.temporary && !type.proposal && type.id === agentTypeId))
        return { kind: 'unknownAgentType', agentType: agentTypeId };
    }
    const [started, failure] = await this.startLead(app, request, floorId, agentTypeId ?? app.lead);
    if (failure) {
      return isFailure(InvalidAppFailure)(failure)
        ? { kind: 'notStarted', detail: failure.message }
        : { kind: 'notStarted' };
    }
    return { kind: 'started', taskId: started.taskId };
  }

  /** The app on every floor, or only on its own floor again; on every floor only when no other app has its name. */
  private async globalize(
    app: App,
    global: boolean,
  ): Promise<Result<App, InvalidAppFailure | StorageFailure>> {
    if (global && this.list().some((other) => other.id !== app.id && other.name === app.name)) {
      return Fail(
        new InvalidAppFailure(
          `Another floor has an app called ${app.name}; it cannot be on every floor.`,
        ),
      );
    }
    return this.keep(this.appRules.withGlobal(app, global, this.clock.now()));
  }

  /** Whether an app on the floor has the name already: one of its own, or a global one. */
  private taken(name: string, floorId: string): boolean {
    return this.list().some((app) => app.name === name && this.appRules.availableOn(app, floorId));
  }

  /** The app as its folder has it now. Its name stays; a command that changed, and a new one, start switched off. */
  private async refresh(
    app: App,
    folder: string,
    read: AppManifest & { readonly pageHtml?: string },
  ): Promise<Result<App, InvalidAppFailure | StorageFailure>> {
    if (read.name !== app.name) {
      return Fail(
        new InvalidAppFailure(
          `Keep the app's name ${app.name}; install it as a new app for another name.`,
        ),
      );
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
      grants: this.appRules.regrant(app, read),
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
    if (!this.appRules.availableOn(app, floorId))
      return Fail(
        new InvalidAppFailure(`${this.written.quotable(app.title)} is not on that floor.`),
      );
    const hung = this.list().filter(
      (each) => each.id !== app.id && this.appRules.onWallOf(each, floorId),
    );
    if (onWall && hung.length >= MAX_WALL_SCREENS) {
      return Fail(
        new InvalidAppFailure(
          `The wall has ${MAX_WALL_SCREENS} screens already: take one down first.`,
        ),
      );
    }
    return this.keep(this.appRules.withWall(app, floorId, onWall, this.clock.now()));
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
