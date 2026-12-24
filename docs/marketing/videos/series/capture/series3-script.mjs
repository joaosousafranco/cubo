// Writes demo-script.json for series clips 9 (repeat), 10 (harnesses) and 12 (test browser): what the demo ACP agent does for each task.
// The agent content is scripted; everything else (the repeat, the approval of its check, the test browser and the Browser tab) is the real office. See ../../README.md.
const D = process.env.DEMO_DIR;
if (!D) throw new Error('Set DEMO_DIR to the private folder (see ../../README.md).');
import { writeFileSync } from 'node:fs';
const steps = [
  // clip 9: the Community Manager decides to repeat the job; the check prints how many comments there are, so a round runs only when it changed
  { match: 'Check the comments on the launch post every two hours', title: 'Launch post comments',
    plan: ['Read the comments', 'Reply to them', 'Schedule the next rounds'],
    tools: [{ title: 'Read comments/launch-post.md', kind: 'read', ms: 1500 }, { title: 'Draft replies/launch-post.md', kind: 'edit', ms: 1800 }],
    say: 'Three comments so far, three replies drafted.\n\nComments keep coming, so I will check again every two hours.',
    then: { call: [{ tool: 'schedule_repeat', args: { instruction: 'Read comments/launch-post.md. Draft a reply to each comment that has none yet in replies/launch-post.md: thank the person, answer, point to the repository. If there is nothing new, say so.', everySeconds: 7200, check: 'wc -l < comments/launch-post.md' } }] } },
  { match: '[Scheduled run', say: 'Round done: two new comments, both answered in replies/launch-post.md.', tools: [{ title: 'Read comments/launch-post.md', kind: 'read', ms: 1500 }, { title: 'Draft replies/launch-post.md', kind: 'edit', ms: 1500 }] },
  // clip 12: the QA tests the cart in its own browser
  { match: 'Test the cart page in the browser', title: 'Test the cart page',
    plan: ['Open the shop', 'Add products', 'Try the discount code', 'Report'],
    tools: [{ title: 'Read src/cart.ts', kind: 'read', ms: 1200 }],
    browser: [
      { title: 'Open http://localhost:4733', goto: 'http://localhost:4733', ms: 3200 },
      { title: 'Click “Add to cart” on the Harbor mug', click: '#add-mug', ms: 3000 },
      { title: 'Click “Add to cart” on the Dock cap', click: '#add-cap', ms: 3000 },
      { title: 'Type the code HARBOR10', fill: ['#code', 'HARBOR10'], ms: 3000 },
      { title: 'Click “Apply”', click: '#apply', ms: 4000 },
    ],
    say: 'The cart works: two products add up to 49.00, HARBOR10 takes 10% off and the total shows 44.10.',
    ms: 1500 },
  { match: '*', say: 'Done.' },
];
writeFileSync(`${D}/scripts/demo-script.json`, JSON.stringify(steps, null, 1));
