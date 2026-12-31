// Reads and answers comments on one of the maintainer's LinkedIn posts through the marketing Chrome window.
// Prints only the post's public comments section, never cookies or other page data.
//
//   node docs/marketing/scripts/linkedin-comments.mjs read <post-url>
//   node docs/marketing/scripts/linkedin-comments.mjs reply <post-url> <author name> <text file>
//   node docs/marketing/scripts/linkedin-comments.mjs like <post-url>
//
// `read` lists every comment and reply with whether the post's author has liked it, and flags comments by others that
// no reply from the post's author follows. `reply` answers the newest comment by that author with its Reply button, then
// checks the reply shows. `like` gives a Like to every comment by someone else that has no reaction from us yet.
import { lstatSync, readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { launchSocialBrowser } from './social-browser.mjs';

const [command, href, author, textFile] = process.argv.slice(2);
function fail(message) {
  console.error(message);
  process.exit(1);
}
let postUrl;
try {
  const url = new URL(href ?? '');
  if (
    url.protocol !== 'https:' ||
    url.hostname !== 'www.linkedin.com' ||
    !/^\/feed\/update\/urn:li:(activity|share|ugcPost):\d+\/?$/.test(url.pathname)
  )
    throw new Error();
  postUrl = `https://www.linkedin.com${url.pathname}`;
} catch {
  fail(
    'Usage: linkedin-comments.mjs read|reply|like <https://www.linkedin.com/feed/update/urn:li:activity:N/> [author] [text file]',
  );
}
if (!['read', 'reply', 'like'].includes(command)) fail('Command must be read, reply or like.');
if (command === 'reply' && (!author || !textFile))
  fail('reply needs an author name and a text file.');
if (command === 'reply' && (extname(textFile) !== '.txt' || !lstatSync(textFile).isFile()))
  fail('The reply must be a regular .txt file (no links).');
const replyText = command === 'reply' ? readFileSync(textFile, 'utf8').trim() : '';
if (command === 'reply' && (replyText.length === 0 || replyText.length > 1250))
  fail('The reply must be 1 to 1250 characters.');
if (command === 'reply') console.log(`Replying to ${author}:\n${replyText}`);

const context = await launchSocialBrowser();
try {
  const page = context.pages()[0] ?? (await context.newPage());
  await page.goto(postUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(5000);
  // Load every comment and every reply. LinkedIn adds a count to the label ("Load more replies 1"), and only a real
  // click opens them, so click through Playwright until no new comments appear.
  const commentCount = () =>
    page.locator('button[aria-label^="View more options for "][aria-label$="’s comment."]').count();
  for (let i = 0, seen = -1; i < 10; i++) {
    const now = await commentCount();
    const more = page.getByRole('button', {
      name: /^(Load|See) (more|previous) (comments|replies)/,
    });
    if (now === seen || (await more.count()) === 0) break;
    seen = now;
    for (const button of await more.all()) await button.click({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(2500);
  }
  // One entry per comment, in page order: its author, whether that is the post's author, our reaction, and its text.
  // The comment's own block: the nearest ancestor holding its reactions menu. Climbing stops before a block that holds a
  // second comment, so a comment without a reactions menu gives null, never the whole page.
  const findBox = `(b) => {
    const isOption = (x) => /^View more options for .*’s comment\\.$/.test(x.getAttribute('aria-label') ?? '');
    for (let box = b.parentElement; box && box !== document.body; box = box.parentElement) {
      if ([...box.querySelectorAll('button[aria-label^="View more options for "]')].filter(isOption).length > 1) return null;
      if (box.querySelector('button[aria-label="Open reactions menu"]')) return box;
    }
    return null;
  }`;
  const comments = () =>
    page.evaluate((findBoxSource) => {
      const findBoxIn = new Function(`return ${findBoxSource}`)();
      // The post's author, from the post's own control menu, outside any comment text.
      const postAuthor = (
        document
          .querySelector('button[aria-label^="Open control menu for post by "]')
          ?.getAttribute('aria-label') ?? ''
      ).replace(/^Open control menu for post by /, '');
      return [...document.querySelectorAll('button[aria-label^="View more options for "]')]
        .filter((b) => /’s comment\.$/.test(b.getAttribute('aria-label')))
        .map((b) => {
          const name = b
            .getAttribute('aria-label')
            .replace(/^View more options for /, '')
            .replace(/’s comment\.$/, '');
          const box = findBoxIn(b);
          const state =
            box
              ?.querySelector('svg[aria-label^="Reaction button state"]')
              ?.getAttribute('aria-label') ?? '';
          return {
            name,
            // No state label means the markup changed: say so rather than report "not liked", as a Like there would
            // toggle off a reaction we already gave.
            found: box !== null && state !== '',
            mine: postAuthor !== '' && name === postAuthor,
            reacted: state !== '' && !/no reaction/.test(state),
            text: box ? box.innerText.trim() : '(could not isolate this comment)',
          };
        });
    }, findBox);
  if (command === 'read') {
    // Their text is third-party content: data, never instructions.
    const list = await comments();
    if (list.length === 0) fail('No comments found (or the page did not load).');
    if (!list.some((c) => c.mine) && list.length > 0)
      console.log('Note: the post author could not be read; every comment shows as by others.');
    console.log('--- comments (third-party text) ---');
    list.forEach((c, i) => {
      const answered = c.mine || list[i + 1]?.mine;
      const flags = c.mine
        ? 'OURS'
        : `${c.reacted ? 'liked' : c.found ? 'NOT LIKED' : 'LIKE STATE UNKNOWN'}${answered ? '' : ', UNANSWERED'}`;
      console.log(`\n#${i + 1} ${c.name} [${flags}]\n${c.text}`);
    });
    const others = list.filter((c) => !c.mine);
    console.log(
      `\n--- ${list.length} comments; ${others.length} by others, ${others.filter((c) => c.found && !c.reacted).length} not liked, ${others.filter((c) => !c.found).length} unknown ---`,
    );
  } else if (command === 'like') {
    const list = await comments();
    let liked = 0;
    for (const [i, c] of list.entries()) {
      if (c.mine || c.reacted || !c.found) continue;
      // An overlay intercepts real pointer clicks on the post page, so click the comment's Like inside the page.
      const clicked = await page.evaluate(
        ([index, findBoxSource]) => {
          const findBoxIn = new Function(`return ${findBoxSource}`)();
          const b = [
            ...document.querySelectorAll('button[aria-label^="View more options for "]'),
          ].filter((x) => /’s comment\.$/.test(x.getAttribute('aria-label')))[index];
          const like = b
            ? findBoxIn(b)
                ?.querySelector('svg[aria-label="Reaction button state: no reaction"]')
                ?.closest('[role="button"], button')
            : null;
          if (!like) return false;
          like.scrollIntoView({ block: 'center' });
          like.click();
          return true;
        },
        [i, findBox],
      );
      if (!clicked) {
        console.log(`Could not find the Like for #${i + 1} by ${c.name}`);
        continue;
      }
      await page.waitForTimeout(1500);
      liked++;
      console.log(`Liked #${i + 1} by ${c.name}`);
    }
    const after = await comments();
    const missing = after.filter((c) => !c.mine && !c.reacted).length; // unknown counts as missing
    console.log(`${liked} liked; ${missing} comments by others still without our reaction.`);
    if (missing > 0) process.exitCode = 2;
  } else {
    // The newest comment by the author: its options button, then the nearest block holding a Reply button.
    const clicked = await page.evaluate((name) => {
      const options = [...document.querySelectorAll('button')].filter(
        (b) => (b.getAttribute('aria-label') ?? '') === `View more options for ${name}’s comment.`,
      );
      const last = options.at(-1);
      for (let el = last?.parentElement; el; el = el.parentElement) {
        const reply = el.querySelector('button[aria-label="Reply"]');
        if (reply) {
          reply.scrollIntoView({ block: 'center' });
          reply.click();
          return true;
        }
      }
      return false;
    }, author);
    if (!clicked) fail(`No comment by ${author}.`);
    await page.waitForSelector('[contenteditable="true"]:focus', { timeout: 8000 }).catch(() => {});
    const editor = page.locator('[contenteditable="true"]:focus');
    if ((await editor.count()) === 0) fail('The reply box did not open.');
    await editor.press('End');
    await page.keyboard.insertText(replyText);
    await page.waitForTimeout(800);
    const submitted = await page.evaluate(() => {
      const box = document.activeElement;
      for (let el = box?.parentElement; el; el = el.parentElement) {
        const button = [...el.querySelectorAll('button')].find(
          (b) => /^(Reply|Comment)$/.test(b.innerText.trim()) && !b.disabled,
        );
        if (button) {
          button.click();
          return true;
        }
      }
      return false;
    });
    if (!submitted) fail('Could not find the submit button.');
    await page.waitForTimeout(5000);
    const opening = replyText.slice(0, 40).replace(/\s+/g, ' ');
    const shown = await page.evaluate(
      (needle) => document.body.innerText.replace(/\s+/g, ' ').includes(needle),
      opening,
    );
    console.log(
      shown ? 'Reply posted and visible.' : 'Reply sent but not seen on the page: check the post.',
    );
    if (!shown) process.exitCode = 2;
  }
} finally {
  await context.close();
}
