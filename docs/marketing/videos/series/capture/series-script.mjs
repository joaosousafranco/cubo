// Writes demo-script.json for the series clips: what the demo ACP agent does for each task (titles, steps, files, delegation).
// The agent content is scripted; everything else (floors, delegation, own copies, review, accept) is the real office. See ../../README.md.
const D = process.env.DEMO_DIR;
if (!D) throw new Error('Set DEMO_DIR to the private folder (see ../../README.md).');
import { writeFileSync } from 'node:fs';
import { snapshot } from './lib.mjs';
const types = (await snapshot()).agentTypes;
const typeId = (title) => types.find((t) => t.title === title).id;
const post = `# Launch post: draft 1

**Cubo is not only for code.**

Any work you can describe, you can staff. Give a Growth & Marketing Director,
a Content Writer and a Community Manager a floor, and they plan the posts,
write them and answer the comments, while you review what they hand you.

Open source, free, on your machine. What would you staff first?
`;
const delegateWriter = { tool: 'colleagues_delegate', args: { agentType: typeId('Content Writer'), to: 'Maya Angelou', brief: 'Write the launch post\nOne short LinkedIn post: Cubo is not only for code. Any work you can describe, you can staff. End on a question.' } };
const delegateCommunity = { tool: 'colleagues_delegate', args: { agentType: typeId('Community Manager'), to: 'Dale Carnegie', brief: 'Answer the comments\nReply to every comment on the launch post within a day: thank, answer, point to the repository.' } };
const steps = [
  { match: 'Plan the launch posts and answer comments', title: 'Launch posts and replies',
    plan: ['Read the strategy', 'Plan the posts', 'Hand out the writing', 'Hand out the replies'],
    tools: [{ title: 'Read docs/STRATEGY.md', kind: 'read', ms: 1500 }, { title: 'Plan the posts and the replies', kind: 'edit', ms: 2000 }],
    say: 'The plan: two posts a week, replies within a day.\n\nI gave the post to Maya and the replies to Dale.',
    then: { call: [delegateWriter, delegateCommunity] } },
  { match: 'One short LinkedIn post: Cubo is not only for code.', title: 'Launch post draft',
    plan: ['Read the plan', 'Write the post', 'Check the tone'],
    tools: [{ title: 'Read docs/STRATEGY.md', kind: 'read', ms: 1500 }, { title: 'Write posts/launch-post.md', kind: 'edit', ms: 2200 }],
    say: 'The draft is in posts/launch-post.md: one idea, under 120 words, ends on a question.',
    ms: 3000,
    then: { write: [{ path: 'posts/launch-post.md', content: post }], commit: true } },
  { match: 'Reply to every comment on the launch post within a day', title: 'Comment replies',
    plan: ['Read the comments', 'Draft the replies'],
    tools: [{ title: 'Read comments/launch-post.md', kind: 'read', ms: 1500 }, { title: 'Write replies/launch-post.md', kind: 'edit', ms: 2000 }],
    say: 'Three replies drafted, each thanks the person and points to the repository.',
    ms: 3000,
    then: { write: [{ path: 'replies/launch-post.md', content: '# Replies\n\n1. Thanks, Ana! Yes, any ACP harness works. The repository has the list.\n2. Good question, Rui: it all runs on your machine.\n3. Thank you! The review desk is the next post.\n' }], commit: true } },
  // the folder floor
  { match: 'Update the pricing section of the proposal', title: 'Proposal: new pricing',
    plan: ['Read the proposal', 'Rewrite the pricing section'],
    tools: [{ title: 'Read proposal.md', kind: 'read', ms: 1500 }, { title: 'Write proposal.md', kind: 'edit', ms: 2200 }],
    say: 'The pricing section now has the three monthly plans.',
    then: { write: [{ path: 'proposal.md', content: '# Proposal: Harbor Café fit-out\n\n## Scope\nNew counter, seating for 24, signage.\n\n## Pricing\n\n- Essential: 4,800 EUR\n- Standard: 6,200 EUR\n- Premium: 8,900 EUR\n\n## Timeline\nSix weeks from signing.\n' }] } },
  { match: 'Fix the dates in the contract', title: 'Contract: fix the dates',
    plan: ['Read the contract', 'Fix the dates'],
    tools: [{ title: 'Read contract.md', kind: 'read', ms: 1500 }, { title: 'Write contract.md', kind: 'edit', ms: 2000 }],
    say: 'The start and end dates now match the timeline: 2027-02-01 to 2027-03-15.',
    then: { write: [{ path: 'contract.md', content: '# Fit-out contract\n\nParties: Harbor Café and Northline Interiors.\n\nStart: 2027-02-01\nEnd: 2027-03-15\n\nPayment: 30% on signing, 70% on handover.\n' }] } },
  { match: '*', say: 'The launch posts are drafted and ready for you to review.\n\n- Maya wrote the launch post: one idea, under 120 words, ending on a question.\n- Dale drafted three replies to the comments, each pointing to the repository.\n- Nothing is published until you approve it.' },
];
writeFileSync(`${D}/scripts/demo-script.json`, JSON.stringify(steps, null, 1));
