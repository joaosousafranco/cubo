import { clip, trimChars } from './OracleText';

/** The longest short name a task gets from the office. */
export const MAX_NAME_LENGTH = 48;

export function namingInstruction(prompt: string): string {
  return (
    'Name this task in 2 to 5 words, like the title of a card on a work board (for example: Tic-tac-toe page, ' +
    'Refund rounding fix, Login page tests). Use the task’s language. Reply with the name only: no quotes, no full stop, ' +
    `no explanation. Do not do the task.\n\nThe task:\n${clip(prompt)}`
  );
}

/** The name in a model's answer: its first line with words, without Markdown, a "Name:" label, quotes or a full stop. */
export function shortName(answer: string): string {
  const first =
    answer
      .split('\n')
      .map((line) => line.trim())
      .find((line) => trimChars(line, '*#`" ').length > 0) ?? '';
  let line = first
    .replace(/^[# ]+/, '')
    .replaceAll('**', '')
    .replaceAll('`', '')
    .trim();
  if (line.toLowerCase().startsWith('name:')) line = line.slice(5).trim();
  line = trimChars(line, '"\'“”‘’ ').replace(/[. ]+$/, '');
  line = trimChars(line, '"“” ');
  if (line.length <= MAX_NAME_LENGTH) return line;
  const cut = line.slice(0, MAX_NAME_LENGTH - 1);
  const space = cut.lastIndexOf(' ');
  const kept = space > MAX_NAME_LENGTH / 2 ? cut.slice(0, space) : cut;
  return `${kept.replace(/[ ,;:-]+$/, '')}…`;
}
