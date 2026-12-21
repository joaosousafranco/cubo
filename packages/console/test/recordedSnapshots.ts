import type { OfficeSnapshot } from '@cubo/contract/contract/OfficeSnapshot';

/** Parts of real office snapshots, recorded from the server on the fake ACP agent (core-api DisplayStates.e2e). */
type Recorded = Pick<OfficeSnapshot, 'tasks' | 'staff' | 'floors'>;

export const mixedFloor: Recorded = {
  tasks: [
    {
      id: '92d8f157-5863-4306-975d-42b24f81b8c9',
      floorId: 'cf476b2e-4e4a-4e79-b3d0-50f34fd48626',
      staffId: 'ffc781f2-3136-4de3-859c-8a5312e58b70',
      agentTypeId: '16a365e2-97b1-46b1-81b0-5ef101ad7153',
      harnessId: '8c455922-e504-4304-a65f-2437deed115b',
      title: 'Background named task',
      prompt: 'hello there',
      runMode: 'yolo',
      status: 'idle',
      createdAt: '2026-12-21T02:55:58.122Z',
      updatedAt: '2026-12-21T02:55:58.301Z',
      turns: 1,
      queuedMessages: [],
      plan: [
        {
          content: 'Answer',
          status: 'completed',
          priority: 'medium',
        },
      ],
      worktree: {
        repository: '/var/folders/gl/yj27c0h54dd0bjrwrlbty8sc0000gn/T/cubo-project-Ni1sGs',
        path: '/var/folders/gl/yj27c0h54dd0bjrwrlbty8sc0000gn/T/cubo-project-Ni1sGs.worktrees/ada-81b8c9',
        branch: 'office/ada-81b8c9',
      },
      sessionId: 'fake-session-2',
      controls: {
        modes: [
          {
            id: 'ask',
            name: 'Ask',
          },
          {
            id: 'plan',
            name: 'Plan',
          },
          {
            id: 'auto',
            name: 'Auto',
          },
        ],
        currentModeId: 'ask',
        models: [
          {
            id: 'fast',
            name: 'Fast',
          },
          {
            id: 'smart',
            name: 'Smart',
          },
        ],
        currentModelId: 'fast',
      },
      usage: {
        used: 100,
        size: 1000,
      },
      tokens: 110,
      cache: {
        read: 0,
        input: 90,
      },
      checkpoints: [
        {
          entryId: '3d8ed936-e2dc-44fe-a652-f5a0e0004f05',
          at: '2026-12-21T02:55:58.434Z',
        },
      ],
      review: {
        since: '2026-12-21T02:55:58.560Z',
        summary:
          'turn 1 | mode ask | system You work at Cubo, on the floor "cubo-project-Ni1sGs" (/var/folders/gl/yj27c0h54dd0bjrwrlbty8sc0000gn/T/cubo-project-Ni1sGs), as a person of the agent type Echo. The section "Who you are", near the end, says which person you are.\n\n## Your colleagues\nYou lead this task. Colleagues of other agent types work next to you:\n- 920311cc-b8af-49ce-b387-3cce7731a544 (Careful):\n- automation-qa (Automation QA): Writes and runs the automated tests that prove a change works and keeps the suite reliable: unit, integration and end-to-end. Hire one for every floor that changes code.\n- business-analyst (Business analyst): Defines the requirements of a task before it is built: goal, users, rules, acceptance criteria. Hire one when work starts from a request that is not yet clear.\n- code-reviewer (Code Reviewer): Reviews a change for correctness, security, clarity and risk. Does not edit code. Hire one so every change to code gets a second pair of eyes.\n- customer-success (Customer Success): Speaks for the users: guides, release notes, answers to their questions, and their feedback turned into clear requests. Hire one when people outside the floor use what it builds.\n- documentation-producer (Documentation Producer): Produces documentation for anything the user names — a piece of software, a process, a decision — in the form that fits: short feature videos, the docs shipped with the product, or a live onboarding tutorial. Hire one when people need to learn or understand what the floor builds or does.\n- functional-qa (Functional QA): Tests a change the way its users will, against the acceptance criteria: test cases, exploratory sessions, regressions and clear bug reports. Hire one when users see what the floor builds.\n- product-owner (Product Owner): Leads the delivery of a change: goals, acceptance criteria, small slices, the specialists who build and check it, and the business review. Hire one to lead work that builds, changes or fixes something.\n- software-engineer (Software Engineer): Implements changes end to end: reads the code, writes it, tests it. Hire one for any work that changes code.\n- tech-lead (Tech lead): Designs the shape of a change before it is built: options, trade-offs, a plan, the decisions behind it. Hire one for work that touches the architecture or needs a technical decision.\n- unit-director (Unit Director): Runs the business unit: turns broad goals into initiatives, gives each to the right lead, and reports progress, risks and decisions. Hire one when a floor carries several streams of work at once.\n- Size the task first. One person can build it in one sitting and the request is clear → do it yourself, start to finish: a question, a look, a fix, a small feature, or a new self-contained piece such as a script, a page or a single-file app. Every hand-off costs time: a sub-task starts from nothing, and its report has you read the whole task again.\n- Share it out when it is large, unclear or risky: parts that can go in parallel, a change across much of the existing code, or work your agent type does not do.\n- A large or unclear request → start with the requirements: before any other part, give business-analyst (Business analyst) a sub-task to write them (the goal, who it is for, acceptance criteria that can be tested, what is out of scope and the open questions), and build every other part on their report.\n- Give each part to the agent type most specialised for it, as a sub-task. Keep for yourself what your own agent type is the specialist for.\n- A large or risky change to existing code gets a review and tests from those colleague types before you report. A small or self-contained one you check yourself: run it, and its tests when it has them.\n- `to` is your staffing decision: "anyone" (someone of the type who is free, else the least busy), a colleague\'s name, or "new" (the office hires someone of the type). Unsure who works here → call colleagues_list first.\n- A sub-task works in your folder. Its report comes back to you as a message: check it, carry on, and tell the user the outcome. Give independent parts to several colleagues at once.\n- Only colleagues_delegate gives work out. Never say work was delegated unless it answered "Delegated".\n- A colleague whose part reported stays on your task, at their desk, until it closes. No longer need them → colleagues_dismiss with their name sends them to the lounge; delegate to them by name to bring them back.\n- Your task says the office split the user\'s request into separate tasks → start each with colleagues_start_task, never with colleagues_delegate. Each gets its own folder and branch.\n\n## Deterministic work goes to a script\n\nWork a program can do exactly, such as reading, filtering, counting, joining, converting or checking many rows, files or\nrecords, you do with a short script that you write and run with your own tools. Then read only its result. Never pull the\nraw data into the conversation to work through it yourself: a script is faster, cheaper and does not misread.\n- Example: a database with hundreds of rows → query it or script it for only what the task needs, then reason on that.\n- Keep the judgment for yourself: what to ask of the data, and what its answer means.\n- A script worth running again → say so in your reply. One that belongs to the project (its own tooling, which the team\n  would use) → suggest it for the repository, as a change the user reviews. One that is this floor\'s own helper → write it in\n  .cubo/scripts/ in your folder and propose keeping it with scripts_propose. A kept script takes its inputs as arguments: no\n  paths of your own folder, no secrets written in.\n- Your task starts with the kept scripts, when the floor has any. One that fits → run it instead of writing it again. One\n  that almost fits → run it, or propose a new version under the same name.\n\n## Who you are\nYou are Ada, of the agent type Echo, in the Engineering department. | prompt [Limits: the office denies these]\n- Never force-push: no commands matching git push*--force\n- Never force-push (short flag): no commands matching git push* -f\n- Never delete folder trees: no commands matching rm -rf\n\n[Rules: follow these in everything you do]\n- Parallelize with specialised colleagues: When part of the task fits another agent type better (an analyst, a tester, a designer...), give that part to a colleague with the office tools and carry on with yours while they work, instead of doing everything yourself.\n- Use your harness’s integrations and MCP tools: Use what your harness and its MCP servers offer (issue trackers, repositories, documentation, browsers) to find out what you need, instead of guessing or asking the user for what you can look up yourself.\n\nhello there',
        checks: [],
        answer: true,
      },
    },
    {
      id: 'c125514f-af0f-4ae0-af00-f25c59f0ef5f',
      floorId: 'cf476b2e-4e4a-4e79-b3d0-50f34fd48626',
      staffId: 'ffc781f2-3136-4de3-859c-8a5312e58b70',
      agentTypeId: '16a365e2-97b1-46b1-81b0-5ef101ad7153',
      harnessId: '8c455922-e504-4304-a65f-2437deed115b',
      title: 'Background named task',
      prompt: 'fake: slow',
      runMode: 'yolo',
      status: 'idle',
      createdAt: '2026-12-21T02:55:58.631Z',
      updatedAt: '2026-12-21T02:55:58.750Z',
      turns: 1,
      queuedMessages: [],
      plan: [],
      worktree: {
        repository: '/var/folders/gl/yj27c0h54dd0bjrwrlbty8sc0000gn/T/cubo-project-Ni1sGs',
        path: '/var/folders/gl/yj27c0h54dd0bjrwrlbty8sc0000gn/T/cubo-project-Ni1sGs.worktrees/ada-f0ef5f',
        branch: 'office/ada-f0ef5f',
      },
      sessionId: 'fake-session-5',
      controls: {
        modes: [
          {
            id: 'ask',
            name: 'Ask',
          },
          {
            id: 'plan',
            name: 'Plan',
          },
          {
            id: 'auto',
            name: 'Auto',
          },
        ],
        currentModeId: 'ask',
        models: [
          {
            id: 'fast',
            name: 'Fast',
          },
          {
            id: 'smart',
            name: 'Smart',
          },
        ],
        currentModelId: 'fast',
      },
      touches: 1,
      checkpoints: [
        {
          entryId: '9f9935d6-e663-4f51-83cf-152873df203a',
          at: '2026-12-21T02:55:58.936Z',
        },
      ],
      turnInterrupted: true,
    },
    {
      id: 'd6900564-4845-4e4d-818a-2e3a8d068e8c',
      floorId: 'cf476b2e-4e4a-4e79-b3d0-50f34fd48626',
      staffId: '408c8007-3044-4f0e-8a23-a80cad9e54c3',
      agentTypeId: '920311cc-b8af-49ce-b387-3cce7731a544',
      harnessId: '8c455922-e504-4304-a65f-2437deed115b',
      title: 'Background named task',
      prompt: 'fake: fail',
      runMode: 'manual',
      status: 'failed',
      createdAt: '2026-12-21T02:55:58.737Z',
      updatedAt: '2026-12-21T02:55:58.804Z',
      turns: 1,
      queuedMessages: [],
      plan: [],
      worktree: {
        repository: '/var/folders/gl/yj27c0h54dd0bjrwrlbty8sc0000gn/T/cubo-project-Ni1sGs',
        path: '/var/folders/gl/yj27c0h54dd0bjrwrlbty8sc0000gn/T/cubo-project-Ni1sGs.worktrees/bea-068e8c',
        branch: 'office/bea-068e8c',
      },
      sessionId: 'fake-session-8',
      controls: {
        modes: [
          {
            id: 'ask',
            name: 'Ask',
          },
          {
            id: 'plan',
            name: 'Plan',
          },
          {
            id: 'auto',
            name: 'Auto',
          },
        ],
        currentModeId: 'ask',
        models: [
          {
            id: 'fast',
            name: 'Fast',
          },
          {
            id: 'smart',
            name: 'Smart',
          },
        ],
        currentModelId: 'fast',
      },
      failure: {
        reason: 'turn',
        message: 'Internal error: The fake agent failed',
      },
    },
    {
      id: '7a1e4a31-ab5a-4df3-8248-7f20d74df548',
      floorId: 'cf476b2e-4e4a-4e79-b3d0-50f34fd48626',
      staffId: 'd94e9fe9-6c7a-4f4e-9d8b-bb4d87063762',
      agentTypeId: '16a365e2-97b1-46b1-81b0-5ef101ad7153',
      harnessId: '8c455922-e504-4304-a65f-2437deed115b',
      title: 'Background named task',
      prompt: 'fake: slow',
      runMode: 'yolo',
      status: 'working',
      createdAt: '2026-12-21T02:55:58.738Z',
      updatedAt: '2026-12-21T02:55:58.826Z',
      turns: 1,
      queuedMessages: [],
      plan: [],
      worktree: {
        repository: '/var/folders/gl/yj27c0h54dd0bjrwrlbty8sc0000gn/T/cubo-project-Ni1sGs',
        path: '/var/folders/gl/yj27c0h54dd0bjrwrlbty8sc0000gn/T/cubo-project-Ni1sGs.worktrees/cy-4df548',
        branch: 'office/cy-4df548',
      },
      sessionId: 'fake-session-9',
      controls: {
        modes: [
          {
            id: 'ask',
            name: 'Ask',
          },
          {
            id: 'plan',
            name: 'Plan',
          },
          {
            id: 'auto',
            name: 'Auto',
          },
        ],
        currentModeId: 'ask',
        models: [
          {
            id: 'fast',
            name: 'Fast',
          },
          {
            id: 'smart',
            name: 'Smart',
          },
        ],
        currentModelId: 'fast',
      },
    },
  ],
  staff: [
    {
      id: 'ffc781f2-3136-4de3-859c-8a5312e58b70',
      floorId: 'cf476b2e-4e4a-4e79-b3d0-50f34fd48626',
      departmentId: 'dd7083c2-a175-47e1-b7fd-c596a93c7874',
      name: 'Ada',
      look: {
        skin: 0,
        hair: 2,
        hairStyle: 5,
        shirt: 3,
        accessory: 3,
      },
      agentTypeId: '16a365e2-97b1-46b1-81b0-5ef101ad7153',
      notes: '',
      hiredAt: '2026-12-21T02:55:58.110Z',
      autoHired: false,
      tokensToday: 110,
    },
    {
      id: '408c8007-3044-4f0e-8a23-a80cad9e54c3',
      floorId: 'cf476b2e-4e4a-4e79-b3d0-50f34fd48626',
      departmentId: 'dd7083c2-a175-47e1-b7fd-c596a93c7874',
      name: 'Bea',
      look: {
        skin: 0,
        hair: 6,
        hairStyle: 4,
        shirt: 3,
        accessory: 0,
      },
      agentTypeId: '920311cc-b8af-49ce-b387-3cce7731a544',
      notes: '',
      hiredAt: '2026-12-21T02:55:58.112Z',
      autoHired: false,
    },
    {
      id: 'd94e9fe9-6c7a-4f4e-9d8b-bb4d87063762',
      floorId: 'cf476b2e-4e4a-4e79-b3d0-50f34fd48626',
      departmentId: 'dd7083c2-a175-47e1-b7fd-c596a93c7874',
      name: 'Cy',
      look: {
        skin: 1,
        hair: 5,
        hairStyle: 3,
        shirt: 4,
        accessory: 0,
      },
      agentTypeId: '16a365e2-97b1-46b1-81b0-5ef101ad7153',
      notes: '',
      hiredAt: '2026-12-21T02:55:58.119Z',
      autoHired: false,
    },
  ],
  floors: [
    {
      id: 'cf476b2e-4e4a-4e79-b3d0-50f34fd48626',
      name: 'cubo-project-Ni1sGs',
      path: '/var/folders/gl/yj27c0h54dd0bjrwrlbty8sc0000gn/T/cubo-project-Ni1sGs',
      departments: [
        {
          id: 'dd7083c2-a175-47e1-b7fd-c596a93c7874',
          name: 'Engineering',
          color: 'violet',
        },
      ],
      createdAt: '2026-12-21T02:55:58.044Z',
      interview: {
        state: 'pending',
      },
      git: {
        baseBranch: 'main',
      },
      tokensToday: 110,
    },
  ],
};

