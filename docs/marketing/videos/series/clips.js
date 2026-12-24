// The series clips as data (see scene.html). Wide is 1920x1080 (headline on the left, cards on the right); reel is 1080x1920
// (headline on top, cards below, clear of Instagram's bars).
//
// A clip is a list of beats, one idea each, played in order. A beat: d (seconds on screen), kick, lines ([text, accent]), sub,
// foot (optional, else the clip's), and its cards. A card: img; w: [wide, reel] width in px; wide / reel: pose overrides
// {x, y, z, ry, rx}; at: seconds into the beat it arrives (default 0); span: how many beats it stays (default 1); until: seconds
// into the beat it leaves; focus: [{ at: [from, to] seconds into the beat, box: [x, y, w, h] as fractions of the card, zoom
// (false: highlight only), pad, max (largest zoom) }].
//
// The pace rule (README, "Series clips"): every beat holds its caption long enough to read it at about 2.5 words a second plus
// 1.5 s, after it has come in, so d >= words(lines + sub) / 2.5 + 1.5 + 0.7. render.mjs warns when a beat is shorter.
const C = 'assets/cards/', O = '../motion/assets/cards/', P = 'assets/proof/';
const TAG = (n) => `ONE THING CUBO DOES · ${n}`;
const FOOT = 'REAL UI · DEMO AGENTS';
const GAP = .45, START = .2, ENDCARD = 3.2;
const POSE = { wide: { x: 1410, y: 515, z: 0, ry: -12, rx: 3 }, reel: { x: 540, y: 1230, z: 0, ry: -7, rx: 2 } };

function timeline(clip) {
  if (clip.built) return clip;
  let s = START;
  const starts = clip.beats.map((b) => { const t0 = s; s += b.d + GAP; return t0; });
  const beats = clip.beats.map((b, i) => {
    const t0 = starts[i], t1 = t0 + b.d;
    const cards = (b.cards || []).map((c) => {
      const last = Math.min(clip.beats.length - 1, i + (c.span || 1) - 1);
      const tin = Math.max(0, t0 + (c.at || 0) - .4), tout = c.until !== undefined ? t0 + c.until : starts[last] + clip.beats[last].d + .5;
      return { img: c.img, t: [tin, tout],
        wide: { ...POSE.wide, ...(c.wide || {}), w: c.w[0] }, reel: { ...POSE.reel, ...(c.reel || {}), w: c.w[1] },
        focus: (c.focus || []).map((f) => ({ ...f, t: [t0 + f.at[0], t0 + f.at[1]] })) };
    });
    return { ...b, t: [t0, t1], foot: b.foot || clip.foot, cards };
  });
  const L = beats[beats.length - 1].t[1];
  const end = [L + GAP, L + GAP + .9];
  return { ...clip, beats, end, duration: Math.round((end[0] + ENDCARD) * 10) / 10, built: true };
}

