import { frontmatter } from '../library/Skill';
import type { AgentType } from './AgentType';

/** An agent a floor's folder defines for its harnesses (`.claude/agents/<name>.md`): read-only in the office. */
export type FolderAgentType = {
  readonly id: string;
  readonly description: string;
  /** The model it asks for, as the file names it. */
  readonly model?: string;
  /** What it is told: the file after its frontmatter. */
  readonly instructions: string;
  /** Its file, from the folder's top. */
  readonly path: string;
};

const NAME = /^[A-Za-z0-9][\w.-]{0,63}$/;

/**
 * An agent type as the `<id>.md` a harness reads: frontmatter with its id and what it is for, then its instructions. The
 * description is kept to one line so the frontmatter stays valid; its office-side model and tools are left out.
 */
export function agentTypeToMarkdown(type: Pick<AgentType, 'id' | 'title' | 'description' | 'instructions'>): string {
  const description = (type.description.trim() || type.title).replace(/\s+/g, ' ').trim();
  const body = type.instructions.trim();
  const front = `---\nname: ${type.id}\ndescription: ${description}\n---`;
  return body ? `${front}\n\n${body}\n` : `${front}\n`;
}

/** Reads an agent file: frontmatter with `name` and `description` (and maybe `model`), then what the agent is told. */
export function folderAgentTypeFrom(text: string, path: string): FolderAgentType | undefined {
  const lines = text.replace(/^﻿/, '').replace(/\r\n/g, '\n').split('\n');
  const end = lines.indexOf('---', 1);
  if (lines[0] !== '---' || end < 0) return undefined;
  const fields = frontmatter(lines.slice(1, end));
  const id = fields.get('name') ?? '';
  const description = fields.get('description') ?? '';
  if (!NAME.test(id) || !description) return undefined;
  const model = fields.get('model');
  return {
    id,
    description,
    ...(model ? { model } : {}),
    instructions: lines
      .slice(end + 1)
      .join('\n')
      .trim(),
    path,
  };
}
