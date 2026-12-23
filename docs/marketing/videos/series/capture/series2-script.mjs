// Writes demo-script.json for series clips 5 (race), 6 (reviewer and QA) and 8 (rewind): what the demo ACP agent does for each task.
// The agent content is scripted; everything else (races, hiring, delegation, turns, rewind, review) is the real office. See ../../README.md.
const D = process.env.DEMO_DIR;
if (!D) throw new Error('Set DEMO_DIR to the private folder (see ../../README.md).');
import { writeFileSync } from 'node:fs';
const percent = `export type DiscountCode = { code: string; percentOff: number; expiresOn: string };

const ACTIVE_CODES: DiscountCode[] = [
  { code: 'HARBOR10', percentOff: 10, expiresOn: '2027-03-31' },
  { code: 'WELCOME15', percentOff: 15, expiresOn: '2027-12-31' },
];

/** The saving a code gives on an order total, or 0 when the code is unknown or expired. */
export function discountFor(total: number, code: string, today: string): number {
  const found = ACTIVE_CODES.find((each) => each.code === code.trim().toUpperCase());
  if (!found || found.expiresOn < today) return 0;
  return Math.round(total * found.percentOff) / 100;
}

export function applyDiscount(total: number, code: string, today: string): number {
  return Math.max(0, total - discountFor(total, code, today));
}
`;
const percentTest = `import { describe, expect, it } from 'vitest';
import { applyDiscount } from './applyDiscount';

describe('applyDiscount', () => {
  it('takes 10% off with HARBOR10', () => {
    expect(applyDiscount(80, 'harbor10', '2027-01-12')).toBe(72);
  });

  it('ignores an expired code', () => {
    expect(applyDiscount(80, 'HARBOR10', '2027-04-01')).toBe(80);
  });
});
`;
const fixed = `/** Fixed amounts off the order, by code. */
const AMOUNT_OFF: Record<string, number> = { HARBOR5: 5, WELCOME10: 10 };

export function applyDiscount(total: number, code: string): number {
  return Math.max(0, total - (AMOUNT_OFF[code.trim().toUpperCase()] ?? 0));
}
`;
const single = `/** One welcome code, once per customer, with the saving shown back to the customer. */
export const WELCOME_CODE = 'WELCOME10';

export function applyDiscount(total: number, code: string, usedBefore: boolean): { total: number; saving: number } {
  const valid = code.trim().toUpperCase() === WELCOME_CODE && !usedBefore;
  const saving = valid ? Math.round(total * 10) / 100 : 0;
  return { total: total - saving, saving };
}
`;
const singleTest = `import { describe, expect, it } from 'vitest';
import { applyDiscount } from './applyDiscount';

describe('applyDiscount', () => {
  it('gives 10% off once', () => {
    expect(applyDiscount(80, 'welcome10', false)).toEqual({ total: 72, saving: 8 });
  });

  it('gives nothing the second time', () => {
    expect(applyDiscount(80, 'WELCOME10', true)).toEqual({ total: 80, saving: 0 });
  });

  it('ignores an unknown code', () => {
    expect(applyDiscount(80, 'NOPE', false)).toEqual({ total: 80, saving: 0 });
  });
});
`;
const banner = `export const FREE_SHIPPING_FROM = 60;

/** The line the cart shows: how much more to spend for free shipping, or that it is free. */
export function shippingBanner(total: number): string {
  if (total >= FREE_SHIPPING_FROM) return 'Free shipping on this order';
  return \`Add \${(FREE_SHIPPING_FROM - total).toFixed(2)} more for free shipping\`;
}
`;
const checkoutBanner = `import { shippingBanner } from '../cart/shippingBanner';

/** The same line, at the top of the checkout. */
export function checkoutBanner(total: number): string {
  return shippingBanner(total);
}
`;
const bannerEur = `export const FREE_SHIPPING_FROM = 60;

/** The line the cart shows, in euros, with the threshold in the words. */
export function shippingBanner(total: number): string {
  if (total >= FREE_SHIPPING_FROM) return 'Free shipping on this order';
  return \`Spend \${(FREE_SHIPPING_FROM - total).toFixed(2)} EUR more: free shipping over \${FREE_SHIPPING_FROM} EUR\`;
}
`;
const delegate = (agentType, to, brief) => ({ tool: 'colleagues_delegate', args: { agentType, to, brief } });
const final = 'Discount codes are ready for you to review.\n\n- A code takes a percentage off the order total; an unknown or expired code changes nothing.\n- The engineer built it with its tests.\n- The code reviewer found it correct, with one small suggestion for later.\n- The QA ran the checks and the tests: all pass.';
const steps = [
  // Clip 5, a race: the same task, three answers
  { match: 'Add a discount code to the checkout', title: 'Discount code at checkout',
    plan: ['Read the cart', 'Write the discount', 'Check it'],
    tools: [{ title: 'Read src/cart.ts', kind: 'read', ms: 1500 }, { title: 'Write src/checkout/applyDiscount.ts', kind: 'edit', ms: 2500 }],
    variants: [
      { say: 'Percentage codes, with an expiry date and a floor at zero. Two tests cover a valid and an expired code.', usage: 31200, ms: 2500, then: { write: [{ path: 'src/checkout/applyDiscount.ts', content: percent }, { path: 'src/checkout/applyDiscount.test.ts', content: percentTest }], commit: true } },
      { say: 'Fixed amounts off the order, by code. Short and simple; I did not add tests.', usage: 18400, ms: 1500, then: { write: [{ path: 'src/checkout/applyDiscount.ts', content: fixed }], commit: true } },
      { say: 'One welcome code, once per customer, and the saving is shown back. Three tests, including the second use.', usage: 24900, ms: 3500, then: { write: [{ path: 'src/checkout/applyDiscount.ts', content: single }, { path: 'src/checkout/applyDiscount.test.ts', content: singleTest }], commit: true } },
    ] },
  // Clip 6, a lead who hires a reviewer and a QA
  { match: 'Let customers apply a discount code at checkout', title: 'Discount codes at checkout',
    plan: ['Read the cart and checkout code', 'Write the acceptance criteria', 'Hand out the build', 'Ask for a review and tests'],
    tools: [{ title: 'Read src/cart.ts', kind: 'read', ms: 1500 }, { title: 'Write acceptance criteria', kind: 'edit', ms: 2000 }],
    say: 'Acceptance criteria: a code takes a percentage off the order total, an expired or unknown code changes nothing, the total never goes below zero.\n\nI gave the build to Grace.',
    then: { call: [delegate('software-engineer', 'anyone', 'Add the discount code at checkout\nCustomers can type a code; apply it to the order total and show the saving. Keep the change in src/checkout.')] } },
  { match: 'Customers can type a code; apply it to the order total and show the saving.', title: 'Discount code field',
    plan: ['Read the cart', 'Write applyDiscount', 'Add its tests'],
    tools: [{ title: 'Read src/cart.ts', kind: 'read', ms: 1500 }, { title: 'Write src/checkout/applyDiscount.ts', kind: 'edit', ms: 2200 }, { title: 'Write src/checkout/applyDiscount.test.ts', kind: 'edit', ms: 1800 }],
    say: 'I added applyDiscount with two codes, expiry and a floor at zero, and committed it with its tests.',
    then: { write: [{ path: 'src/checkout/applyDiscount.ts', content: percent }, { path: 'src/checkout/applyDiscount.test.ts', content: percentTest }], commit: true } },
  { match: 'I added applyDiscount with two codes, expiry and a floor at zero', title: 'Ask for review and tests',
    plan: ['Read the engineer’s report', 'Ask for a review', 'Ask for tests'], tools: [{ title: 'Read the engineer’s report', kind: 'read', ms: 1200 }],
    say: 'The build is in. I asked a code reviewer and a QA to check it before it reaches you.',
    then: { call: [delegate('code-reviewer', 'new', 'Review the discount-code change\nRead the engineer\'s branch for correctness and edge cases (expired codes, totals below zero) and report back.'), delegate('automation-qa', 'new', 'Test the discount-code change\nRun the checks and the tests on the engineer\'s branch and report what passes.')] } },
  { match: 'Read the engineer\'s branch for correctness and edge cases', title: 'Review discount codes',
    plan: ['Read the diff', 'Check the edge cases', 'Report'],
    tools: [{ title: 'Read the diff on the engineer’s branch', kind: 'read', ms: 2500 }, { title: 'Check expiry and a zero total', kind: 'search', ms: 2500 }],
    say: 'Looks correct. Expiry and the zero floor are covered by the tests. One suggestion: move the code list out of the module once there are more than a handful.' },
  { match: 'Run the checks and the tests on the engineer\'s branch', title: 'Test discount codes',
    plan: ['Run the checks', 'Run the tests', 'Report'],
    tools: [{ title: 'Run git diff --check main...HEAD', kind: 'execute', ms: 2200 }, { title: 'Run npm test', kind: 'execute', ms: 3000 }],
    say: 'Checks pass. Tests: 2 passed, 0 failed. An expired code and a zero total behave as the criteria say.' },
  { match: 'Looks correct. Expiry and the zero floor are covered by the tests.', say: final },
  { match: 'Checks pass. Tests: 2 passed, 0 failed.', say: final },
  // Clip 8, three turns on one task
  { match: 'Show how much more to spend for free shipping on the cart page', title: 'Free-shipping banner',
    plan: ['Read the cart', 'Write the banner line'],
    tools: [{ title: 'Read src/cart.ts', kind: 'read', ms: 1200 }, { title: 'Write src/cart/shippingBanner.ts', kind: 'edit', ms: 1500 }],
    say: 'The cart page now says how much more to spend for free shipping, from 60.',
    then: { write: [{ path: 'src/cart/shippingBanner.ts', content: banner }] } },
  { match: 'Show the same line at the top of the checkout', title: 'Banner in the checkout',
    plan: ['Read the banner', 'Write the checkout line'],
    tools: [{ title: 'Read src/cart/shippingBanner.ts', kind: 'read', ms: 1200 }, { title: 'Write src/checkout/checkoutBanner.ts', kind: 'edit', ms: 1500 }],
    say: 'The checkout shows the same line, reusing the banner.',
    then: { write: [{ path: 'src/checkout/checkoutBanner.ts', content: checkoutBanner }] } },
  { match: 'Say the amount in euros and name the threshold', title: 'Banner in euros',
    plan: ['Rewrite the banner'],
    tools: [{ title: 'Write src/cart/shippingBanner.ts', kind: 'edit', ms: 1500 }],
    say: 'The line now reads in euros and names the threshold.',
    then: { write: [{ path: 'src/cart/shippingBanner.ts', content: bannerEur }] } },
  { match: '*', say: 'Done.' },
];
writeFileSync(`${D}/scripts/demo-script.json`, JSON.stringify(steps, null, 1));
