// The series clips as data (see scene.html). Times in seconds. A card: image, [in, out], and per format {w (px), x, y, z, ry, rx}.
// Wide is 1920x1080 (headline on the left, cards on the right); reel is 1080x1920 (headline on top, cards below).
const C = 'assets/cards/', O = '../motion/assets/cards/';
const TAG = (n) => `ONE THING CUBO DOES · ${n}`;
const FOOT = 'REAL UI · DEMO AGENTS';
const CLIPS = {
  // 1. Use case: a marketing team runs this launch
  'series-01': { duration: 18.6, end: [15.2, 16.3], tag: TAG('01'), foot: FOOT + ' ON A SAMPLE FLOOR', one: 'Any work you can describe, you can staff.', oneReel: 'Any work you can describe,\nyou can staff.',
    beats: [
      { t: [.4, 3.7], kick: 'NOT ONLY CODE', lines: [['Staff a', 0], ['marketing', 0], ['team.', 1]], sub: 'A Growth & Marketing Director, a Content Writer and a Community Manager on one floor.' },
      { t: [3.9, 7.0], kick: 'THE TASK', lines: [['Give it', 0], ['a task.', 1]], sub: '“Plan the launch posts and answer comments.”' },
      { t: [7.2, 10.8], kick: 'THE WORK', lines: [['They split', 0], ['the work.', 1]], sub: 'The director hands the post to the writer and the replies to the community manager.' },
      { t: [11.0, 14.9], kick: 'YOUR REVIEW', lines: [['A draft', 0], ['arrives', 0], ['for review.', 1]], sub: 'The post and the replies wait for you. Nothing goes out until you approve it.' },
    ],
    cards: [
      { img: C + 'launch-idle.png', t: [.4, 4.0], wide: { w: 900, x: 1380, y: 500, z: 0, ry: -15, rx: 4 }, reel: { w: 960, x: 540, y: 1230, z: 0, ry: -9, rx: 3 } },
      { img: C + 'launch-newtask.png', t: [3.9, 7.3], wide: { w: 500, x: 1380, y: 500, z: 30, ry: -14, rx: 3 }, reel: { w: 600, x: 540, y: 1200, z: 30, ry: -9, rx: 2 } },
      { img: C + 'launch-working.png', t: [7.2, 11.1], wide: { w: 880, x: 1380, y: 420, z: 0, ry: -15, rx: 4 }, reel: { w: 960, x: 540, y: 1080, z: 0, ry: -9, rx: 3 } },
      { img: C + 'launch-wall.png', t: [7.7, 11.1], wide: { w: 400, x: 1130, y: 770, z: 140, ry: -13, rx: 4 }, reel: { w: 440, x: 360, y: 1440, z: 110, ry: -9, rx: 3 } },
      { img: C + 'launch-summary.png', t: [11.0, 15.0], wide: { w: 800, x: 1380, y: 300, z: 0, ry: -15, rx: 3 }, reel: { w: 900, x: 520, y: 1030, z: 0, ry: -8, rx: 2 } },
      { img: C + 'launch-post.png', t: [11.5, 15.0], wide: { w: 800, x: 1440, y: 650, z: 120, ry: -13, rx: 3 }, reel: { w: 900, x: 560, y: 1380, z: 100, ry: -8, rx: 2 } },
    ] },
  // 2. Feature, Reel cut: the review desk
  'series-02': { duration: 16.3, end: [12.8, 13.9], tag: TAG('02'), foot: FOOT + ' ON A SAMPLE PROJECT', one: 'Finished work arrives with its diff and checks.',
    beats: [
      { t: [.4, 4.2], kick: 'THE REVIEW DESK', lines: [['A summary,', 0], ['and the', 0], ['checks.', 1]], sub: 'Finished work waits for you as a packet, with the checks the floor ran.' },
      { t: [4.4, 8.2], kick: 'THE DIFF', lines: [['The diff,', 0], ['with line', 0], ['comments.', 1]], sub: 'Read every change. Comment on a line and send it back.' },
      { t: [8.4, 12.8], kick: 'YOUR DECISION', lines: [['Merge it,', 0], ['or ask for', 0], ['a pull request.', 1]], sub: 'Or keep the branch. You decide.' },
    ],
    cards: [
      { img: O + 'packet.png', t: [.4, 4.5], wide: { w: 640, x: 1380, y: 500, z: 0, ry: -15, rx: 3 }, reel: { w: 800, x: 540, y: 1200, z: 0, ry: -9, rx: 2 } },
      { img: O + 'diffmerge.png', t: [4.4, 12.9], wide: { w: 660, x: 1400, y: 500, z: 20, ry: -15, rx: 3 }, reel: { w: 820, x: 540, y: 1210, z: 20, ry: -9, rx: 2 }, ring: { at: [10.0, 12.4], box: [.255, .87, .19, .06] } },
    ] },
  // 3. Use case: not only code, a plain folder of documents
  'series-03': { duration: 18.4, end: [14.9, 16.0], tag: TAG('03'), foot: FOOT + ' ON A SAMPLE FOLDER', one: 'Any folder can be a floor.',
    beats: [
      { t: [.4, 3.6], kick: 'NOT ONLY CODE', lines: [['A floor is', 0], ['just a', 0], ['folder.', 1]], sub: 'Documents, no git. People with roles work on them like on code.' },
      { t: [3.8, 6.9], kick: 'TWO TASKS', lines: [['Two tasks,', 0], ['each on its', 0], ['own copy.', 1]], sub: 'The proposal and the contract change at the same time, without stepping on each other.' },
      { t: [7.1, 10.2], kick: 'SIDE BY SIDE', lines: [['Both come', 0], ['back ready', 0], ['for review.', 1]], sub: 'Each one is marked “Own copy”.' },
      { t: [10.4, 14.9], kick: 'WHEN YOU ACCEPT', lines: [['Changes come', 0], ['back when', 0], ['you accept.', 1]], sub: 'See the diff first. Accept writes it to the folder.' },
    ],
    cards: [
      { img: C + 'fit-idle.png', t: [.4, 4.0], wide: { w: 900, x: 1380, y: 500, z: 0, ry: -15, rx: 4 }, reel: { w: 960, x: 540, y: 1230, z: 0, ry: -9, rx: 3 } },
      { img: C + 'fit-newtask.png', t: [3.8, 7.2], wide: { w: 500, x: 1380, y: 500, z: 30, ry: -14, rx: 3 }, reel: { w: 600, x: 540, y: 1200, z: 30, ry: -9, rx: 2 } },
      { img: C + 'fit-floor-ready.png', t: [7.1, 10.5], wide: { w: 880, x: 1330, y: 440, z: 0, ry: -15, rx: 4 }, reel: { w: 960, x: 540, y: 1150, z: 0, ry: -9, rx: 3 } },
      { img: C + 'fit-ready.png', t: [7.6, 10.5], wide: { w: 330, x: 1680, y: 740, z: 140, ry: -13, rx: 3 }, reel: { w: 320, x: 850, y: 1400, z: 110, ry: -9, rx: 3 } },
      { img: C + 'fit-diff.png', t: [10.4, 15.0], wide: { w: 700, x: 1300, y: 370, z: 0, ry: -15, rx: 3 }, reel: { w: 900, x: 540, y: 1040, z: 0, ry: -8, rx: 2 } },
      { img: C + 'fit-accept.png', t: [10.9, 15.0], wide: { w: 640, x: 1450, y: 720, z: 140, ry: -13, rx: 3 }, reel: { w: 820, x: 570, y: 1440, z: 100, ry: -8, rx: 2 }, ring: { at: [12.4, 14.6], box: [.755, .66, .13, .26] } },
    ] },
  // 4. Feature: the attention center, one bell for all your agents
  'series-04': { duration: 18.6, end: [15.2, 16.3], tag: TAG('04'), foot: FOOT + ' ON A SAMPLE FLOOR', one: 'One bell for all your agents.', oneReel: 'One bell for\nall your agents.',
    beats: [
      { t: [.4, 3.7], kick: 'THE ATTENTION CENTER', lines: [['One bell for', 0], ['all your', 0], ['agents.', 1]], sub: 'They work on their own. The bell lights up when something needs you.' },
      { t: [3.9, 7.4], kick: 'DECIDE', lines: [['Only what', 0], ['waits on', 0], ['you.', 1]], sub: 'An approval, a question, or finished work to review.' },
      { t: [7.6, 11.1], kick: 'FOR LATER', lines: [['Updates and', 0], ['Health can', 0], ['wait.', 1]], sub: 'What happened, and what is wrong, to read when you have time.' },
      { t: [11.3, 14.9], kick: 'ONE CLICK', lines: [['Click Allow,', 0], ['the agent', 0], ['carries on.', 1]], sub: 'Nothing blocks anyone. The rest is for reading later.' },
    ],
    cards: [
      { img: C + 'attention-floor.png', t: [.4, 4.0], wide: { w: 1000, x: 1390, y: 470, z: 0, ry: -15, rx: 3 }, reel: { w: 980, x: 540, y: 1180, z: 0, ry: -9, rx: 2 } },
      { img: C + 'attention-decide.png', t: [3.9, 7.7], wide: { w: 640, x: 1380, y: 520, z: 0, ry: -15, rx: 3 }, reel: { w: 760, x: 540, y: 1230, z: 0, ry: -9, rx: 2 } },
      { img: C + 'attention-updates.png', t: [7.5, 9.5], wide: { w: 560, x: 1380, y: 500, z: 0, ry: -15, rx: 3 }, reel: { w: 700, x: 540, y: 1200, z: 0, ry: -9, rx: 2 } },
      { img: C + 'attention-health.png', t: [9.4, 11.4], wide: { w: 600, x: 1380, y: 400, z: 0, ry: -15, rx: 3 }, reel: { w: 760, x: 540, y: 1050, z: 0, ry: -9, rx: 2 } },
      { img: C + 'attention-decide.png', t: [11.2, 13.2], wide: { w: 640, x: 1380, y: 520, z: 0, ry: -15, rx: 3 }, reel: { w: 760, x: 540, y: 1230, z: 0, ry: -9, rx: 2 }, ring: { at: [11.7, 13.0], box: [.065, .46, .15, .095] } },
      { img: C + 'attention-allowed.png', t: [12.5, 15.0], wide: { w: 640, x: 1380, y: 520, z: 0, ry: -15, rx: 3 }, reel: { w: 760, x: 540, y: 1230, z: 0, ry: -9, rx: 2 } },
    ] },
  // 5. Feature: race 2 or 3 attempts at one task
  'series-05': { duration: 18.0, end: [14.5, 15.6], tag: TAG('05'), foot: FOOT + ' ON A SAMPLE PROJECT', one: 'Race attempts at one task. Keep the best.',
    beats: [
      { t: [.4, 3.8], kick: 'RACE', lines: [['Race three', 0], ['attempts at', 0], ['one task.', 1]], sub: 'On New task, pick Race 2 or Race 3. Nothing else changes.' },
      { t: [4.0, 7.2], kick: 'SAME TASK', lines: [['Three people,', 0], ['one task,', 0], ['own copies.', 1]], sub: 'Each attempt works in its own worktree, so they never step on each other.' },
      { t: [7.4, 11.2], kick: 'SIDE BY SIDE', lines: [['Compare them', 0], ['side by', 0], ['side.', 1]], sub: 'Who did it, the checks, the tokens and each summary.' },
      { t: [11.4, 14.2], kick: 'YOUR CHOICE', lines: [['Keep this', 0], ['one.', 1]], sub: 'The other attempts are dropped, with their branches.' },
    ],
    cards: [
      { img: C + 'race-newtask.png', t: [.4, 4.0], wide: { w: 600, x: 1380, y: 520, z: 0, ry: -15, rx: 3 }, reel: { w: 640, x: 540, y: 1210, z: 0, ry: -9, rx: 2 }, ring: { at: [1.4, 3.6], box: [.185, .76, .105, .05] } },
      { img: C + 'race-working.png', t: [3.9, 7.4], wide: { w: 880, x: 1380, y: 500, z: 0, ry: -15, rx: 4 }, reel: { w: 960, x: 540, y: 1190, z: 0, ry: -9, rx: 3 } },
      { img: C + 'race-compare.png', t: [7.3, 14.3], wide: { w: 960, x: 1390, y: 400, z: 0, ry: -15, rx: 3 }, reel: { w: 960, x: 540, y: 1080, z: 0, ry: -9, rx: 2 }, ring: { at: [8.4, 10.6], box: [.655, .445, .2, .07] } },
      { img: C + 'race-kept.png', t: [11.4, 14.3], wide: { w: 860, x: 1440, y: 700, z: 140, ry: -13, rx: 3 }, reel: { w: 900, x: 570, y: 1440, z: 100, ry: -8, rx: 2 } },
    ] },
  // 6. Use case: every change gets a code reviewer and a QA
  'series-06': { duration: 21.0, end: [17.6, 18.7], tag: TAG('06'), foot: FOOT + ' ON A SAMPLE PROJECT', one: 'Your lead staffs the review and the tests.',
    beats: [
      { t: [.4, 4.0], kick: 'WHEN A LEAD TAKES IT', lines: [['A reviewer', 0], ['and a QA,', 0], ['hired for you.', 1]], sub: 'You give a lead the task. The floor has a product owner and one engineer.' },
      { t: [4.2, 8.2], kick: 'STAFFED FOR YOU', lines: [['Hired on', 0], ['the spot.', 1]], sub: 'The lead asks for a review and for tests. The office hires a reviewer and a QA, nobody sets them up.' },
      { t: [8.4, 12.9], kick: 'AT THE SAME TIME', lines: [['Review and', 0], ['tests run', 0], ['together.', 1]], sub: 'The engineer builds, the reviewer reads the branch, the QA runs the checks and the tests.' },
      { t: [13.1, 17.2], kick: 'BEFORE IT REACHES YOU', lines: [['Their reports', 0], ['go to the', 0], ['lead first.', 1]], sub: 'You get one summary, with what the reviewer and the QA found.' },
    ],
    cards: [
      { img: C + 'team-idle.png', t: [.4, 4.3], wide: { w: 860, x: 1380, y: 500, z: 0, ry: -15, rx: 4 }, reel: { w: 940, x: 540, y: 1230, z: 0, ry: -9, rx: 3 } },
      { img: C + 'team-hired.png', t: [4.2, 8.5], wide: { w: 880, x: 1380, y: 440, z: 0, ry: -15, rx: 4 }, reel: { w: 960, x: 540, y: 1130, z: 0, ry: -9, rx: 3 } },
      { img: C + 'team-wall.png', t: [4.7, 8.5], wide: { w: 420, x: 1230, y: 790, z: 140, ry: -13, rx: 3 }, reel: { w: 480, x: 360, y: 1450, z: 110, ry: -9, rx: 3 } },
      { img: C + 'team-flow.png', t: [8.4, 13.2], wide: { w: 900, x: 1380, y: 480, z: 0, ry: -15, rx: 3 }, reel: { w: 960, x: 540, y: 1180, z: 0, ry: -9, rx: 2 } },
      { img: C + 'team-summary.png', t: [13.1, 17.3], wide: { w: 880, x: 1380, y: 480, z: 0, ry: -15, rx: 3 }, reel: { w: 960, x: 540, y: 1210, z: 0, ry: -9, rx: 2 } },
    ] },
  // 8. Feature: turns, replay and rewind
  'series-08': { duration: 19.4, end: [15.9, 17.0], tag: TAG('08'), foot: FOOT + ' ON A SAMPLE PROJECT', one: 'Go back to any turn.',
    beats: [
      { t: [.4, 3.9], kick: 'THE TURNS TAB', lines: [['Every turn', 0], ['of a task', 0], ['is kept.', 1]], sub: 'Each message, with the operations the agent did for it.' },
      { t: [4.1, 7.6], kick: 'REPLAY', lines: [['Replay it', 0], ['step by', 0], ['step.', 1]], sub: 'Walk through a turn’s operations, by hand or on its own.' },
      { t: [7.8, 11.8], kick: 'REWIND TO HERE', lines: [['Go back to', 0], ['any turn.', 1]], sub: 'It lists the files it will put back before you confirm.' },
      { t: [12.0, 15.5], kick: 'RESTORED', lines: [['Files and', 0], ['conversation,', 0], ['back.', 1]], sub: 'The next message starts a new session from a recap.' },
    ],
    cards: [
      { img: C + 'rewind-turns.png', t: [.4, 4.1], wide: { w: 880, x: 1400, y: 500, z: 0, ry: -15, rx: 3 }, reel: { w: 900, x: 540, y: 1220, z: 0, ry: -9, rx: 2 } },
      { img: C + 'rewind-replay.png', t: [4.0, 7.8], wide: { w: 880, x: 1400, y: 500, z: 0, ry: -15, rx: 3 }, reel: { w: 960, x: 540, y: 1220, z: 0, ry: -9, rx: 2 } },
      { img: C + 'rewind-confirm.png', t: [7.7, 12.1], wide: { w: 880, x: 1400, y: 500, z: 0, ry: -15, rx: 3 }, reel: { w: 960, x: 540, y: 1180, z: 0, ry: -9, rx: 2 }, ring: { at: [9.6, 11.8], box: [.845, .572, .125, .078] } },
      { img: C + 'rewind-after.png', t: [11.9, 15.6], wide: { w: 880, x: 1400, y: 500, z: 0, ry: -15, rx: 3 }, reel: { w: 960, x: 540, y: 1230, z: 0, ry: -9, rx: 2 } },
    ] },
  // 9. Use case: work that repeats
  'series-09': { duration: 20.8, end: [17.6, 18.7], tag: TAG('09'), foot: FOOT + ' ON A SAMPLE FLOOR', one: 'Tell an agent once. It repeats the job.', oneReel: 'Tell an agent once.\nIt repeats the job.',
    beats: [
      { t: [.4, 4.2], kick: 'WORK THAT REPEATS', lines: [['Give a job', 0], ['that comes', 0], ['back.', 1]], sub: '“Check the comments on the launch post every two hours and reply.”' },
      { t: [4.4, 8.4], kick: 'THE AGENT DECIDES', lines: [['It sets the', 0], ['schedule', 0], ['itself.', 1]], sub: 'After a first round, the agent chooses to repeat, every two hours here. Nobody sets a timer.' },
      { t: [8.6, 12.8], kick: 'THE BOARD SHOWS IT', lines: [['The board', 0], ['shows it', 0], ['repeats.', 1]], sub: 'A clock on the wall, “next round in 1 h 59” on the card, a Repeats bar on the task.' },
      { t: [13.0, 17.2], kick: 'ONLY WHEN IT CHANGED', lines: [['Skip the run', 0], ['when nothing', 0], ['changed.', 1]], sub: 'An optional check runs first, without the model, and wakes the agent only when its output changes.' },
    ],
    cards: [
      { img: C + 'repeat-newtask.png', t: [.4, 4.5], wide: { w: 520, x: 1380, y: 500, z: 0, ry: -15, rx: 3 }, reel: { w: 640, x: 540, y: 1200, z: 0, ry: -9, rx: 2 } },
      { img: C + 'repeat-bar.png', t: [4.4, 8.8], wide: { w: 920, x: 1380, y: 480, z: 0, ry: -15, rx: 3 }, reel: { w: 960, x: 540, y: 1180, z: 0, ry: -9, rx: 2 }, ring: { at: [5.6, 8.2], box: [.04, .63, .2, .075] } },
      { img: C + 'repeat-floor.png', t: [8.6, 13.2], wide: { w: 820, x: 1340, y: 440, z: 0, ry: -15, rx: 4 }, reel: { w: 940, x: 540, y: 1130, z: 0, ry: -9, rx: 3 } },
      { img: C + 'repeat-board.png', t: [9.2, 13.2], wide: { w: 560, x: 1560, y: 770, z: 140, ry: -13, rx: 3 }, reel: { w: 600, x: 700, y: 1470, z: 110, ry: -9, rx: 3 } },
      { img: C + 'repeat-round.png', t: [13.0, 17.3], wide: { w: 920, x: 1380, y: 480, z: 0, ry: -15, rx: 3 }, reel: { w: 960, x: 540, y: 1200, z: 0, ry: -9, rx: 2 }, ring: { at: [14.0, 16.8], box: [.04, .15, .36, .06] } },
    ] },
  // 10. Feature: mix harnesses on one floor
  'series-10': { duration: 18.6, end: [15.2, 16.3], tag: TAG('10'), foot: FOOT + ' ON A SAMPLE FLOOR', one: 'Different harnesses, one floor.', oneReel: 'Different harnesses,\none floor.',
    beats: [
      { t: [.4, 4.0], kick: 'ONE FLOOR', lines: [['Mix', 0], ['harnesses', 0], ['on one floor.', 1]], sub: 'Each agent type picks its harness: here Claude Code, Gemini CLI and Codex.' },
      { t: [4.2, 8.0], kick: 'ANY ACP HARNESS', lines: [['Built in,', 0], ['or your own.', 1]], sub: 'Claude Code, Gemini CLI, Codex, OpenCode and Goose, plus custom commands.' },
      { t: [8.2, 12.2], kick: 'A TIER PER HARNESS', lines: [['Map Pro,', 0], ['Standard', 0], ['and Lite.', 1]], sub: 'ACP has no tiers, so you choose the model each tier runs on each harness.' },
      { t: [12.4, 14.9], kick: 'BY TIER, OR BY NAME', lines: [['Pick a tier,', 0], ['or a model.', 1]], sub: 'A tier turns into a model each time a task starts.' },
    ],
    cards: [
      { img: C + 'harness-types.png', t: [.4, 4.2], wide: { w: 600, x: 1380, y: 500, z: 0, ry: -15, rx: 3 }, reel: { w: 760, x: 540, y: 1200, z: 0, ry: -9, rx: 2 } },
      { img: C + 'harness-page.png', t: [4.1, 8.3], wide: { w: 960, x: 1390, y: 480, z: 0, ry: -15, rx: 3 }, reel: { w: 960, x: 540, y: 1190, z: 0, ry: -9, rx: 2 } },
      { img: C + 'harness-tiers.png', t: [8.1, 12.5], wide: { w: 640, x: 1380, y: 480, z: 0, ry: -15, rx: 3 }, reel: { w: 720, x: 540, y: 1200, z: 0, ry: -9, rx: 2 } },
      { img: C + 'harness-people.png', t: [11.3, 15.0], wide: { w: 860, x: 1390, y: 520, z: 0, ry: -15, rx: 3 }, reel: { w: 960, x: 540, y: 1200, z: 0, ry: -9, rx: 2 } },
    ] },
  // 12. Feature: watch an agent test in its own browser
  'series-12': { duration: 18.6, end: [15.2, 16.3], tag: TAG('12'), foot: FOOT + ' ON A SAMPLE PROJECT', one: 'Watch your agent test your app.', oneReel: 'Watch your agent\ntest your app.',
    beats: [
      { t: [.4, 4.2], kick: 'THE SIDE PANE', lines: [['Watch the', 0], ['agent test,', 0], ['live.', 1]], sub: 'It clicks through your app in a browser of its own. You watch it in the side pane.' },
      { t: [4.4, 8.4], kick: 'TAGGED WITH ITS NAME', lines: [['Every tab', 0], ['says who', 0], ['opened it.', 1]], sub: 'The agent’s name sits on the tab, so you know whose browser you are watching.' },
      { t: [8.6, 12.6], kick: 'ON THE TASK TOO', lines: [['Or watch it', 0], ['in the task’s', 0], ['Browser tab.', 1]], sub: 'A live dot while it works, the page’s address, and “Watch only”: the agent drives.' },
      { t: [12.8, 14.9], kick: 'ONE BROWSER PER TASK', lines: [['Each task', 0], ['gets its own.', 1]], sub: 'A headless test browser with its own profile.' },
    ],
    cards: [
      { img: C + 'browser-pane-a.png', t: [.4, 4.5], wide: { w: 1000, x: 1380, y: 500, z: 0, ry: -15, rx: 3 }, reel: { w: 980, x: 540, y: 1200, z: 0, ry: -9, rx: 2 } },
      { img: C + 'browser-pane-b.png', t: [4.4, 8.7], wide: { w: 1000, x: 1380, y: 500, z: 0, ry: -15, rx: 3 }, reel: { w: 980, x: 540, y: 1200, z: 0, ry: -9, rx: 2 }, ring: { at: [5.4, 8.2], box: [.672, .07, .165, .058] } },
      { img: C + 'browser-tab-applied.png', t: [8.6, 12.9], wide: { w: 900, x: 1380, y: 480, z: 0, ry: -15, rx: 3 }, reel: { w: 960, x: 540, y: 1180, z: 0, ry: -9, rx: 2 } },
      { img: C + 'browser-tab-done.png', t: [12.7, 15.0], wide: { w: 900, x: 1380, y: 480, z: 0, ry: -15, rx: 3 }, reel: { w: 960, x: 540, y: 1180, z: 0, ry: -9, rx: 2 } },
    ] },
};
