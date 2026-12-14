import { clip, trimChars } from '../oracle/OracleText';

/** The longest title an agent type has. */
export const MAX_TYPE_TITLE = 40;

/** The longest description an agent type has, as the user may write it. */
export const MAX_TYPE_DESCRIPTION = 2000;

/** What the office reads from a model about a type the user described only by its instructions. */
export type TypeIdentity = { readonly title?: string; readonly description?: string };

const FALLBACK = 'Agent type';

export function typeIdentityInstruction(instructions: string): string {
  return (
    'These are the instructions for a kind of coding agent in an office. Give it a job title of 2 to 4 words (for ' +
    'example: Code reviewer, Payments developer, Release manager) and a one-sentence description of what it does. Use ' +
    'the language of the instructions. Reply with exactly two lines and nothing else:\nTitle: <the title>\n' +
    `Description: <the description>\n\nThe instructions:\n${clip(instructions)}`
  );
}

/** The title and description in a model's answer, from its lines labelled "Title:" and "Description:". */
export function parseTypeIdentity(answer: string): TypeIdentity {
  const title = labelled(answer, 'title')?.replace(/[. ]+$/, '');
  const description = labelled(answer, 'description');
  return {
    ...(title ? { title: shortened(title) } : {}),
    ...(description ? { description: description.slice(0, MAX_TYPE_DESCRIPTION) } : {}),
  };
}

/** A title from the instructions themselves, for when no model can give one: their first sentence, shortened. */
export function fallbackTitle(instructions: string): string {
  const line =
    instructions
      .split('\n')
      .map(plain)
      .find((one) => one.length > 0) ?? '';
  const sentence = line.split(/[.!?:;]/)[0]!.trim();
  return sentence ? shortened(sentence) : FALLBACK;
}

function labelled(answer: string, label: string): string | undefined {
  for (const raw of answer.split('\n')) {
    const line = plain(raw);
    if (line.toLowerCase().startsWith(`${label}:`)) {
      const value = trimChars(line.slice(label.length + 1), '"\'“”‘’ ');
      if (value) return value;
    }
  }
  return undefined;
}

function plain(line: string): string {
  return line
    .replaceAll('**', '')
    .replaceAll('`', '')
    .replace(/^[\s#>*-]+/, '')
    .trim();
}

function shortened(text: string): string {
  if (text.length <= MAX_TYPE_TITLE) return text;
  const cut = text.slice(0, MAX_TYPE_TITLE - 1);
  const space = cut.lastIndexOf(' ');
  if (space <= MAX_TYPE_TITLE / 2) return text.slice(0, MAX_TYPE_TITLE);
  return `${cut.slice(0, space).replace(/[ ,;:-]+$/, '')}…`;
}
