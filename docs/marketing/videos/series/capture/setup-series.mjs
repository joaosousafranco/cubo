// Sets up the demo office for the series clips: demo agent harnesses, three marketing agent types, a staffed git floor "Launch"
// and a plain-folder floor "Fit-out". Run by reset-series.sh from $DEMO_DIR/scripts.
import { cmd, snapshot } from './lib.mjs';
const D = process.env.DEMO_DIR;
if (!D) throw new Error('Set DEMO_DIR to the private folder (see ../../README.md).');
const NODE = `${D}/bin/node`;
for (const name of ['Local agent A', 'Local agent B', 'Local agent C'])
  await cmd('harnesses.create', { name, description: 'A demo ACP agent that answers without a model', command: NODE, args: [`${D}/scripts/demo-acp-agent.mts`], env: { DEMO_SCRIPT: `${D}/scripts/demo-script.json` }, modeMap: { manual: 'ask', plan: 'plan', streamlined: 'auto', yolo: 'auto' } });
let s = await snapshot();
const hid = Object.fromEntries(s.harnesses.map((h) => [h.name, h.id]));
await cmd('settings.update', { officeHarnessId: hid['Local agent A'], finishOnItsOwn: false, defaultRunMode: 'streamlined' });
const types = [
  ['Growth & Marketing Director', 'Plans the launch and hands the work to the team.', 'Local agent A'],
  ['Content Writer', 'Writes posts, articles and release notes as drafts for approval.', 'Local agent B'],
  ['Community Manager', 'Answers comments and keeps the community moving.', 'Local agent C'],
];
for (const [title, description, h] of types)
  await cmd('agentTypes.create', { title, description, instructions: description, harnessId: hid[h], defaultRunMode: 'streamlined', mayWrite: true, mayRun: false });
s = await snapshot();
const typeId = (t) => s.agentTypes.find((a) => a.title === t)?.id;
console.log(JSON.stringify(s.agentTypes.map((a) => [a.id, a.title])));
const pe = typeId('Growth & Marketing Director'), cw = typeId('Content Writer'), cm = typeId('Community Manager');
const f1 = await cmd('floors.open', { path: `${D}/demo/launch`, name: 'Launch' });
const f2 = await cmd('floors.open', { path: `${D}/demo/fit-out`, name: 'Fit-out' });
s = await snapshot();
const [launch, fit] = [s.floors.find((f) => f.name === 'Launch'), s.floors.find((f) => f.name === 'Fit-out')];
await cmd('floors.setUp', { floorId: launch.id, found: 'The launch of an open-source product: posts, replies, metrics.', team: {
  hires: [{ agentTypeId: pe, department: 'Marketing', reason: 'Leads the launch' }, { agentTypeId: cw, department: 'Marketing', reason: 'Writes the posts' }, { agentTypeId: cm, department: 'Community', reason: 'Answers the comments' }],
  autonomy: { preset: 'balanced', reason: 'Edits on its own, asks for the risky steps' } } });
await cmd('floors.setUp', { floorId: fit.id, found: 'Documents for a café fit-out: proposal, contract, notes.', team: {
  hires: [{ agentTypeId: cw, department: 'Documents', reason: 'Edits the documents' }, { agentTypeId: cm, department: 'Documents', reason: 'Checks the details' }],
  autonomy: { preset: 'balanced', reason: 'Edits on its own, asks for the risky steps' } } });
s = await snapshot();
const rename = { [pe]: 'Grace Murray', [cw]: 'Maya Angelou', [cm]: 'Dale Carnegie' };
for (const p of s.staff) if (rename[p.agentTypeId] && p.floorId === launch.id) await cmd('staff.update', { staffId: p.id, name: rename[p.agentTypeId] });
s = await snapshot();
console.log(JSON.stringify(s.floors.map((f) => [f.id, f.name])), JSON.stringify(s.staff.map((p) => [p.floorId, p.name, p.agentTypeId])));
await cmd('rules.add', { kind: 'check', title: 'No whitespace errors in the diff', text: 'git diff --check main...HEAD', floorId: launch.id });
