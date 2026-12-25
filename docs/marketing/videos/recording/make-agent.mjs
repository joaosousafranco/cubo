// Builds demo-acp-agent.mts from the repo's fake ACP agent: same agent, plus a scripted "demo" layer
// (named steps, realistic file content, pauses) read from demo-script.json. Nothing else changes.
import { readFileSync, writeFileSync } from 'node:fs';
const src = readFileSync(process.argv[2], 'utf8');
let out = src;
const must = (needle, repl) => { if (!out.includes(needle)) throw new Error('missing ' + needle); out = out.replace(needle, repl); };

must("import * as acp from '@agentclientprotocol/sdk';", `import * as acp from '@agentclientprotocol/sdk';
import { readFileSync as demoRead, writeFileSync as demoWrite } from 'node:fs';

type DemoAct = { title: string; goto?: string; click?: string; fill?: [string, string]; ms?: number };
type DemoStep = { match: string; oracle?: string; repeat?: boolean; browser?: DemoAct[]; title?: string; usage?: number; variants?: Partial<DemoStep>[]; tools?: { title: string; kind: string; ms?: number }[]; plan?: string[]; say?: string; ms?: number;
  then?: { call?: { tool: string; args: Record<string, unknown> }[]; write?: { path: string; content: string }[]; commit?: boolean; permission?: { title: string; kind?: string; yes: string; no: string } } };
const demoSteps = (): DemoStep[] => JSON.parse(demoRead(process.env.DEMO_SCRIPT ?? 'demo-script.json', 'utf8'));
const demoUsed = new Set<string>();
const demoSleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
// A step with variants (for a race: the same task, a different answer each attempt). Each session claims the next free variant of a step by creating a marker file.
const demoVariant = (step: DemoStep, why = ''): DemoStep => {
  if (!step.variants?.length || why.includes(' The user gave the office this task:')) return step; // not the office's own one-shot questions (the playbook pick)
  for (let i = 0; i < step.variants.length; i++) {
    try { demoWrite(demoMarker(step, i), why, { flag: 'wx' }); return { ...step, ...step.variants[i] }; } catch { /* taken */ }
  }
  return { ...step, ...step.variants[step.variants.length - 1] };
};
const demoMarker = (step: DemoStep, i: number) => (process.env.DEMO_SCRIPT ?? 'demo-script.json') + '.variant-' + Buffer.from(step.match).toString('hex').slice(0, 24) + '-' + i;
// Drives the task's own test browser (the 'browser' tool server the office gave the session) over CDP, as the agent's browser tool would: a page opens in that Chrome, the office shows it live.
const demoBrowse = async (sessionId: string, acts: DemoAct[], say: (u: acp.SessionUpdate) => Promise<void>, turn: number) => {
  const entry = (toolServers.get(sessionId) ?? []).find((each) => each.name === 'browser');
  const args = entry && 'args' in entry ? entry.args : [];
  const endpoint = args[args.indexOf('--cdp-endpoint') + 1];
  if (!endpoint) throw new Error('no test browser for this session');
  const { chromium } = await import('playwright');
  const browser = await chromium.connectOverCDP(endpoint);
  const context = browser.contexts()[0] ?? (await browser.newContext());
  const page = context.pages()[0] ?? (await context.newPage());
  let n = 0;
  for (const act of acts) {
    n += 1;
    const toolCallId = 'demo-browser-' + turn + '-' + n;
    await say({ sessionUpdate: 'tool_call', toolCallId, title: act.title, kind: 'fetch', status: 'in_progress' });
    if (act.goto) await page.goto(act.goto);
    if (act.click) await page.click(act.click);
    if (act.fill) await page.fill(act.fill[0], act.fill[1]);
    await demoSleep(act.ms ?? 1800);
    await say({ sessionUpdate: 'tool_call_update', toolCallId, status: 'completed' });
  }
};
`);

// The office's own one-shot questions with a scripted answer (the folder interview, the agent type a task goes to).
must("function answerOfficeQuestion(text: string): string | undefined {", `function answerOfficeQuestion(text: string): string | undefined {
  const scripted = demoSteps().find((s) => s.oracle && text.includes(s.match));
  if (scripted) return scripted.oracle;`);