const CLIPS = {
  // 1. Use case: a marketing team runs this launch, and the real result
  'series-01': { tag: TAG('01'), foot: FOOT + ' ON A SAMPLE FLOOR', music: 30, one: 'Any work you can describe, you can staff.', oneReel: 'Any work you can describe,\nyou can staff.',
    beats: [
      { d: 7.8, kick: 'NOT ONLY CODE', lines: [['A marketing', 0], ['team runs', 0], ['this launch.', 1]], sub: 'A director, a writer and a community manager.',
        cards: [{ img: C + 'launch-idle.png', w: [860, 980], reel: { y: 1220 },
          focus: [{ at: [1.4, 4.5], box: [.11, .25, .43, .45] }, { at: [4.8, 7.6], box: [.52, .55, .41, .35] }] }] },
      { d: 6.8, kick: 'THE TASK', lines: [['Give it', 0], ['one task.', 1]], sub: '“Plan the launch posts and answer comments.”',
        cards: [{ img: C + 'launch-newtask.png', w: [520, 600],
          focus: [{ at: [1.3, 3.9], box: [.03, .11, .88, .17] }, { at: [4.1, 6.6], box: [.03, .505, .94, .06] }] }] },
      { d: 8.0, kick: 'THE WORK', lines: [['The director', 0], ['splits', 0], ['the work.', 1]], sub: 'Post to the writer, replies to the community manager.',
        cards: [{ img: C + 'launch-working.png', w: [860, 1000], wide: { y: 470 }, reel: { y: 1170 },
            focus: [{ at: [1.4, 4.2], box: [.26, .24, .73, .44] }] },
          { img: C + 'launch-wall.png', w: [400, 540], at: 3.8, wide: { x: 1180, y: 790, z: 140 }, reel: { x: 540, y: 1470, z: 120 },
            focus: [{ at: [5.0, 7.8], box: [.04, .3, .92, .64], max: 1.7 }] }] },
      { d: 7.0, kick: 'YOUR REVIEW', lines: [['A draft', 0], ['for your', 0], ['review.', 1]], sub: 'Nothing goes out until you approve it.',
        cards: [{ img: C + 'launch-summary.png', w: [820, 980], wide: { y: 330 }, reel: { y: 1060 },
            focus: [{ at: [1.3, 3.7], box: [.025, .455, .66, .22] }] },
          { img: C + 'launch-post.png', w: [820, 980], at: 3.2, wide: { x: 1450, y: 700, z: 120 }, reel: { y: 1430, z: 100 },
            focus: [{ at: [4.3, 6.8], box: [.0, .35, .8, .54] }] }] },
      { d: 7.8, kick: 'THE REAL ONE', lines: [['Cubo’s own', 0], ['launch post', 0], ['went live.', 1]], sub: 'Its marketing director wrote it. Published after approval.', foot: 'THE REAL LAUNCH POST · LINKEDIN · 23 DEC',
        cards: [{ img: P + 'linkedin-post-crop.png', w: [430, 380], reel: { y: 1225 },
          focus: [{ at: [1.4, 4.6], box: [.02, .405, .96, .112], max: 2.3 }, { at: [4.9, 7.6], box: [.01, .925, .98, .072], max: 2.3 }] }] },
      { d: 7.8, kick: 'HOW IT DID', lines: [['Real reach,', 0], ['real numbers.', 1]], sub: '416 impressions, 187 people reached, 131 video views, 19 engagements.', foot: 'REAL LINKEDIN ANALYTICS · THE LAUNCH POST',
        cards: [{ img: P + 'linkedin-analytics-crop.png', w: [440, 400], reel: { y: 1225 },
          focus: [{ at: [1.4, 4.4], box: [.0, .0, 1, .48], max: 2.3 }, { at: [4.7, 7.6], box: [.0, .675, 1, .325], max: 2.3 }] }] },
      { d: 7.8, kick: 'MEASURED IN CUBO', lines: [['Tracked', 0], ['on its', 0], ['own floor.', 1]], sub: 'A live growth dashboard, an app on its floor.', foot: 'THE REAL GROWTH DASHBOARD · A CUBO APP',
        cards: [{ img: P + 'dashboard-intent-scorecard.png', w: [880, 1000], wide: { y: 360 }, reel: { y: 1080 },
            focus: [{ at: [1.3, 4.2], box: [.07, .32, .43, .5], max: 2 }] },
          { img: P + 'dashboard-numbers.png', w: [860, 1000], at: 3.9, wide: { x: 1450, y: 700, z: 120 }, reel: { y: 1430, z: 100 },
            focus: [{ at: [5.0, 7.6], box: [.07, .11, .52, .43], max: 2 }] }] },
    ] },
  // 2. Feature: the review desk (16:9 is ../the-review-desk.mp4, 9:16 series-02-review-desk-9x16.mp4)
  'series-02': { tag: TAG('02'), foot: FOOT + ' ON A SAMPLE PROJECT', music: 44.444, one: 'Finished work arrives with its diff and checks.', oneReel: 'Finished work arrives\nwith its diff and checks.',
    beats: [
      { d: 7.8, kick: 'THE REVIEW DESK', lines: [['Finished work', 0], ['comes to', 0], ['you.', 1]], sub: 'As one packet: who did it, and a summary.',
        cards: [{ img: O + 'packet.png', w: [660, 900], span: 2, reel: { y: 1240 },
          focus: [{ at: [1.4, 7.4], box: [.0, .0, .63, .37] }, { at: [9.5, 15.3], box: [.0, .42, .6, .11], pad: .02 }] }] },
      { d: 7.4, kick: 'THE CHECKS', lines: [['The checks', 0], ['the office', 0], ['ran.', 1]], sub: 'Each one with its result and its command.',
        cards: [] },
      { d: 7.0, kick: 'THE DIFF', lines: [['Read every', 0], ['change.', 1]], sub: 'Each file opens as a diff, line by line.',
        cards: [{ img: O + 'diffmerge.png', w: [660, 900], span: 3, reel: { y: 1240 },
          focus: [{ at: [1.3, 6.8], box: [.0, .1, .66, .36] }, { at: [8.6, 14.0], box: [.01, .615, .7, .05], pad: .05 }, { at: [16.0, 22.4], box: [.27, .9, .62, .062], pad: .05 }] }] },
      { d: 7.0, kick: 'LINE COMMENTS', lines: [['Comment on', 0], ['any line.', 1]], sub: 'Your comments go back with your request.' },
      { d: 8.4, kick: 'YOUR DECISION', lines: [['Merge it,', 0], ['or ask for a', 0], ['pull request.', 1]], sub: 'Or keep the branch, or drop it.' },
    ] },
  // 3. Use case: not only code, a plain folder of documents
  'series-03': { tag: TAG('03'), foot: FOOT + ' ON A SAMPLE FOLDER', music: 8.889, one: 'Any folder can be a floor.',
    beats: [
      { d: 8.2, kick: 'NOT ONLY CODE', lines: [['A floor is', 0], ['just a', 0], ['folder.', 1]], sub: 'Documents, no git. People with roles work on them.',
        cards: [{ img: C + 'fit-idle.png', w: [860, 980],
          focus: [{ at: [1.5, 7.8], box: [.16, .29, .7, .58] }] }] },
      { d: 7.0, kick: 'THE TASK', lines: [['Give it', 0], ['a task.', 1]], sub: '“Update the pricing section of the proposal.”',
        cards: [{ img: C + 'fit-newtask.png', w: [520, 600],
          focus: [{ at: [1.3, 4.0], box: [.03, .11, .88, .17] }, { at: [4.2, 6.8], box: [.03, .505, .94, .06] }] }] },
      { d: 7.6, kick: 'TWO TASKS', lines: [['Two tasks,', 0], ['two copies.', 1]], sub: 'Each works on its own copy of the folder.',
        cards: [{ img: C + 'fit-floor-ready.png', w: [860, 980], span: 2,
          focus: [{ at: [1.4, 7.4], box: [.11, .565, .62, .3] }, { at: [8.6, 11.4], box: [.38, .22, .43, .19] }] }] },
      { d: 7.0, kick: 'BACK FOR REVIEW', lines: [['Both come', 0], ['back ready.', 1]], sub: 'Nothing in the folder changes yet.',
        cards: [{ img: C + 'fit-ready.png', w: [380, 520], at: 3.4, wide: { x: 1640, y: 640, z: 140 }, reel: { x: 760, y: 1400, z: 120 },
          focus: [{ at: [4.4, 6.8], box: [.03, .33, .6, .48], max: 1.8 }] }] },
      { d: 7.2, kick: 'SEE THE CHANGE', lines: [['Read the', 0], ['diff first.', 1]], sub: 'Marked “Own copy”: the pricing, line by line.',
        cards: [{ img: C + 'fit-diff.png', w: [760, 960], span: 2, wide: { y: 470 }, reel: { y: 1180 },
          focus: [{ at: [1.3, 3.6], box: [.0, .0, .4, .1], pad: .05 }, { at: [3.9, 7.0], box: [.0, .67, .45, .18] }] }] },
      { d: 7.4, kick: 'WHEN YOU ACCEPT', lines: [['Accept writes', 0], ['it to the', 0], ['folder.', 1]], sub: 'Or request changes, or drop it.',
        cards: [{ img: C + 'fit-accept.png', w: [720, 900], at: .4, wide: { x: 1440, y: 760, z: 140 }, reel: { y: 1480, z: 120 },
          focus: [{ at: [1.6, 7.2], box: [.755, .69, .13, .22], pad: .06 }] }] },
    ] },
  // 4. Feature: the attention center, one bell for all your agents
  'series-04': { tag: TAG('04'), foot: FOOT + ' ON A SAMPLE FLOOR', music: 60, one: 'One bell for all your agents.', oneReel: 'One bell for\nall your agents.',
    beats: [
      { d: 8.2, kick: 'THE ATTENTION CENTER', lines: [['One bell for', 0], ['all your', 0], ['agents.', 1]], sub: 'The bell lights up when an agent needs you.',
        cards: [{ img: C + 'attention-floor.png', w: [1000, 1000], reel: { y: 1200 },
          focus: [{ at: [1.5, 4.6], box: [.735, .01, .035, .075], pad: .1 }, { at: [4.9, 8.0], box: [.4, .78, .22, .22], pad: .03 }] }] },
      { d: 7.8, kick: 'DECIDE', lines: [['Only what', 0], ['waits on you.', 1]], sub: 'An approval, a question, or finished work to review.',
        cards: [{ img: C + 'attention-decide.png', w: [640, 800],
          focus: [{ at: [1.3, 4.4], box: [.0, .22, 1, .35], pad: .02 }, { at: [4.7, 7.6], box: [.0, .6, .5, .33], pad: .03 }] }] },
      { d: 7.8, kick: 'FOR LATER', lines: [['Updates and', 0], ['Health can', 0], ['wait.', 1]], sub: 'Who joined, what finished, what the office fixed.',
        cards: [{ img: C + 'attention-updates.png', w: [600, 760], until: 4.6,
            focus: [{ at: [1.2, 3.8], box: [.0, .27, 1, .42], pad: .02 }] },
          { img: C + 'attention-health.png', w: [640, 800], at: 4.0,
            focus: [{ at: [5.0, 7.6], box: [.02, .8, .74, .17], pad: .02 }] }] },
      { d: 7.0, kick: 'ONE CLICK', lines: [['Click', 0], ['Allow.', 1]], sub: 'The agent carries on, right where it stopped.',
        cards: [{ img: C + 'attention-decide.png', w: [640, 800],
          focus: [{ at: [1.2, 6.8], box: [.07, .465, .12, .08], pad: .08 }] }] },
      { d: 7.0, kick: 'NOTHING BLOCKS', lines: [['Nothing', 0], ['blocks anyone.', 1]], sub: 'Its work lands in review with the rest.',
        cards: [{ img: C + 'attention-allowed.png', w: [640, 800],
          focus: [{ at: [1.2, 3.8], box: [.02, .235, .76, .07], pad: .02 }, { at: [4.1, 6.8], box: [.0, .4, .5, .3], pad: .03 }] }] },
    ] },
};
