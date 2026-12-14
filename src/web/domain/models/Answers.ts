/** A question of the reply and the answer the user picked for it. */
export type PickedAnswer = { readonly question: string; readonly answer: string };

/** The message the picked answers make: each question, then its answer. */
export function replyText(answers: readonly PickedAnswer[]): string {
  return answers.map(({ question, answer }) => `${question}\n→ ${answer}`).join('\n\n');
}