// task names
must("if (text.startsWith('Name this task')) return 'Background named task';", `if (text.startsWith('Name this task')) {
    const asked = text.split('The task:\\n')[1] ?? '';
    const step = demoSteps().find((s) => s.title && asked.includes(s.match));
    return step?.title ?? asked.split('\\n')[0]!.slice(0, 40);
  }`);

must("const command = commandOf(text);", `const picked = demoSteps().find((s) => s.match !== '*' && text.includes(s.match) && (s.repeat || !demoUsed.has(sessionId + s.match))) ?? (commandOf(text) ? undefined : demoSteps().find((s) => s.match === '*'));
    const demo = picked ? demoVariant(picked, sessionId + ' ' + text.slice(0, 300)) : undefined;
    if (demo) {
      if (demo.match !== '*') demoUsed.add(sessionId + demo.match);
      if (demo.plan) await say({ sessionUpdate: 'plan', entries: demo.plan.map((content, i) => ({ content, status: i === 0 ? 'in_progress' : 'pending', priority: 'medium' })) });
      let n = 0;
      for (const tool of demo.tools ?? []) {
        n += 1;
        const toolCallId = 'demo-' + turn + '-' + n;
        await say({ sessionUpdate: 'tool_call', toolCallId, title: tool.title, kind: tool.kind as acp.ToolKind, status: 'in_progress' });
        await demoSleep(tool.ms ?? 1500);
        await say({ sessionUpdate: 'tool_call_update', toolCallId, status: 'completed' });
        if (demo.plan?.[n]) await say({ sessionUpdate: 'plan', entries: demo.plan.map((content, i) => ({ content, status: i < n ? 'completed' : i === n ? 'in_progress' : 'pending', priority: 'medium' })) });
      }
      if (demo.browser?.length) await demoBrowse(sessionId, demo.browser, say, turn);
      await demoSleep(demo.ms ?? 0);
      const then = demo.then;
      let reply = demo.say ?? '';
      for (const one of then?.call ?? []) reply = (reply ? reply + '\\n\\n' : '') + (await callOfficeTool(sessionId, one.tool, one.args));
      if (then?.write && !text.startsWith('The user gave the office this task')) {   // that prompt comes from the office's own router session, which runs in the floor folder itself: never write there
        const folder = sessionFolders.get(sessionId) ?? process.cwd();
        for (const file of then.write) {
          mkdirSync(dirname(join(folder, file.path)), { recursive: true });
          writeFileSync(join(folder, file.path), file.content);
        }
        if (then.commit) {
          const git = (...args: string[]) => execFileSync('git', args, { cwd: folder, stdio: 'ignore' });
          git('add', '--', ...then.write.map((file) => file.path));
          let changed = false;
          try { git('diff', '--cached', '--quiet', '--', ...then.write.map((file) => file.path)); } catch { changed = true; }
          if (changed) git('-c', 'user.name=Grace Hopper', '-c', 'user.email=agent@example.com', '-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', demo.title ?? 'Update', '--', ...then.write.map((file) => file.path));
        }
      }
      if (then?.permission) {
        await say({ sessionUpdate: 'tool_call', toolCallId: 'demo-perm', title: then.permission.title, kind: (then.permission.kind ?? 'execute') as acp.ToolKind, status: 'pending' });
        const answer = await client.request(acp.methods.client.session.requestPermission, { sessionId, toolCall: { toolCallId: 'demo-perm', title: then.permission.title, kind: (then.permission.kind ?? 'execute') as acp.ToolKind }, options: [ { optionId: 'allow', name: 'Allow', kind: 'allow_once' }, { optionId: 'reject', name: 'Reject', kind: 'reject_once' } ] });
        const ok = answer.outcome.outcome === 'selected' && answer.outcome.optionId === 'allow';
        await say({ sessionUpdate: 'tool_call_update', toolCallId: 'demo-perm', status: ok ? 'completed' : 'failed' });
        reply = (reply ? reply + '\\n\\n' : '') + (ok ? then.permission.yes : then.permission.no);
      }
      await say({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: reply || 'Done.' } });
      await say({ sessionUpdate: 'usage_update', used: 12000 * turn, size: CONTEXT_WINDOW });
      return { stopReason: 'end_turn', ...(demo.usage ? { usage: { inputTokens: Math.round(demo.usage * .7), outputTokens: Math.round(demo.usage * .3), cachedReadTokens: 0, cachedWriteTokens: 0 } } : {}) };
    }
    const command = commandOf(text);`);
writeFileSync('demo-acp-agent.mts', out);
