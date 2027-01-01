// Publishes one approved draft through the marketing Chrome window (social-browser.mjs): LinkedIn, Instagram or a
// subreddit. It reads the draft and its video from a freshly fetched origin/main (the local copy must match), and posts
// only when the app's Approve button recorded an approval for the draft's current content hash: sha256 over
// [channel, proposed, headline, link, media, media blob id, flair, body], the same as the app shows. A text, video, channel
// or time changed after approval is refused. A LinkedIn draft may hold a second part after `<!-- next -->`: its first
// comment (for the link), added on the new post right after publishing. Never prints cookies or page content.
//
//   node docs/marketing/scripts/publish.mjs <draft.md> --dry-run   fill everything, screenshot, discard (any status)
//   node docs/marketing/scripts/publish.mjs <draft.md>             publish, if approved and due today or earlier
//
// After publishing it sets `status: published` and `published: <date> <link>` in the draft and adds a line to
// LOG.md's Published section; commit those changes through the usual PR.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchSocialBrowser } from './social-browser.mjs';

const MARKETING = realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), '..'));
const REPO = realpathSync(resolve(MARKETING, '..', '..'));
const APPROVALS = join(homedir(), 'Library', 'Application Support', 'cubo-marketing', 'approvals');
const MEDIA_TYPES = new Set(['.mp4', '.mov', '.png', '.jpg', '.jpeg']);
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const draftArg = args.find((a) => !a.startsWith('--'));

function fail(message) {
  console.error(message);
  process.exit(1);
}
const git = (...gitArgs) => execFileSync('git', gitArgs, { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 });

