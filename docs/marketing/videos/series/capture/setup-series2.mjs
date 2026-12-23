// Staffs the Harbor Shop floor for series clips 5, 6 and 8 (after setup1.mjs): node setup-series2.mjs <race|team|rewind>
//   race:   a product owner and three software engineers (a race of 3 needs three people), checks that tell the attempts apart
//   team:   a product owner and one software engineer only, so the reviewer and the QA are hired on the spot
//   rewind: one software engineer
import { cmd, snapshot } from './lib.mjs';
const part = process.argv[2];
let s = await snapshot();
const floorId = s.floors[0].id;
const hires = { race: ['product-owner', 'software-engineer', 'software-engineer', 'software-engineer'], team: ['product-owner', 'software-engineer'], rewind: ['software-engineer'] }[part];
if (!hires) throw new Error('part: race, team or rewind');
await cmd('floors.setUp', { floorId, found: 'A small online shop: catalogue, cart and checkout.', team: {
  hires: hires.map((agentTypeId) => ({ agentTypeId, department: agentTypeId === 'product-owner' ? 'Product' : 'Engineering', reason: agentTypeId === 'product-owner' ? 'Leads each change' : 'Builds it' })),
  autonomy: { preset: 'balanced', reason: 'Edits on its own, asks for the risky steps' } } });
await cmd('rules.add', { kind: 'check', title: 'No whitespace errors in the diff', text: 'git diff --check main...HEAD', floorId });
if (part === 'race') await cmd('rules.add', { kind: 'check', title: 'Tests come with the change', text: "git diff --name-only main...HEAD | grep -q '[.]test[.]'", floorId });
s = await snapshot();
console.log(s.staff.map((p) => p.name + ' ' + p.agentTypeId).join(', '));
