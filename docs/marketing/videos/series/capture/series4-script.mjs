// Writes demo-script.json for series clip 4 (attention center): one task asks to run a command (an approval waits), the other finishes (work waits for review).
// The agent's content is scripted; the bell, its tabs and the approval are the real office. See ../../README.md.
const D = process.env.DEMO_DIR;
if (!D) throw new Error('Set DEMO_DIR to the private folder (see ../../README.md).');
import { writeFileSync } from 'node:fs';
const steps = [
  { match: 'Add a discount-code field to checkout', title: 'Discount-code field',
    plan: ['Read the cart', 'Write applyDiscount', 'Install vitest and run the tests'],
    tools: [{ title: 'Read src/cart.ts', kind: 'read', ms: 1200 }, { title: 'Write src/checkout/applyDiscount.ts', kind: 'edit', ms: 1800 }],
    say: 'I added applyDiscount and committed it. Tests pass: 2 passed.',
    then: { write: [{ path: 'src/checkout/applyDiscount.ts', content: 'export const applyDiscount = (total: number, code: string): number => (code.toUpperCase() === \'HARBOR10\' ? total * 0.9 : total);\n' }, { path: 'src/checkout/applyDiscount.test.ts', content: 'import { expect, it } from \'vitest\';\nimport { applyDiscount } from \'./applyDiscount\';\nit(\'takes 10% off\', () => expect(applyDiscount(80, \'harbor10\')).toBe(72));\n' }], commit: true,
      permission: { title: 'npm install --save-dev vitest', kind: 'execute', yes: 'Installed vitest. Tests pass: 2 passed.', no: 'I left the tests unrun, as you asked.' } } },
  { match: 'Show how much more to spend for free shipping on the cart page', title: 'Free-shipping banner',
    plan: ['Read the cart', 'Write shippingBanner', 'Add its test'],
    tools: [{ title: 'Read src/cart.ts', kind: 'read', ms: 1200 }, { title: 'Write src/cart/shippingBanner.ts', kind: 'edit', ms: 1500 }],
    say: 'The cart now says how much more to spend for free shipping. It is committed on its branch, with a test.',
    then: { write: [{ path: 'src/cart/shippingBanner.ts', content: 'export const shippingBanner = (total: number): string => (total >= 60 ? \'Free shipping on this order\' : `Add ${(60 - total).toFixed(2)} more for free shipping`);\n' }, { path: 'src/cart/shippingBanner.test.ts', content: 'import { expect, it } from \'vitest\';\nimport { shippingBanner } from \'./shippingBanner\';\nit(\'says how much more\', () => expect(shippingBanner(50)).toBe(\'Add 10.00 more for free shipping\'));\n' }], commit: true } },
  { match: '*', say: 'Done.' },
];
writeFileSync(`${D}/scripts/demo-script.json`, JSON.stringify(steps, null, 1));
