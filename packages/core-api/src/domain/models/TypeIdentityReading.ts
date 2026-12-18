import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OracleText } from './OracleText';
import { MAX_TYPE_DESCRIPTION, MAX_TYPE_TITLE, type TypeIdentity } from './TypeIdentity';

const FALLBACK = 'Agent type';

/** Asks the office for an agent type's title, and reads its answer. */
@Injectable()
export class TypeIdentityReading {
  constructor(private readonly oracleText: OracleText) {}

  typeIdentityInstruction(instructions: string): string {
    return (
      'These are the instructions for a kind of coding agent in an office. Give it a job title of 2 to 4 words (for ' +
      'example: Code reviewer, Payments developer, Release manager) and a one-sentence description of what it does. Use ' +
      'the language of the instructions. Reply with exactly two lines and nothing else:\nTitle: <the title>\n' +
      `Description: <the description>\n\nThe instructions:\n${this.oracleText.clip(instructions)}`
    );
  }

  /** The title and description in a model's answer, from its lines labelled "Title:" and "Description:". */
  parseTypeIdentity(answer: string): TypeIdentity {
    const title = this.labelled(answer, 'title')?.replace(/[. ]+$/, '');
    const description = this.labelled(answer, 'description');
    return {
      ...(title ? { title: this.shortened(title) } : {}),
      ...(description ? { description: description.slice(0, MAX_TYPE_DESCRIPTION) } : {}),
    };
  }

  /** A title from the instructions themselves, for when no model can give one: their first sentence, shortened. */
  fallbackTitle(instructions: string): string {
    const line =
      instructions
        .split('\n')
        .map((line) => this.plain(line))
        .find((one) => one.length > 0) ?? '';
    const sentence = line.split(/[.!?:;]/)[0]!.trim();
    return sentence ? this.shortened(sentence) : FALLBACK;
  }

  private labelled(answer: string, label: string): string | undefined {
    for (const raw of answer.split('\n')) {
      const line = this.plain(raw);
      if (line.toLowerCase().startsWith(`${label}:`)) {
        const value = this.oracleText.trimChars(line.slice(label.length + 1), '"\'“”‘’ ');
        if (value) return value;
      }
    }
    return undefined;
  }

  private plain(line: string): string {
    return line
      .replaceAll('**', '')
      .replaceAll('`', '')
      .replace(/^[\s#>*-]+/, '')
      .trim();
  }

  private shortened(text: string): string {
    if (text.length <= MAX_TYPE_TITLE) return text;
    const cut = text.slice(0, MAX_TYPE_TITLE - 1);
    const space = cut.lastIndexOf(' ');
    if (space <= MAX_TYPE_TITLE / 2) return text.slice(0, MAX_TYPE_TITLE);
    return `${cut.slice(0, space).replace(/[ ,;:-]+$/, '')}…`;
  }
}
