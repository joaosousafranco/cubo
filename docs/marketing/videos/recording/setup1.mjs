import { cmd, snapshot } from './lib.mjs';
const NODE = '/tmp/demo-bin/node';
for (const name of ['Local agent A', 'Local agent B', 'Local agent C'])
  await cmd('harnesses.create', { name, description: 'A demo ACP agent that answers without a model', command: NODE, args: ['/tmp/demo-scripts/demo-acp-agent.mts'], env: { DEMO_SCRIPT: '/tmp/demo-scripts/demo-script.json' }, modeMap: { manual: 'ask', plan: 'plan', streamlined: 'auto', yolo: 'auto' } });
let s = await snapshot();
const hid = Object.fromEntries(s.harnesses.map(h => [h.name, h.id]));
await cmd('settings.update', { officeHarnessId: hid['Local agent A'], finishOnItsOwn: false, defaultRunMode: 'streamlined' });
const map = { 'product-owner': 'Local agent A', 'tech-lead': 'Local agent B', 'software-engineer': 'Local agent C', 'code-reviewer': 'Local agent A', 'automation-qa': 'Local agent B', 'functional-qa':'Local agent B' };
for (const t of s.agentTypes) {
  if (!map[t.id]) continue;
  await cmd('agentTypes.update', { agentTypeId: t.id, title: t.title, description: t.description, instructions: t.instructions, harnessId: hid[map[t.id]], defaultRunMode: t.defaultRunMode, tools: t.tools, skills: t.skills, recurrent: t.recurrent, mayWrite: t.mayWrite, mayRun: t.mayRun });
}
const f = await cmd('floors.open', { path: '/tmp/demo/harbor-shop', name: 'Harbor Shop' });
console.log(JSON.stringify(f).slice(0, 600));
