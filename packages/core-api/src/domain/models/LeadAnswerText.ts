import { Injectable } from '@nestjs/common';
import {
  LEAD_BRIEF_CHARS,
  LEAD_READS_CHARS,
  LEAD_ROLE,
  type LeadAnswer,
  type LeadQuestion,
} from './LeadAnswer';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OracleText } from './OracleText';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { type ReplyQuestion, TurnReading } from './TurnReading';

const RULE_TITLE_CHARS = 60;

/** Asks a floor's lead to answer, reads the answer, and writes what the user and the lead read. */
@Injectable()
export class LeadAnswerText {
  constructor(
    private readonly oracleText: OracleText,
    private readonly turnReading: TurnReading,
  ) {}

  /** The question the lead's model is asked about a person's questions. */
  leadAnswerInstruction(question: LeadQuestion): string {
    const {
      lead,
      floorName,
      person,
      task,
      reply,
      questions,
      instructions,
      asking,
      floor,
      spec,
      intended,
      midTurn,
    } = question;
    const end =
      reply.trim().length > LEAD_READS_CHARS
        ? `…${reply.trim().slice(-LEAD_READS_CHARS)}`
        : reply.trim();
    const brief = lead.instructions?.trim()
      ? [`Your own way of working:\n${this.oracleText.clip(lead.instructions, LEAD_BRIEF_CHARS)}`]
      : [];
    const rules =
      instructions.length > 0
        ? [`The floor's instructions:\n${instructions.map((each) => `- ${each}`).join('\n')}`]
        : [];
    return [
      `You are ${lead.name}, the lead of the floor "${floorName}". ${LEAD_ROLE}`,
      ...brief,
      `${person.name}, a ${person.type} on your floor, works on the task "${task.title}":`,
      '<<<',
      this.oracleText.clip(task.prompt),
      '>>>',
      ...(midTurn
        ? [
            'In the middle of their turn they ask you to pick one option:',
            questions
              .map(
                (each, index) => `${index + 1}. ${each.text}\nOptions: ${each.options.join(' / ')}`,
              )
              .join('\n'),
            'What they give with the question:',
          ]
        : [
            'Their last turn ended asking:',
            questions.map((each, index) => `${index + 1}. ${each.text}`).join('\n'),
            'The end of their reply:',
          ]),
      '<<<',
      end,
      '>>>',
      ...rules,
      ...(spec.trim() ? [`What the floor's product does:\n${spec.trim()}`] : []),
      ...(intended.trim()
        ? [`What this task intends to change in the spec:\n${intended.trim()}`]
        : []),
      'What the floor is doing:',
      `The task asking:\n${asking}`,
      ...(floor ? [`The floor’s other tasks:\n${floor}`] : []),
      'Answer a question only when the task, the reply or the floor’s instructions settle it, or when it asks how to do ' +
        'the work, which a lead decides. Leave to the user anything about what they want, the scope, money, deleting or ' +
        'publishing, access and secrets, the user’s own preferences or facts you do not know, and anything you are not ' +
        'sure of: pass those.',
      'Reply one line per question: "answer: <number> | <your short answer>" or "pass: <number>". When the same kind of ' +
        'question would keep coming back, you may add one line "rule: <an instruction for every task on this floor>"; ' +
        'the user decides on it. Reply nothing else.',
      ...(midTurn
        ? [
            'To answer, give one option’s name exactly as written. When you lean to an option but are not sure, answer ' +
              'with it and your doubt in words ("answer: 1 | <option>, but ask the user"): the user then decides, with ' +
              'that option recommended.',
          ]
        : []),
    ].join('\n');
  }

  /** The lead's answers, read from its model's lines; a question it did not answer stays the user's. */
  parseLeadAnswer(answer: string, count: number): LeadAnswer {
    const answers: (string | undefined)[] = Array.from({ length: count }, () => undefined);
    let rule: LeadAnswer['rule'];
    for (const raw of answer.split('\n')) {
      const line = raw.trim();
      const lower = line.toLowerCase();
      if (lower.startsWith('answer:')) {
        const [number = '', ...rest] = line.slice('answer:'.length).split('|');
        const index = Number.parseInt(number.trim(), 10) - 1;
        const text = this.oracleText.trimChars(rest.join('|').trim(), '"*`');
        if (index >= 0 && index < count && text) answers[index] = text;
      } else if (lower.startsWith('rule:') && !rule) {
        const text = this.oracleText.trimChars(line.slice('rule:'.length).trim(), '"*`');
        if (text) rule = { title: this.oracleText.clip(text, RULE_TITLE_CHARS), text };
      }
    }
    return { answers, ...(rule ? { rule } : {}) };
  }

  /** The message that carries the lead's answers to the person, one per question. */
  leadAnswerMessage(
    leadName: string,
    questions: readonly ReplyQuestion[],
    answers: readonly string[],
  ): string {
    const lines = questions.map(
      (question, index) => `${index + 1}. ${question.text}\n   → ${answers[index]}`,
    );
    return [`[${leadName}, the floor lead, answers your questions]`, ...lines].join('\n');
  }

  /**
   * The questions for the user, each with the lead's suggestion first among its quick answers when it had one, keeping the
   * answer the agent recommended.
   */
  withSuggestions(
    questions: readonly ReplyQuestion[],
    answers: readonly (string | undefined)[],
    maxOptions: number,
  ): ReplyQuestion[] {
    return questions.map((question, index) => {
      const suggested = answers[index];
      if (!suggested) return question;
      const options = [suggested, ...question.options.filter((option) => option !== suggested)];
      return {
        text: question.text,
        ...this.turnReading.withinLimit(options, question.recommended, maxOptions),
      };
    });
  }

  /** How the triage question reads when the floor has a lead: the lead hands out the work. */
  leadTriagePreface(leadName: string, floorName: string): string {
    return `You are ${leadName}, the lead of the floor "${floorName}", and you hand out its work. `;
  }
}
