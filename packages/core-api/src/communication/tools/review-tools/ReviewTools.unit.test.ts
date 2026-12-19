import { aFloor, aTask } from '../../../../test/builders';
import { testOffice } from '../../../../test/TestOffice';
import { ReviewTools } from './ReviewTools';

const WORKTREE = {
  repository: '/work/orders-api',
  path: '/work/orders-api.worktrees/ada',
  branch: 'office/ada',
};

async function setup() {
  const office = testOffice({
    floors: [aFloor({ git: { baseBranch: 'main' } })],
    tasks: [
      aTask({ id: 'open', status: 'idle', worktree: WORKTREE }),
      aTask({ id: 'merged', status: 'idle', worktree: WORKTREE }),
      aTask({ id: 'closed', status: 'idle', worktree: WORKTREE }),
      aTask({ id: 'folder', status: 'idle' }),
      aTask({ id: 'desk', status: 'idle', worktree: WORKTREE, desk: true }),
    ],
  });
  await office.journal.load();
  const [report] = new ReviewTools(office.review).tools();
  return { office, report: report! };
}

describe('ReviewTools', () => {
  it('follows a reported pull request, and says when the report settles it', async () => {
    // Arrange
    const { report, office } = await setup();

    // Act
    const replies = [
      await report.call(
        { taskId: 'open' },
        { url: 'https://code.example.com/pull/7', state: 'open', checks: 'failing' },
      ),
      await report.call({ taskId: 'merged' }, { state: 'merged', nextRun: 'green' }),
      await report.call({ taskId: 'closed' }, { state: 'closed' }),
    ];

    // Assert
    expect({
      replies: replies.map((reply) => reply.text.split('.')[0]),
      url: office.journal.get('open')?.following?.url,
    }).toEqual({
      replies: [
        'Reported',
        'Reported: the work is delivered, and this task closes',
        'Reported: the pull request was closed, so the work is dropped and this task closes',
      ],
      url: 'https://code.example.com/pull/7',
    });
  });

  it('refuses a report from a task with no branch, one that is gone, the director’s desk, and a state it does not know', async () => {
    // Arrange
    const { report } = await setup();

    // Act
    const replies = [
      await report.call({ taskId: 'folder' }, { state: 'open' }),
      await report.call({ taskId: 'gone' }, { state: 'open' }),
      await report.call({ taskId: 'open' }, { state: 'approved' }),
      await report.call({ taskId: 'desk' }, { state: 'merged' }),
    ];

    // Assert
    expect(
      replies.map((reply) => [
        reply.isError,
        reply.text.split(':')[0],
        reply.text.includes('no branch'),
        reply.text.includes('floor director’s desk'),
      ]),
    ).toEqual([
      [true, 'Not reported', true, false],
      [true, 'Not reported', false, false],
      [true, 'Invalid input', false, false],
      [true, 'Not reported', false, true],
    ]);
  });
});
