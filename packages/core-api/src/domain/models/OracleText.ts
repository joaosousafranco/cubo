import { Injectable } from '@nestjs/common';

/** The longest part of a user's text the office puts in one of its own questions. */
export const MAX_PROMPT_CHARS = 2000;

/** Trims and clips the text the office asks its model about, and finds agent types it names. */
@Injectable()
export class OracleText {
  /** Trims any of the characters from both ends (C#'s string.Trim(params char[])). */
  trimChars(text: string, chars: string): string {
    let start = 0;
    let end = text.length;
    while (start < end && chars.includes(text[start]!)) start += 1;
    while (end > start && chars.includes(text[end - 1]!)) end -= 1;
    return text.slice(start, end);
  }

  clip(text: string, max = MAX_PROMPT_CHARS): string {
    const trimmed = text.trim();
    return trimmed.length > max ? `${trimmed.slice(0, max)}…` : trimmed;
  }

  /** The name an agent type goes by in the office's questions: its title in kebab case ("Code reviewer" is code-reviewer). */
  typeName(type: { readonly title: string }): string {
    return type.title
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '');
  }

  /** The type an answer names: by its name, else its title, else its id, ignoring case. */
  findTypeNamed<T extends { readonly id: string; readonly title: string }>(
    types: readonly T[],
    text: string | undefined,
  ): T | undefined {
    if (text === undefined) return undefined;
    const wanted = text.toLowerCase();
    return (
      types.find((t) => this.typeName(t) === wanted) ??
      types.find((t) => t.title.toLowerCase() === wanted) ??
      types.find((t) => t.id.toLowerCase() === wanted)
    );
  }
}
