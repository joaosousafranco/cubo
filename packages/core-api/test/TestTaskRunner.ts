import { TaskRunner } from '../src/domain/services/task-runner/TaskRunner';

/**
 * The task runner as tests run it: tasks on floors without git work in copies only when a test asks for them; otherwise they
 * work in the floor's folder, so most tests see their tasks there.
 */
export class TestTaskRunner extends TaskRunner {
  private readonly copiesFloors: boolean;

  constructor(copiesFloors: boolean, ...collaborators: ConstructorParameters<typeof TaskRunner>) {
    super(...collaborators);
    this.copiesFloors = copiesFloors;
  }

  protected override worksInCopies(): boolean {
    return this.copiesFloors && super.worksInCopies();
  }
}
