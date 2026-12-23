import { cmd, snapshot } from './lib.mjs';
// node setup2.mjs [empty]  -- a staffed floor by default; "empty" leaves the floor without a team (hire it on screen)
let s = await snapshot();
const floorId = s.floors[0].id;
if (process.argv[2] === 'empty') {
  await cmd('floors.skipInterview', { floorId, found: 'A small online shop: catalogue, cart and checkout.' });
  for (const name of ['Product', 'Engineering', 'Quality']) await cmd('departments.add', { floorId, name });
} else {
  await cmd('floors.setUp', { floorId, found: 'A small online shop: catalogue, cart and checkout.', team: {
    hires: [
      { agentTypeId: 'product-owner', department: 'Product', reason: 'Leads each change' },
      { agentTypeId: 'tech-lead', department: 'Product', reason: 'Shapes the design' },
      { agentTypeId: 'software-engineer', department: 'Engineering', reason: 'Builds it' },
      { agentTypeId: 'code-reviewer', department: 'Quality', reason: 'Second pair of eyes' },
      { agentTypeId: 'automation-qa', department: 'Quality', reason: 'Proves it works' },
    ],
    autonomy: { preset: 'balanced', reason: 'Edits on its own, asks for the risky steps' },
  }});
}
await cmd('rules.add', { kind: 'check', title: 'No whitespace errors in the diff', text: 'git diff --check main...HEAD', floorId });
s = await snapshot();
console.log(s.staff.length, 'people');
