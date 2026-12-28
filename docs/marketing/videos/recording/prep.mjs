// node prep.mjs review | attention : brings a fresh floor to the state a clip starts from
import { cmd, snapshot } from './lib.mjs';
const mode = process.argv[2];
const until = async (test, what) => { for (let i = 0; i < 240; i++) { const s = await snapshot(); const r = test(s); if (r) return r; await new Promise((r) => setTimeout(r, 500)); } throw new Error('timeout: ' + what); };
let s = await snapshot();
const floorId = s.floors[0].id;
const person = (type) => s.staff.find((p) => p.agentTypeId === type);
await cmd('tasks.create', { floorId, prompt: 'Let customers apply a discount code at checkout', target: { kind: 'person', staffId: person('product-owner').id } });
const waiting = await until((s) => s.tasks.find((t) => t.status === 'waiting'), 'engineer asks');
const full = await snapshot();
const ask = JSON.stringify(full.tasks.find((t) => t.id === waiting.id)).slice(0, 0);
const opt = waiting.pendingPermission?.options?.find((o) => o.kind === 'allow_once') ?? { id: 'allow' };
console.log('answering', waiting.id, JSON.stringify(Object.keys(waiting)).slice(0, 300));
console.log(JSON.stringify(await cmd('tasks.answer', { taskId: waiting.id, cardId: waiting.pendingPermission.id, optionId: opt.id })));
await until((s) => s.tasks.find((t) => t.review), 'review packet');
if (mode === 'attention') {
  await cmd('tasks.create', { floorId, prompt: 'Show how much more to spend for free shipping on the cart page', target: { kind: 'person', staffId: person('software-engineer').id } });
  await until((s) => s.tasks.find((t) => t.status === 'waiting' && t.title.includes('shipping')) , 'second approval');
}
console.log('state ready:', mode);
