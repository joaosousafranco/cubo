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
};
