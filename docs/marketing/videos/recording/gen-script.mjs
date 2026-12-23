import { writeFileSync } from 'node:fs';
const delegateEngineer = { tool: 'colleagues_delegate', args: { agentType: 'software-engineer', to: 'Grace Hopper', brief: 'Add a discount-code field to checkout\nCustomers can type a code; apply it to the order total and show the saving. Keep the change in src/checkout.' } };
const delegateReviewer = { tool: 'colleagues_delegate', args: { agentType: 'code-reviewer', to: 'Edsger Dijkstra', brief: 'Review the discount-code change\nRead the engineer\'s branch for correctness and edge cases (expired codes, totals below zero) and report back.' } };
const code = `export type DiscountCode = { code: string; percentOff: number; expiresOn: string };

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
const test = `import { describe, expect, it } from 'vitest';
import { applyDiscount } from './applyDiscount';
const D = process.env.DEMO_DIR;
if (!D) throw new Error('Set DEMO_DIR to the private folder reset.sh printed (see ../README.md).');

describe('applyDiscount', () => {
  it('takes 10% off with HARBOR10', () => {
    expect(applyDiscount(80, 'harbor10', '2027-01-12')).toBe(72);
  });

  it('ignores an expired code', () => {
    expect(applyDiscount(80, 'HARBOR10', '2027-04-01')).toBe(80);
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
const steps = [
  { match: 'Show how much more to spend for free shipping on the cart page', title: 'Free-shipping banner',
    plan: ['Read the cart', 'Write shippingBanner', 'Install a browser to check the page'],
    tools: [{ title: 'Read src/cart.ts', kind: 'read', ms: 1200 }, { title: 'Write src/cart/shippingBanner.ts', kind: 'edit', ms: 1800 }],
    say: 'The cart now says how much more to spend for free shipping. It is committed on its branch.',
    then: { write: [{ path: 'src/cart/shippingBanner.ts', content: banner }], commit: true,
      permission: { title: 'npm install --save-dev playwright', kind: 'execute', yes: 'Installed playwright and checked the banner in the cart page.', no: 'I did not check the page in a browser, as you asked.' } } },
  { match: 'Let customers apply a discount code at checkout', title: 'Discount codes at checkout',
    plan: ['Read the cart and checkout code', 'Write the acceptance criteria', 'Hand the work out', 'Check the reports'],
    tools: [{ title: 'Read src/cart.ts', kind: 'read', ms: 1500 }, { title: 'Write acceptance criteria', kind: 'edit', ms: 2000 }],
    say: 'Acceptance criteria: a code takes a percentage off the order total, an expired or unknown code changes nothing, the total never goes below zero.\n\nI gave the build to Grace and the review to Edsger.',
    then: { call: [delegateEngineer, delegateReviewer] } },
  { match: 'Customers can type a code; apply it to the order total and show the saving. Keep the change in src/checkout.', title: 'Discount code field',
    plan: ['Read the cart', 'Write applyDiscount', 'Add its tests', 'Install vitest and run them'],
    tools: [{ title: 'Read src/cart.ts', kind: 'read', ms: 1500 }, { title: 'Write src/checkout/applyDiscount.ts', kind: 'edit', ms: 2200 }, { title: 'Write src/checkout/applyDiscount.test.ts', kind: 'edit', ms: 1800 }],
    say: 'I added applyDiscount with two codes, expiry and a floor at zero, and committed it with its tests.',
    then: { write: [{ path: 'src/checkout/applyDiscount.ts', content: code }, { path: 'src/checkout/applyDiscount.test.ts', content: test }], commit: true,
      permission: { title: 'npm install --save-dev vitest', kind: 'execute', yes: 'Installed vitest. Tests pass: 2 passed.', no: 'I left the tests unrun, as you asked.' } } },
  { match: 'Read the engineer\'s branch for correctness and edge cases (expired codes, totals below zero) and report back.', title: 'Review discount codes',
    plan: ['Read the diff', 'Check the edge cases', 'Report'],
    tools: [{ title: 'Read the diff on office/discount-code-field', kind: 'read', ms: 2500 }, { title: 'Check expiry and a zero total', kind: 'search', ms: 2500 }],
    say: 'Looks correct. Expiry and the zero floor are covered by the tests. One suggestion: move the code list out of the module once there are more than a handful.' },
  { match: '*', say: 'Discount codes are ready for you to review.\n\n- A code takes a percentage off the order total; an unknown or expired code changes nothing, and the total never goes below zero.\n- Grace built it with two tests, and they pass.\n- Edsger reviewed it: correct, with one small suggestion for later.' },
];
writeFileSync(`${D}/scripts/demo-script.json`, JSON.stringify(steps, null, 1));
