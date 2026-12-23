// Publishes one approved draft through the marketing Chrome window (social-browser.mjs): LinkedIn, Instagram or a
// subreddit. It posts only a draft whose frontmatter says `status: approved` with `approved: <hash>` equal to the
// draft's current content hash (the same sha256 over [channel, proposed, headline, link, media, body] the app shows),
// so a text, video, channel or time changed after approval is refused. Never prints cookies or page content.
//
//   node docs/marketing/scripts/publish.mjs <draft.md> --dry-run   fill everything, screenshot, discard (any status)
//   node docs/marketing/scripts/publish.mjs <draft.md>             publish, if approved and due today or earlier
//
// After publishing it sets `status: published` and `published: <date> <link>` in the draft and adds a line to
// LOG.md's Published section; commit those changes through the usual PR.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchSocialBrowser } from './social-browser.mjs';

const MARKETING = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO = resolve(MARKETING, '..', '..');
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const draftArg = args.find((a) => !a.startsWith('--'));

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (!draftArg) fail('Usage: publish.mjs <draft.md> [--dry-run]');
const draftPath = resolve(draftArg);
if (!draftPath.startsWith(join(MARKETING, 'drafts') + '/') || !draftPath.endsWith('.md')) fail('The draft must be a .md file in docs/marketing/drafts/.');
const text = readFileSync(draftPath, 'utf8');
const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
if (!match) fail('The draft has no frontmatter.');
const meta = {};
for (const line of match[1].split('\n')) {
  const at = line.indexOf(':');
  if (at > 0) meta[line.slice(0, at).trim()] = line.slice(at + 1).trim().replace(/^(["'])(.*)\1$/, '$2');
}
const body = match[2].trim();
const hash = createHash('sha256')
  .update(JSON.stringify([meta.channel ?? '', meta.proposed ?? '', meta.headline ?? '', meta.link ?? '', meta.media ?? '', body]))
  .digest('hex')
  .slice(0, 12);

if (!dryRun) {
  if (meta.status !== 'approved') fail(`Not approved: status is ${meta.status ?? 'missing'}.`);
  if (meta.approved !== hash) fail(`The draft changed since it was approved (approved ${meta.approved ?? 'none'}, now ${hash}). Ask again.`);
  const day = /^\d{4}-\d{2}-\d{2}/.exec(meta.proposed ?? '')?.[0];
  if (!day) fail('The draft has no proposed date.');
  if (day > new Date().toISOString().slice(0, 10)) fail(`Not due yet: proposed for ${day}.`);
}
if (/<!-- next -->/.test(body)) fail('Multi-part drafts (threads, first comments) are not supported yet.');

let media;
if (meta.media) {
  media = resolve(REPO, meta.media);
  if (!media.startsWith(MARKETING + '/') || !existsSync(media)) fail(`Media not found inside docs/marketing: ${meta.media}`);
}

const channel = meta.channel ?? '';
const subreddit = /\br\/([A-Za-z0-9_]+)/.exec(channel)?.[1];
const kind = /linkedin/i.test(channel) ? 'linkedin' : /instagram/i.test(channel) ? 'instagram' : subreddit ? 'reddit' : undefined;
if (!kind) fail(`No publisher for channel "${channel}".`);
if ((kind === 'instagram') && !media) fail('Instagram needs a video or image in `media:`.');
if (kind === 'reddit' && !meta.headline) fail('A Reddit post needs a `headline:` (its title).');

const visible = (locator) => locator.locator('visible=true');
const pause = (page, ms) => page.waitForTimeout(ms);

async function typeLines(page, value) {
  const lines = value.split('\n');
  for (const [i, line] of lines.entries()) {
    if (line) await page.keyboard.insertText(line);
    if (i < lines.length - 1) await page.keyboard.press('Enter');
  }
}

async function linkedin(page) {
  await page.goto('https://www.linkedin.com/feed/', { waitUntil: 'domcontentloaded' });
  await pause(page, 4000);
  await page.getByRole('button', { name: /start a post/i }).first().click();
  await pause(page, 2500);
  const dialog = () => page.getByRole('dialog').last();
  if (media) {
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser', { timeout: 15000 }),
      dialog().getByRole('button', { name: 'Media' }).click(),
    ]);
    await chooser.setFiles(media);
    await dialog().getByRole('button', { name: /^next$/i }).click({ timeout: 60000 });
    await pause(page, 2500);
  }
  await dialog().locator('[contenteditable=true]').click();
  await typeLines(page, body);
  const post = dialog().getByRole('button', { name: /^post$/i });
  await post.waitFor({ timeout: 120000 });
  for (let i = 0; i < 60 && !(await post.isEnabled()); i++) await pause(page, 2000);
  return {
    async submit() {
      await post.click();
      const view = page.getByRole('link', { name: /view post/i });
      await view.first().waitFor({ timeout: 180000 }).catch(() => undefined);
      return (await view.first().getAttribute('href').catch(() => null)) ?? 'https://www.linkedin.com/in/me/recent-activity/all/';
    },
    async discard() {
      await dialog().getByRole('button', { name: 'Dismiss' }).first().click();
      await pause(page, 1200);
      const discard = page.getByRole('button', { name: /^discard$/i });
      if (await discard.count()) await discard.first().click();
    },
  };
}

async function instagram(page) {
  await page.goto('https://www.instagram.com/', { waitUntil: 'domcontentloaded' });
  await pause(page, 5000);
  await visible(page.locator('svg[aria-label="Post"]')).first().click({ force: true });
  await pause(page, 2000);
  const postItem = visible(page.getByText('Post', { exact: true }));
  if (await postItem.count()) {
    await postItem.first().click();
    await pause(page, 1500);
  }
  await page.locator('input[type=file]').first().setInputFiles(media);
  await pause(page, 8000);
  const ok = visible(page.getByRole('button', { name: 'OK', exact: true }));
  if (await ok.count()) await ok.first().click();
  for (let i = 0; i < 2; i++) {
    await visible(page.getByRole('button', { name: 'Next', exact: true })).last().click();
    await pause(page, 2500);
  }
  await visible(page.getByRole('textbox', { name: /caption/i })).first().click();
  await typeLines(page, body);
  return {
    async submit() {
      await visible(page.getByRole('button', { name: 'Share', exact: true })).first().click();
      await visible(page.getByText(/your reel has been shared|reel shared|post shared/i)).first().waitFor({ timeout: 300000 });
      return 'https://www.instagram.com/';
    },
    async discard() {
      await visible(page.locator('svg[aria-label="Close"]')).first().click({ force: true });
      await pause(page, 1200);
      const discard = visible(page.getByRole('button', { name: 'Discard', exact: true }));
      if (await discard.count()) await discard.first().click();
    },
  };
}

async function reddit(page) {
  page.on('dialog', (d) => d.accept());
  await page.goto(`https://www.reddit.com/r/${subreddit}/submit`, { waitUntil: 'domcontentloaded' });
  await pause(page, 5000);
  await page.locator('textarea[name=title]').fill(meta.headline);
  if (meta.flair) {
    await page.getByRole('button', { name: /add flair/i }).click();
    await pause(page, 1500);
    const viewAll = visible(page.getByText('View all', { exact: true }));
    if (await viewAll.count()) await viewAll.first().click();
    const radio = page.getByRole('radio').filter({ hasText: meta.flair });
    if ((await radio.count()) === 0) fail(`Flair "${meta.flair}" not found in r/${subreddit}.`);
    await radio.first().click();
    await visible(page.getByRole('button', { name: 'Add', exact: true })).last().click();
    await pause(page, 1500);
  }
  if (media) {
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser', { timeout: 15000 }),
      page.getByRole('button', { name: /add images or video/i }).click(),
    ]);
    await chooser.setFiles(media);
    await pause(page, 20000);
  }
  // Markdown mode keeps links and formatting exactly as written in the draft.
  await page.getByRole('button', { name: /switch to markdown/i }).click().catch(() => undefined);
  await pause(page, 1500);
  const markdown = visible(page.locator('textarea[placeholder*="Body" i], textarea[aria-label*="body" i]'));
  if (await markdown.count()) await markdown.first().fill(body);
  else {
    await page.locator('[aria-label="Post body text field"]').click();
    await typeLines(page, body);
  }
  const post = page.getByRole('button', { name: /^post$/i }).last();
  for (let i = 0; i < 60 && !(await post.isEnabled()); i++) await pause(page, 2000);
  return {
    async submit() {
      await post.click();
      await page.waitForURL(/\/comments\//, { timeout: 180000 });
      return page.url();
    },
    async discard() {},
  };
}

const context = await launchSocialBrowser();
const page = context.pages()[0] ?? (await context.newPage());
try {
  const step = await { linkedin, instagram, reddit }[kind](page);
  const shot = join('/tmp', `cubo-publish-${kind}-${Date.now()}.png`);
  await page.screenshot({ path: shot });
  if (dryRun) {
    await step.discard();
    console.log(`Dry run OK on ${kind}: everything filled, nothing posted. Screenshot: ${shot}`);
  } else {
    const link = await step.submit();
    const date = new Date().toISOString().slice(0, 10);
    writeFileSync(
      draftPath,
      text.replace(/^status: approved$/m, `status: published\npublished: ${date} ${link}`),
    );
    const logPath = join(MARKETING, 'LOG.md');
    const log = readFileSync(logPath, 'utf8').replace(
      /(## Published\n\n)(Nothing published yet\.[^\n]*\n)?/,
      `$1- ${date} · ${channel} · ${link} · ${relative(MARKETING, draftPath)}\n`,
    );
    writeFileSync(logPath, log);
    console.log(`Published on ${kind}: ${link}`);
  }
} finally {
  await context.close();
}
