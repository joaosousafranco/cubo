// The maintainer's decision on a pending draft, from the app's Approve / Reject buttons.
//   git show origin/main:docs/marketing/app/decide.mjs | node --input-type=module - approve|reject
// The draft id comes from the CUBO_INPUT env var (set by the office from the page). The draft must exist on origin/main
// with `status: pending-approval`; otherwise nothing is printed and no task starts. What it prints is the request for
// the app's lead, with the content hash so the lead publishes only the exact text the maintainer saw.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const decision = process.argv.slice(1).find((arg) => arg === 'approve' || arg === 'reject');
const id = (process.env.CUBO_INPUT ?? '').trim();

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

if (!decision) fail('Say approve or reject.');
if (!/^[a-z0-9][a-z0-9-]{0,120}$/.test(id)) fail('No valid draft id was given.');

let text;
try {
  text = execFileSync('git', ['show', `origin/main:docs/marketing/drafts/${id}.md`], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
} catch {
  fail(`There is no draft ${id} on origin/main.`);
}

const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
if (!match) fail(`Draft ${id} has no frontmatter.`);
const meta = Object.fromEntries(
  match[1]
    .split('\n')
    .filter((line) => line.includes(':'))
    .map((line) => [line.slice(0, line.indexOf(':')).trim(), line.slice(line.indexOf(':') + 1).trim().replace(/^(["'])(.*)\1$/, '$2')]),
);
if (meta.status !== 'pending-approval') fail(`Draft ${id} is ${meta.status ?? 'without a status'}, not pending approval.`);
const hash = createHash('sha256').update(match[2].trim()).digest('hex').slice(0, 12);

const where = `docs/marketing/drafts/${id}.md`;
if (decision === 'approve') {
  process.stdout.write(
    [
      `The maintainer APPROVED the draft "${meta.title ?? id}" in the Marketing strategy app.`,
      '',
      `- Draft: ${where} on origin/main, content hash ${hash} (sha256 of the body, first 12 hex characters).`,
      `- Channel: ${meta.channel ?? 'not set'}. Proposed time: ${meta.proposed ?? 'not set'}.`,
      '',
      'Publish exactly that text, unchanged, on that channel at that time, through an integration the maintainer has',
      'given you. First check that the body on origin/main still has this hash; if it differs, do not publish and ask',
      'again. If you have no access to the channel, ask the maintainer for it and do nothing else with the post.',
      'After publishing, set `status: published`, add the link to the Published list in docs/marketing/LOG.md, and',
      'merge that change.',
    ].join('\n'),
  );
} else {
  process.stdout.write(
    [
      `The maintainer REJECTED the draft "${meta.title ?? id}" (${where}, hash ${hash}) in the Marketing strategy app.`,
      '',
      'Do not publish it. Set `status: rejected` in its frontmatter, add a `decision` line to docs/marketing/LOG.md,',
      'ask the maintainer in one question what to change if the reason is not clear, and merge the change.',
    ].join('\n'),
  );
}
