// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Autonomy } from '@cubo/contract/kernel/Autonomy';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FolderAccess } from '@cubo/contract/kernel/FolderAccess';
import type {
  InterviewAnswer,
  InterviewReading,
  StarterTeam,
} from '@cubo/contract/kernel/Interview';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PlainTexts } from '@cubo/contract/kernel/PlainTexts';
import { Fail, type Failure, isFailure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { forwardRef, Inject, Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesRepository } from '../../../repositories/agent-types-repository/AgentTypesRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
import { FileNotReadableFailure } from '../../models/FileNotReadableFailure';
import type { Floor } from '../../models/Floor';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Interview, SURVEY_FILES } from '../../models/Interview';
import { InvalidSpecFailure } from '../../models/InvalidSpecFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PlaybookRules } from '../../models/PlaybookRules';
import type { StorageFailure } from '../../models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, FolderInspector } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { WorkspaceFiles } from '../../ports/WorkspaceFiles';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsService } from '../floors-service/FloorsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { NotebookService } from '../notebook-service/NotebookService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeOracle, type OracleAskFailure } from '../office-oracle/OfficeOracle';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PlaybookLibrary } from '../playbook-library/PlaybookLibrary';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SettingsService } from '../settings-service/SettingsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SpecService } from '../spec-service/SpecService';
import { StaffService } from '../staff-service/StaffService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskRepeats } from '../task-repeats/TaskRepeats';
import { TasksService } from '../tasks-service/TasksService';

type AskFailure = FloorNotFoundFailure | StorageFailure | OracleAskFailure;

/** The floor as the interview set it up: its first task, when it proposed one. */
export type FloorSetUp = { readonly taskId?: string };

/**
 * A new floor's onboarding interview. The office reads the folder and says what it found with a few questions; from
 * the answers it proposes a starter team; the user sets the floor up from it, edited or not, or skips it.
 */
@Injectable()
export class FloorInterview {
  constructor(
    private readonly floors: FloorsRepository,
    private readonly files: WorkspaceFiles,
    private readonly agentTypes: AgentTypesRepository,
    private readonly oracle: OfficeOracle,
    /** Knows the system the office runs on, whose fix the interview tells for a file it may not read. */
    private readonly folders: FolderInspector,
    private readonly floorsService: FloorsService,
    @Inject(forwardRef(() => StaffService)) private readonly staffService: StaffService,
    @Inject(forwardRef(() => TasksService)) private readonly tasks: TasksService,
    private readonly repeats: TaskRepeats,
    private readonly notebook: NotebookService,
    /** Where the interview's first draft of the floor's spec waits for the user to keep it. */
    private readonly spec: SpecService,
    private readonly playbooks: PlaybookLibrary,
    /** The office's own run mode, which the proposed dial starts from. */
    private readonly settings: SettingsService,
    private readonly events: OfficeEvents,
    private readonly clock: Clock,
    private readonly interview: Interview,
    private readonly playbookRules: PlaybookRules,
    private readonly folderAccess: FolderAccess,
    private readonly autonomy: Autonomy,
    private readonly texts: PlainTexts,
  ) {}

  /**
   * Reads what it can in the floor's folder: what it found, the files it read and its questions, and the files it went
   * on without because the person's account may not read them, with the fix.
   */
  async read(floorId: string, signal?: AbortSignal): Promise<Result<InterviewReading, AskFailure>> {
    const [floor, failure] = await this.floor(floorId);
    if (failure) return Fail(failure);
    const [listed] = await this.files.find(floor.path, [], SURVEY_FILES);
    const paths = listed?.paths ?? [];
    const read: { path: string; text: string }[] = [];
    const skipped: string[] = [];
    for (const path of this.interview.filesToRead(paths)) {
      const [content, readFailure] = await this.files.read(floor.path, path);
      if (readFailure instanceof FileNotReadableFailure)
        skipped.push(await this.onDisk(floor.path, path));
      if (content?.kind === 'text' && content.text.trim()) read.push({ path, text: content.text });
    }
    const instruction = this.interview.readingInstruction({
      floorName: floor.name,
      survey: this.interview.surveyOf(paths, listed?.truncated ?? false),
      files: read,
    });
    const [answer, oracleFailure] = await this.oracle.ask({
      kind: 'interview',
      floorId: floor.id,
      instruction,
      ...(signal ? { signal } : {}),
    });
    if (oracleFailure) return Fail(oracleFailure);
    const [reading, parseFailure] = this.interview.parseReading(
      answer,
      read.map((file) => file.path),
    );
    if (parseFailure) return Fail(parseFailure);
    if (skipped.length === 0) return Ok(reading);
    return Ok({
      ...reading,
      skipped: this.folderAccess.folderAccessQuestion(floor.path, skipped, this.folders.system),
    });
  }

  /**
   * Where a file the account may not read is on disk: its real place, links followed, which is what a fix must give
   * access to; a file just read was found inside the folder, so its real place is known.
   */
  private async onDisk(folder: string, path: string): Promise<string> {
    const [real] = await this.files.resolve(folder, path);
    return this.folderAccess.pathOnDisk(folder, real ?? path);
  }

