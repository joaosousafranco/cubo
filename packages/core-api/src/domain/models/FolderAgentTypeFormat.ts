import { Injectable } from '@nestjs/common';
import type { AgentType } from './AgentType';
import type { FolderAgentType } from './FolderAgentType';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillFiles } from './SkillFiles';

const NAME = /^[A-Za-z0-9][\w.-]{0,63}$/;

/** Writes an agent type as the Markdown file a floor's folder keeps, and reads one back. */
@Injectable()
export class FolderAgentTypeFormat {
  constructor(private readonly skillFiles: SkillFiles) {}

  /**
   * An agent type as the `<id>.md` a harness reads: frontmatter with its id and what it is for, then its instructions. The
   * description is kept to one line so the frontmatter stays valid; its office-side model and tools are left out.
   */
  agentTypeToMarkdown(
    type: Pick<AgentType, 'id' | 'title' | 'description' | 'instructions'>,
  ): string {
    const description = (type.description.trim() || type.title).replace(/\s+/g, ' ').trim();
    const body = type.instructions.trim();
    const front = `---\nname: ${type.id}\ndescription: ${description}\n---`;
    return body ? `${front}\n\n${body}\n` : `${front}\n`;
  }

  /** Reads an agent file: frontmatter with `name` and `description` (and maybe `model`), then what the agent is told. */
  folderAgentTypeFrom(text: string, path: string): FolderAgentType | undefined {
    const lines = text.replace(/^﻿/, '').replace(/\r\n/g, '\n').split('\n');
    const end = lines.indexOf('---', 1);
    if (lines[0] !== '---' || end < 0) return undefined;
    const fields = this.skillFiles.frontmatter(lines.slice(1, end));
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
}