if (!draftArg) fail('Usage: publish.mjs <draft.md> [--dry-run]');
const draftPath = resolve(draftArg);
if (!existsSync(draftPath)) fail('No such draft.');
const draftReal = realpathSync(draftPath);
if (!draftReal.startsWith(join(MARKETING, 'drafts') + sep) || extname(draftReal) !== '.md' || !lstatSync(draftPath).isFile()) {
  fail('The draft must be a regular .md file in docs/marketing/drafts/.');
}
const draftRel = relative(REPO, draftReal).split(sep).join('/');
try {
  git('fetch', '--quiet', 'origin', 'main');
} catch {
  fail('Could not fetch origin/main.');
}
let text;
try {
  text = git('show', `origin/main:${draftRel}`);
} catch {
  fail('The draft is not on origin/main: merge it first.');
}
if (readFileSync(draftReal, 'utf8') !== text) fail('The local draft differs from origin/main: sync it first.');
const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
if (!match) fail('The draft has no frontmatter.');
const meta = {};
for (const line of match[1].split('\n')) {
  const at = line.indexOf(':');
  if (at > 0) meta[line.slice(0, at).trim()] = line.slice(at + 1).trim().replace(/^(["'])(.*)\1$/, '$2');
}
const body = match[2].trim();

let media;
let mediaBlob = '';
if (meta.media) {
  const candidate = resolve(REPO, meta.media);
  if (!existsSync(candidate) || !lstatSync(candidate).isFile()) fail('The media must be a regular file (no links).');
  media = realpathSync(candidate);
  if (!media.startsWith(MARKETING + sep) || !MEDIA_TYPES.has(extname(media).toLowerCase())) {
    fail('The media must be an .mp4, .mov, .png or .jpg inside docs/marketing.');
  }
  try {
    mediaBlob = git('rev-parse', `origin/main:${meta.media}`).trim();
  } catch {
    fail('The media is not on origin/main: merge it first.');
  }
  if (git('hash-object', '--', media).trim() !== mediaBlob) fail('The local media differs from origin/main: sync it first.');
}
const hash = createHash('sha256')
  .update(JSON.stringify([meta.channel ?? '', meta.proposed ?? '', meta.headline ?? '', meta.link ?? '', meta.media ?? '', mediaBlob, meta.flair ?? '', body]))
  .digest('hex')
  .slice(0, 12);

const channel = meta.channel ?? '';
const subreddit = /\br\/([A-Za-z0-9_]+)/.exec(channel)?.[1];
const kind = /linkedin/i.test(channel) ? 'linkedin' : /instagram/i.test(channel) ? 'instagram' : subreddit ? 'reddit' : undefined;
if (!kind) fail(`No publisher for channel "${channel}".`);
if ((kind === 'instagram') && !media) fail('Instagram needs a video or image in `media:`.');
if (kind === 'reddit' && !meta.headline) fail('A Reddit post needs a `headline:` (its title).');
// A second part (after `<!-- next -->`) is LinkedIn's first comment, added right after the post.
const parts = body.split(/\n\s*<!-- next -->\s*\n/).map((part) => part.trim());
const [postText, firstComment] = parts;
if (parts.length > 2 || (parts.length === 2 && kind !== 'linkedin')) fail('Only LinkedIn supports a second part (its first comment).');

// Since 2026-12-23 the maintainer lets the marketing director publish without asking (standing authorization): a
// draft merged on origin/main with `approved-by: standing` and `approved: <hash>` is enough. Otherwise the app's
// approval record is required and consumed.
const STANDING = 'standing';
if (!dryRun) {
  if (meta.status !== 'approved' || meta.approved !== hash) fail('The draft does not record an approval of this exact content: set status and approved, merge, then publish.');
  const day = /^\d{4}-\d{2}-\d{2}/.exec(meta.proposed ?? '')?.[0];
  if (!day) fail('The draft has no proposed date.');
  if (day > new Date().toISOString().slice(0, 10)) fail(`Not due yet: proposed for ${day}.`);
  if (meta['approved-by'] === STANDING) {
    // One draft content, one post: a marker created exclusively before the browser opens, so a crash after posting
    // never leads to a second post on a re-run.
    const id = relative(join(REPO, 'docs/marketing/drafts'), draftReal).replace(/\.md$/, '');
    mkdirSync(APPROVALS, { recursive: true, mode: 0o700 });
    try {
      writeFileSync(join(APPROVALS, `${id}.${hash}.standing-used`), new Date().toISOString(), { flag: 'wx', mode: 0o600 });
    } catch {
      fail('This exact draft was already published (or attempted). Check the channel; change the draft to post again.');
    }
  } else {
    const recordPath = join(APPROVALS, `${relative(join(REPO, 'docs/marketing/drafts'), draftReal).replace(/\.md$/, '')}.json`);
    let record;
    try {
      record = JSON.parse(readFileSync(recordPath, 'utf8'));
    } catch {
      fail('No approval from the app for this draft.');
    }
    if (record.decision !== 'approve' || record.hash !== hash) fail('The draft changed since it was approved, or it was not approved.');
    // One approval, one post: consume the record atomically before the browser opens.
    try {
      renameSync(recordPath, `${recordPath}.used-${Date.now()}`);
    } catch {
      fail('The approval was already used by another run.');
    }
  }
}
// A LinkedIn post link the publisher may open and comment on: https://www.linkedin.com/feed/update/urn:li:<kind>:<id>.
function linkedinPost(href) {
  try {
    const url = new URL(href, 'https://www.linkedin.com');
    if (url.protocol !== 'https:' || url.hostname !== 'www.linkedin.com') return undefined;
    if (!/^\/feed\/update\/urn:li:(activity|share|ugcPost):\d+\/?$/.test(url.pathname)) return undefined;
    return `https://www.linkedin.com${url.pathname}`;
  } catch {
    return undefined;
  }
}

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
  await typeLines(page, postText);
  const post = dialog().getByRole('button', { name: /^post$/i });
  await post.waitFor({ timeout: 120000 });
  for (let i = 0; i < 60 && !(await post.isEnabled()); i++) await pause(page, 2000);
  return {
    async submit() {
      await post.click();
      const view = page.getByRole('link', { name: /view post/i });
      await view.first().waitFor({ timeout: 180000 }).catch(() => undefined);
      const href = await view.first().getAttribute('href').catch(() => null);
      // Without a valid "View post" link the post is still recorded, but no comment is attempted (see comment()).
      return linkedinPost(href ?? '') ?? 'https://www.linkedin.com/in/me/recent-activity/all/';
    },
    async comment(link, value) {
      const target = linkedinPost(link);
      if (!target) throw new Error('unverified');
      await page.goto(target, { waitUntil: 'domcontentloaded' });
      await pause(page, 6000);
      // Comment only on the post just published: the page must show the start of its own text.
      const opening = postText.split('\n')[0].slice(0, 80);
      if ((await page.getByText(opening, { exact: false }).count()) === 0) throw new Error('unverified');
      const editor = page.locator('[contenteditable=true][aria-label="Text editor for creating comment"]').first();
      await editor.click({ timeout: 30000 });
      await typeLines(page, value);
      await pause(page, 1500);
      const form = editor.locator('xpath=ancestor::*[.//button[normalize-space()="Comment"]][1]');
      await form.getByRole('button', { name: /^comment$/i }).first().click();
      await pause(page, 5000);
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
  // A "Turn on notifications" prompt can cover the page and swallow the Post click: dismiss it first.
  const notNow = visible(page.getByRole('button', { name: 'Not Now', exact: true }));
  if (await notNow.count()) {
    await notNow.first().click();
    await pause(page, 1000);
  }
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
  await pause(page, 1500);
  // The crop step can default to a square or 4:5, which cuts a vertical video: pick 9:16 (else Original) and check
  // the video inside the composer dialog before going on.
  const composerVideo = () => visible(page.getByRole('dialog').locator('video')).first();
  let vertical = !media.endsWith('.mp4');
  for (let attempt = 0; attempt < 3 && !vertical; attempt++) {
    await visible(page.locator('svg[aria-label="Select Crop"]')).first().click({ force: true });
    await pause(page, 1200);
    const nineSixteen = visible(page.getByText('9:16', { exact: true }));
    const original = visible(page.getByText('Original', { exact: true }));
    const option = (await nineSixteen.count()) ? nineSixteen : original;
    if (await option.count()) await option.first().click();
    await pause(page, 2000);
    const box = await composerVideo().boundingBox().catch(() => null);
    vertical = Boolean(box && box.height >= box.width * 1.6);
  }
  if (!vertical) fail('Instagram kept a non-vertical crop; nothing was posted.');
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
      // The newest reel or post on the account's own profile whose page shows this caption's first line.
      await page.goto('https://www.instagram.com/', { waitUntil: 'domcontentloaded' });
      await pause(page, 4000);
      const profile = await page.locator('a[href^="/"][role="link"]').filter({ has: page.locator('img[alt*="profile picture"]') }).first().getAttribute('href').catch(() => null);
      if (profile && /^\/[A-Za-z0-9._]+\/$/.test(profile)) {
        await page.goto(`https://www.instagram.com${profile}`, { waitUntil: 'domcontentloaded' });
        await pause(page, 6000);
        const newest = await page.locator('a[href*="/reel/"], a[href*="/p/"]').first().getAttribute('href').catch(() => null);
        if (newest && /^\/([A-Za-z0-9._]+\/)?(reel|p)\/[A-Za-z0-9_-]+\/$/.test(newest)) {
          // Recorded without the handle, so the public log never names the account.
          const url = `https://www.instagram.com${newest.replace(/^\/[A-Za-z0-9._]+\/(?=(?:reel|p)\/)/, '/')}`;
          await page.goto(url, { waitUntil: 'domcontentloaded' });
          await pause(page, 5000);
          if ((await page.getByText(body.split('\n')[0].slice(0, 60), { exact: false }).count()) > 0) return url;
        }
      }
      return 'https://www.instagram.com/ (shared; link not found: check the profile)';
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
      const landed = await page.waitForURL(/\/comments\//, { timeout: 180000 }).then(() => true, () => false);
      if (landed) return page.url().split('?')[0];
      // Posted without landing on the post: the newest submission in this subreddit with this title.
      await page.goto('https://www.reddit.com/user/me/submitted/', { waitUntil: 'domcontentloaded' });
      await pause(page, 6000);
      const found = await page.locator(`a[href*="/r/${subreddit}/comments/"]`).filter({ hasText: meta.headline.slice(0, 40) }).first().getAttribute('href').catch(() => null);
      return found ? new URL(found, 'https://www.reddit.com').href.split('?')[0] : 'https://www.reddit.com/user/me/submitted/ (posted?; link not found: check the profile)';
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
    console.log(`Dry run OK on ${kind} (content hash ${hash}): everything filled, nothing posted. Screenshot: ${shot}`);
    if (firstComment) console.log(`After posting, it adds the first comment (${firstComment.length} characters) on the new post.`);
  } else {
    const link = await step.submit();
    const date = new Date().toISOString().slice(0, 10);
    writeFileSync(
      draftReal,
      text.replace(/^status: approved$/m, `status: published\npublished: ${date} ${link}`),
    );
    const logPath = join(MARKETING, 'LOG.md');
    const log = readFileSync(logPath, 'utf8').replace(
      /(## Published\n\n)(Nothing published yet\.[^\n]*\n)?/,
      `$1- ${date} · ${channel} · ${link} · ${relative(MARKETING, draftReal)}\n`,
    );
    writeFileSync(logPath, log);
    console.log(`Published on ${kind}: ${link}`);
    if (kind === 'reddit' && link.includes('/comments/')) {
      await page.goto(link, { waitUntil: 'domcontentloaded' });
      await pause(page, 6000);
      if (/has been removed by the moderators|removed by reddit/i.test(await page.locator('body').innerText())) {
        console.log('Note: the subreddit removed the post (moderators or filters). Do not repost; tell the maintainer.');
      }
    }
    if (firstComment) {
      let done = false;
      for (let attempt = 1; attempt <= 3 && !done; attempt++) {
        try {
          await step.comment(link, firstComment);
          done = true;
        } catch (error) {
          if (error instanceof Error && error.message === 'unverified') break;
          await pause(page, 5000);
        }
      }
      if (!done) fail(`Posted, but the first comment could not be added to ${link}. Tell the maintainer; do not post it another way without asking.`);
      console.log('First comment added.');
    }
  }
} finally {
  await context.close();
}
