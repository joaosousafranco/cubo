/** A question of the reply and the answer the user picked for it. */
export type PickedAnswer = { readonly question: string; readonly answer: string };

/** The reply a user's picked answers make. */
export class Answers {
  /** The message the picked answers make: each question, then its answer. */
  replyText(answers: readonly PickedAnswer[]): string {
    return answers.map(({ question, answer }) => `${question}\n→ ${answer}`).join('\n\n');
  }
}