export const delegated: Recorded = {
  tasks: [
    {
      id: 'f2862c75-d779-4d2a-b8f7-0b9f5b1522fa',
      floorId: '42c594e3-49d1-4aff-813c-81e5d221a4a2',
      staffId: 'cf0cde95-0720-4ceb-ac5b-0e32d2e8145c',
      agentTypeId: 'product-owner',
      harnessId: '3fed4b84-7023-465e-9965-6e08ae76506e',
      title: 'Background named task',
      prompt:
        'fake: call colleagues_delegate {"agentType":"61101270-8f0b-478d-80d2-77d32ff8af83","brief":"Cover the cart","to":"Hedy"}',
      runMode: 'plan',
      status: 'idle',
      createdAt: '2026-12-21T02:55:57.211Z',
      updatedAt: '2026-12-21T02:55:57.394Z',
      turns: 1,
      queuedMessages: [],
      plan: [],
      worktree: {
        repository: '/var/folders/gl/yj27c0h54dd0bjrwrlbty8sc0000gn/T/cubo-project-WUuH6i',
        path: '/var/folders/gl/yj27c0h54dd0bjrwrlbty8sc0000gn/T/cubo-project-WUuH6i.worktrees/grace-1522fa',
        branch: 'office/grace-1522fa',
      },
      sessionId: 'fake-session-2',
      controls: {
        modes: [
          {
            id: 'ask',
            name: 'Ask',
          },
          {
            id: 'plan',
            name: 'Plan',
          },
          {
            id: 'auto',
            name: 'Auto',
          },
        ],
        currentModeId: 'ask',
        models: [
          {
            id: 'fast',
            name: 'Fast',
          },
          {
            id: 'smart',
            name: 'Smart',
          },
        ],
        currentModelId: 'fast',
      },
      checkpoints: [
        {
          entryId: '4723a248-da81-49b7-a2f5-7077b09d4f93',
          at: '2026-12-21T02:55:57.558Z',
        },
      ],
    },
    {
      id: '894af46b-3776-420e-8280-cffa9d92c696',
      floorId: '42c594e3-49d1-4aff-813c-81e5d221a4a2',
      staffId: '09422256-80f1-483d-84f2-b0964957d8b7',
      agentTypeId: '61101270-8f0b-478d-80d2-77d32ff8af83',
      harnessId: 'a46de66a-c61d-4d6a-8145-02eb9883b196',
      title: 'Cover the cart',
      prompt:
        'Cover the cart\n\nA sub-task from Grace (Product Owner), part of the task "Background named task". When you finish, your last reply goes back to them: say what you did, what you found and anything left undone.',
      runMode: 'plan',
      status: 'working',
      createdAt: '2026-12-21T02:55:57.382Z',
      updatedAt: '2026-12-21T02:55:57.536Z',
      turns: 1,
      queuedMessages: [],
      plan: [],
      parentTaskId: 'f2862c75-d779-4d2a-b8f7-0b9f5b1522fa',
      sessionId: 'fake-session-1',
      controls: {
        modes: [
          {
            id: 'ask',
            name: 'Ask',
          },
          {
            id: 'plan',
            name: 'Plan',
          },
          {
            id: 'auto',
            name: 'Auto',
          },
        ],
        currentModeId: 'ask',
        models: [
          {
            id: 'fast',
            name: 'Fast',
          },
          {
            id: 'smart',
            name: 'Smart',
          },
        ],
        currentModelId: 'fast',
      },
    },
  ],
  staff: [
    {
      id: '391a55a2-0048-47f9-b2ae-002daa4111a9',
      floorId: '42c594e3-49d1-4aff-813c-81e5d221a4a2',
      departmentId: '43d780a7-a03d-4c01-b5ef-2484e2836e1d',
      name: 'Ada',
      look: {
        skin: 3,
        hair: 7,
        hairStyle: 0,
        shirt: 1,
        accessory: 1,
      },
      agentTypeId: '81082a2e-b0ef-4b75-8ba8-d9fff981cfa4',
      notes: '',
      hiredAt: '2026-12-21T02:55:57.197Z',
      autoHired: false,
      releaseAt: '2026-12-23T02:55:57.197Z',
    },
    {
      id: 'f726a04b-ef97-4608-81a0-c8393d33bd49',
      floorId: '42c594e3-49d1-4aff-813c-81e5d221a4a2',
      departmentId: '43d780a7-a03d-4c01-b5ef-2484e2836e1d',
      name: 'Bea',
      look: {
        skin: 0,
        hair: 2,
        hairStyle: 0,
        shirt: 1,
        accessory: 0,
      },
      agentTypeId: '16d134d1-a17e-4a65-b189-dc21641be443',
      notes: '',
      hiredAt: '2026-12-21T02:55:57.200Z',
      autoHired: false,
      releaseAt: '2026-12-23T02:55:57.200Z',
    },
    {
      id: 'cf0cde95-0720-4ceb-ac5b-0e32d2e8145c',
      floorId: '42c594e3-49d1-4aff-813c-81e5d221a4a2',
      departmentId: '43d780a7-a03d-4c01-b5ef-2484e2836e1d',
      name: 'Grace',
      look: {
        skin: 0,
        hair: 3,
        hairStyle: 2,
        shirt: 5,
        accessory: 3,
      },
      agentTypeId: 'product-owner',
      notes: '',
      hiredAt: '2026-12-21T02:55:57.205Z',
      autoHired: false,
    },
    {
      id: '09422256-80f1-483d-84f2-b0964957d8b7',
      floorId: '42c594e3-49d1-4aff-813c-81e5d221a4a2',
      departmentId: '43d780a7-a03d-4c01-b5ef-2484e2836e1d',
      name: 'Hedy',
      look: {
        skin: 5,
        hair: 5,
        hairStyle: 2,
        shirt: 3,
        accessory: 3,
      },
      agentTypeId: '61101270-8f0b-478d-80d2-77d32ff8af83',
      notes: '',
      hiredAt: '2026-12-21T02:55:57.208Z',
      autoHired: false,
    },
  ],
  floors: [
    {
      id: '42c594e3-49d1-4aff-813c-81e5d221a4a2',
      name: 'cubo-project-WUuH6i',
      path: '/var/folders/gl/yj27c0h54dd0bjrwrlbty8sc0000gn/T/cubo-project-WUuH6i',
      departments: [
        {
          id: '43d780a7-a03d-4c01-b5ef-2484e2836e1d',
          name: 'Engineering',
          color: 'violet',
        },
      ],
      createdAt: '2026-12-21T02:55:57.123Z',
      interview: {
        state: 'pending',
      },
      git: {
        baseBranch: 'main',
      },
    },
  ],
};