  /** Proposes a starter team from what the office found and what the user answered. */
  async propose(
    floorId: string,
    found: string,
    answers: readonly InterviewAnswer[],
    signal?: AbortSignal,
  ): Promise<Result<StarterTeam, AskFailure>> {
    const [floor, failure] = await this.floor(floorId);
    if (failure) return Fail(failure);
    const [all, typesFailure] = await this.agentTypes.list();
    if (typesFailure) return Fail(typesFailure);
    const types = all.filter((type) => !type.temporary && !type.hidden && !type.proposal);
    const playbooks = this.playbooks
      .list()
      .filter((playbook) => this.playbookRules.fitsFloor(playbook, floor));
    const officePreset = this.interview.interviewPresetOf(this.settings.current().defaultRunMode);
    const instruction = this.interview.proposalInstruction({
      floorName: floor.name,
      found,
      answers,
      types,
      playbooks,
      officePreset,
    });
    const [answer, oracleFailure] = await this.oracle.ask({
      kind: 'interview',
      floorId: floor.id,
      instruction,
      ...(signal ? { signal } : {}),
    });
    if (oracleFailure) return Fail(oracleFailure);
    return this.interview.parseProposal(answer, types, playbooks, officePreset);
  }

  /**
   * Sets the floor up as the team says: a department for each name, its people, the dial, then the notebook's first
   * entries, the first spec's capabilities as proposals that wait for the user (one the floor refuses is left out), the
   * loop and the first task. The interview is done once the team sits; a loop or task that fails to start leaves the
   * team in place.
   */
  async setUp(
    floorId: string,
    team: StarterTeam,
    found?: string,
  ): Promise<Result<FloorSetUp, Failure>> {
    const [floor, failure] = await this.floor(floorId);
    if (failure) return Fail(failure);
    let current = floor;
    for (const hire of team.hires) {
      const department = this.departmentNamed(current, hire.department);
      if (!department) {
        const [added, addFailure] = await this.floorsService.addDepartment(floorId, {
          name: hire.department,
          defaultAgentTypeId: hire.agentTypeId,
        });
        if (addFailure) return Fail(addFailure);
        current = added;
      }
      const [, hireFailure] = await this.staffService.hire({
        floorId,
        departmentId: this.departmentNamed(current, hire.department)!.id,
        agentTypeId: hire.agentTypeId,
      });
      if (hireFailure) return Fail(hireFailure);
    }
    const [dialed, dialFailure] = await this.floorsService.setAutonomy(floorId, {
      preset: team.autonomy.preset,
      planFirst:
        floor.autonomy?.planFirst ??
        this.autonomy.autonomyOfRunMode(this.settings.current().defaultRunMode).planFirst,
    });
    if (dialFailure) return Fail(dialFailure);
    const [, doneFailure] = await this.finish(dialed, 'accepted', found);
    if (doneFailure) return Fail(doneFailure);
    for (const note of team.notes ?? []) {
      const [, noteFailure] = await this.notebook.add(floorId, note, { kind: 'interview' });
      if (noteFailure) return Fail(noteFailure);
    }
    for (const draft of this.interview.specDraftsOf(team.spec ?? [])) {
      const [, specFailure] = await this.spec.propose(floorId, draft, { kind: 'interview' });
      // A capability the floor refuses (its name taken, a part not valid) is left out: the rest still sets up.
      if (isFailure(InvalidSpecFailure)(specFailure)) continue;
      if (specFailure) return Fail(specFailure);
    }
    // An agent wrote it: it is kept and run without what would not show, and with nothing left there is no loop.
    const instruction = this.texts.clean(team.loop?.instruction ?? '');
    if (team.loop && instruction) {
      const [looping, loopFailure] = await this.tasks.create({
        floorId,
        prompt: instruction,
        target: { kind: 'auto' },
      });
      if (loopFailure) return Fail(loopFailure);
      const [, scheduleFailure] = this.repeats.schedule(looping.task.id, {
        instruction,
        everySeconds: team.loop.everyMinutes * 60,
      });
      if (scheduleFailure) return Fail(scheduleFailure);
    }
    if (!team.firstTask) return Ok({});
    const [started, taskFailure] = await this.tasks.create({
      floorId,
      prompt: team.firstTask.prompt,
      target: { kind: 'auto' },
      ...(team.firstTask.playbookId ? { playbookId: team.firstTask.playbookId } : {}),
    });
    return taskFailure ? Fail(taskFailure) : Ok({ taskId: started.task.id });
  }

  /** Leaves the floor empty, as the user chose; what the office found, if it read the folder, stays with the floor. */
  async skip(
    floorId: string,
    found?: string,
  ): Promise<Result<Floor, FloorNotFoundFailure | StorageFailure>> {
    const [floor, failure] = await this.floor(floorId);
    if (failure) return Fail(failure);
    return this.finish(floor, 'skipped', found);
  }

  private async finish(
    floor: Floor,
    outcome: 'accepted' | 'skipped',
    found: string | undefined,
  ): Promise<Result<Floor, StorageFailure>> {
    const done: Floor = {
      ...floor,
      interview: {
        state: 'done',
        at: this.clock.now(),
        outcome,
        ...(found?.trim() ? { found: found.trim() } : {}),
      },
    };
    const [, failure] = await this.floors.save(done);
    if (failure) return Fail(failure);
    this.events.publish({ type: 'office.changed' });
    return Ok(done);
  }

  private async floor(
    floorId: string,
  ): Promise<Result<Floor, FloorNotFoundFailure | StorageFailure>> {
    const [floor, failure] = await this.floors.get(floorId);
    if (failure) return Fail(failure);
    return floor ? Ok(floor) : Fail(new FloorNotFoundFailure(floorId));
  }

  private departmentNamed(floor: Floor, name: string) {
    const wanted = name.trim().toLowerCase();
    return floor.departments.find((department) => department.name.toLowerCase() === wanted);
  }
}
