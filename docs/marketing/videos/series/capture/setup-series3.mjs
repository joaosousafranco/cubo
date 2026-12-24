// Staffs the floors for series clips 9, 10 and 12 (after setup-series.mjs for `repeat`, after setup1.mjs for the others): node setup-series3.mjs <repeat|harness|browser>
//   repeat:  lets the Community Manager run commands, so the check of its repeat is asked of the user
//   harness: a product owner, a software engineer and an automation QA, each agent type on a different built-in harness
//   browser: a product owner and an automation QA (it has the browser tool)
import { cmd, snapshot } from './lib.mjs';
const part = process.argv[2];
let s = await snapshot();
const floorId = s.floors[0].id;
if (part === 'repeat') {   // the Community Manager may run a command, so its repeat's check is asked of the user (an agent type that may not run is refused)
  const t = s.agentTypes.find((a) => a.title === 'Community Manager');
  await cmd('agentTypes.update', { agentTypeId: t.id, title: t.title, description: t.description, instructions: t.instructions, harnessId: t.harnessId, defaultRunMode: t.defaultRunMode, tools: t.tools, skills: t.skills, recurrent: t.recurrent, mayWrite: t.mayWrite, mayRun: true });
  process.exit(0);
}
const hid = Object.fromEntries(s.harnesses.map((h) => [h.name, h.id]));
if (part === 'harness') {
  const map = { 'product-owner': 'Claude Code', 'software-engineer': 'Gemini CLI', 'automation-qa': 'Codex' };
  for (const t of s.agentTypes) if (map[t.id]) await cmd('agentTypes.update', { agentTypeId: t.id, title: t.title, description: t.description, instructions: t.instructions, harnessId: hid[map[t.id]], defaultRunMode: t.defaultRunMode, tools: t.tools, skills: t.skills, recurrent: t.recurrent, mayWrite: t.mayWrite, mayRun: t.mayRun });
}
const hires = { harness: ['product-owner', 'software-engineer', 'automation-qa'], browser: ['product-owner', 'automation-qa'] }[part];
if (!hires) throw new Error('part: harness or browser');
await cmd('floors.setUp', { floorId, found: 'A small online shop: catalogue, cart and checkout.', team: {
  hires: hires.map((agentTypeId) => ({ agentTypeId, department: { 'product-owner': 'Product', 'software-engineer': 'Engineering', 'automation-qa': 'Quality' }[agentTypeId], reason: 'On the team' })),
  autonomy: { preset: 'balanced', reason: 'Edits on its own, asks for the risky steps' } } });
s = await snapshot();
console.log(s.staff.map((p) => p.name + ' ' + p.agentTypeId).join(', '));
console.log(JSON.stringify(s.agentTypes.find((t) => t.id === 'automation-qa').tools));
