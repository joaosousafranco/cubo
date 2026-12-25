import { cmd, snapshot } from './lib.mjs';
const D = process.env.DEMO_DIR;
if (!D) throw new Error('Set DEMO_DIR to the private folder reset.sh printed (see ../README.md).');
const NODE = `${D}/bin/node`;
for (const name of ['Local agent A', 'Local agent B', 'Local agent C'])
  await cmd('harnesses.create', { name, description: 'A demo ACP agent that answers without a model', command: NODE, args: [`${D}/scripts/demo-acp-agent.mts`], env: { DEMO_SCRIPT: `${D}/scripts/demo-script.json` }, modeMap: { manual: 'ask', plan: 'plan', streamlined: 'auto', yolo: 'auto' } });
let s = await snapshot();
const hid = Object.fromEntries(s.harnesses.map(h => [h.name, h.id]));
await cmd('settings.update', { officeHarnessId: hid['Local agent A'], finishOnItsOwn: false, defaultRunMode: 'streamlined' });
const map = { 'product-owner': 'Local agent A', 'tech-lead': 'Local agent B', 'software-engineer': 'Local agent C', 'code-reviewer': 'Local agent A', 'automation-qa': 'Local agent B', 'functional-qa':'Local agent B', 'product-marketer': 'Local agent A', 'customer-success': 'Local agent B', 'documentation-producer': 'Local agent C' };
for (const t of s.agentTypes) {
  if (!map[t.id]) continue;
  await cmd('agentTypes.update', { agentTypeId: t.id, title: t.title, description: t.description, instructions: t.instructions, harnessId: hid[map[t.id]], defaultRunMode: t.defaultRunMode, tools: t.tools, skills: t.skills, recurrent: t.recurrent, mayWrite: t.mayWrite, mayRun: t.mayRun });
}
if (process.env.DEMO_NO_FLOOR) process.exit(0);   // the docs overview video adds its floor on screen
const f = await cmd('floors.open', { path: `${D}/demo/harbor-shop`, name: 'Harbor Shop' });
console.log(JSON.stringify(f).slice(0, 600));
