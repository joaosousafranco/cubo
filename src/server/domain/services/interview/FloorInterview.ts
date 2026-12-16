import { Fail, type Failure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { autonomyOfRunMode } from '#shared/kernel/Autonomy';
import { type AccessSystem, folderAccessQuestion, pathOnDisk } from '#shared/kernel/FolderAccess';
import type { InterviewAnswer, InterviewReading, StarterTeam } from '#shared/kernel/Interview';

import type { AgentType } from '../../models/agent-type/AgentType';
import { FileNotReadableFailure } from '../../models/files/failures/FileNotReadableFailure';
import type { Floor } from '../../models/floor/Floor';
import { FloorNotFoundFailure } from '../../models/floor/failures/FloorNotFoundFailure';
import {
  filesToRead,
  interviewPresetOf,
  parseProposal,
  parseReading,
  proposalInstruction,
  readingInstruction,
  SURVEY_FILES,
  surveyOf,
} from '../../models/interview/Interview';
import type { OfficeSettings } from '../../models/office/OfficeSettings';
import { fitsFloor } from '../../models/playbook/Playbook';
import type { StorageFailure } from '../../models/shared/failures/StorageFailure';
import type { OfficeEvents } from '../../ports/OfficeEvents';
import type { Repository } from '../../ports/Repository';
import type { Clock } from '../../ports/System';
import type { WorkspaceFiles } from '../../ports/WorkspaceFiles';
import type { FloorsService } from '../floors/FloorsService';
import type { NotebookService } from '../notebook/NotebookService';
import type { OfficeOracle, OracleAskFailure } from '../oracle/OfficeOracle';
import type { PlaybookLibrary } from '../playbooks/PlaybookLibrary';
import type { TaskRepeats } from '../repeats/TaskRepeats';
import type { StaffService } from '../staff/StaffService';
import type { TasksService } from '../tasks/TasksService';

type AskFailure = FloorNotFoundFailure | StorageFailure | OracleAskFailure;

/** What the interview sets up a floor with: its departments, people, dial, notebook, loop and first task. */
export type InterviewOffice = {
  readonly floors: Pick<FloorsService, 'addDepartment' | 'setAutonomy'>;
  readonly staff: Pick<StaffService, 'hire'>;
  readonly tasks: Pick<TasksService, 'create'>;
  readonly repeats: Pick<TaskRepeats, 'schedule'>;
  readonly notebook: Pick<NotebookService, 'add'>;
  readonly playbooks: Pick<PlaybookLibrary, 'list'>;
  /** The office's own run mode, which the proposed dial starts from. */
  readonly settings: { current(): Pick<OfficeSettings, 'defaultRunMode'> };
};

/** The floor as the interview set it up: its first task, when it proposed one. */
export type FloorSetUp = { readonly taskId?: string };

/**
 * A new floor's onboarding interview. The office reads the folder and says what it found with a few questions; from
 * the answers it proposes a starter team; the user sets the floor up from it, edited or not, or skips it.
 */
export class FloorInterview {
  constructor(
    private readonly floors: Repository<Floor>,
    private readonly files: Pick<WorkspaceFiles, 'find' | 'read' | 'resolve'>,
    private readonly agentTypes: Repository<AgentType>,
    private readonly oracle: Pick<OfficeOracle, 'ask'>,
    private readonly office: InterviewOffice,
    private readonly events: OfficeEvents,
    private readonly clock: Clock,
    /** The system the office runs on, whose fix the interview tells for a file it may not read. */
    private readonly system: AccessSystem,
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
    for (const path of filesToRead(paths)) {
      const [content, readFailure] = await this.files.read(floor.path, path);
      if (readFailure instanceof FileNotReadableFailure) skipped.push(await this.onDisk(floor.path, path));
      if (content?.kind === 'text' && content.text.trim()) read.push({ path, text: content.text });
    }
    const instruction = readingInstruction({
      floorName: floor.name,
      survey: surveyOf(paths, listed?.truncated ?? false),
      files: read,
    });
    const [answer, oracleFailure] = await this.oracle.ask({
      kind: 'interview',
      instruction,
      ...(signal ? { signal } : {}),
    });
    if (oracleFailure) return Fail(oracleFailure);
    const [reading, parseFailure] = parseReading(
      answer,
      read.map((file) => file.path),
    );
    if (parseFailure) return Fail(parseFailure);
    if (skipped.length === 0) return Ok(reading);
    return Ok({ ...reading, skipped: folderAccessQuestion(floor.path, skipped, this.system) });
  }

  /**
   * Where a file the account may not read is on disk: its real place, links followed, which is what a fix must give
   * access to; a file just read was found inside the folder, so its real place is known.
   */
  private async onDisk(folder: string, path: string): Promise<string> {
    const [real] = await this.files.resolve(folder, path);
    return pathOnDisk(folder, real ?? path);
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
    const types = all.filter((type) => !type.temporary);
    const playbooks = this.office.playbooks.list().filter((playbook) => fitsFloor(playbook, floor));
    const officePreset = interviewPresetOf(this.office.settings.current().defaultRunMode);
    const instruction = proposalInstruction({ floorName: floor.name, found, answers, types, playbooks, officePreset });
    const [answer, oracleFailure] = await this.oracle.ask({
      kind: 'interview',
      instruction,
      ...(signal ? { signal } : {}),
    });
    if (oracleFailure) return Fail(oracleFailure);
    return parseProposal(answer, types, playbooks, officePreset);
  }

  /**
   * Sets the floor up as the team says: a department for each name, its people, the dial, then the notebook's first
   * entries, the loop and the first task. The interview is done once the team sits; a loop or task that fails to start leaves the team in place.
   */
  async setUp(floorId: string, team: StarterTeam, found?: string): Promise<Result<FloorSetUp, Failure>> {
    const [floor, failure] = await this.floor(floorId);
    if (failure) return Fail(failure);
    let current = floor;
    for (const hire of team.hires) {
      const department = departmentNamed(current, hire.department);
      if (!department) {
        const [added, addFailure] = await this.office.floors.addDepartment(floorId, {
          name: hire.department,
          defaultAgentTypeId: hire.agentTypeId,
        });
        if (addFailure) return Fail(addFailure);
        current = added;
      }
      const [, hireFailure] = await this.office.staff.hire({
        floorId,
        departmentId: departmentNamed(current, hire.department)!.id,
        agentTypeId: hire.agentTypeId,
      });
      if (hireFailure) return Fail(hireFailure);
    }
    const [dialed, dialFailure] = await this.office.floors.setAutonomy(floorId, {
      preset: team.autonomy.preset,
      planFirst:
        floor.autonomy?.planFirst ?? autonomyOfRunMode(this.office.settings.current().defaultRunMode).planFirst,
    });
    if (dialFailure) return Fail(dialFailure);
    const [, doneFailure] = await this.finish(dialed, 'accepted', found);
    if (doneFailure) return Fail(doneFailure);
    for (const note of team.notes ?? []) {
      const [, noteFailure] = await this.office.notebook.add(floorId, note, { kind: 'interview' });
      if (noteFailure) return Fail(noteFailure);
    }
    if (team.loop) {
      const [looping, loopFailure] = await this.office.tasks.create({
        floorId,
        prompt: team.loop.instruction,
        target: { kind: 'auto' },
      });
      if (loopFailure) return Fail(loopFailure);
      const [, scheduleFailure] = this.office.repeats.schedule(looping.task.id, {
        instruction: team.loop.instruction,
        everySeconds: team.loop.everyMinutes * 60,
      });
      if (scheduleFailure) return Fail(scheduleFailure);
    }
    if (!team.firstTask) return Ok({});
    const [started, taskFailure] = await this.office.tasks.create({
      floorId,
      prompt: team.firstTask.prompt,
      target: { kind: 'auto' },
      ...(team.firstTask.playbookId ? { playbookId: team.firstTask.playbookId } : {}),
    });
    return taskFailure ? Fail(taskFailure) : Ok({ taskId: started.task.id });
  }

  /** Leaves the floor empty, as the user chose; what the office found, if it read the folder, stays with the floor. */
  async skip(floorId: string, found?: string): Promise<Result<Floor, FloorNotFoundFailure | StorageFailure>> {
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
      interview: { state: 'done', at: this.clock.now(), outcome, ...(found?.trim() ? { found: found.trim() } : {}) },
    };
    const [, failure] = await this.floors.save(done);
    if (failure) return Fail(failure);
    this.events.publish({ type: 'office.changed' });
    return Ok(done);
  }

  private async floor(floorId: string): Promise<Result<Floor, FloorNotFoundFailure | StorageFailure>> {
    const [floor, failure] = await this.floors.get(floorId);
    if (failure) return Fail(failure);
    return floor ? Ok(floor) : Fail(new FloorNotFoundFailure(floorId));
  }
}

function departmentNamed(floor: Floor, name: string) {
  const wanted = name.trim().toLowerCase();
  return floor.departments.find((department) => department.name.toLowerCase() === wanted);
}
