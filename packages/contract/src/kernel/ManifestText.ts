import type { AgentManifestFields } from './AgentManifest';

/** An agent type written as the text of its AGENT.md. */
export class ManifestText {
  /**
   * An agent type as an AGENT.md: its fields as frontmatter, then the persona its people are given. Lists are written
   * comma-separated; a field left out means the default, and a type on any harness has no harness line.
   */
  manifestOf(type: AgentManifestFields): string {
    const lines: [string, string | undefined][] = [
      ['title', this.quoted(type.title)],
      ['description', type.description ? this.quoted(type.description) : undefined],
      ['harness', type.harnessId],
      ['run-mode', type.defaultRunMode],
      ['model', type.model],
      ['effort', type.effort],
      ['skills', type.skills?.length ? type.skills.join(', ') : undefined],
      ['tools', type.tools ? type.tools.join(', ') || 'none' : undefined],
      ['may-write', type.mayWrite === false ? 'false' : undefined],
      ['may-run', type.mayRun === false ? 'false' : undefined],
      ['recurrent', type.recurrent ? 'true' : undefined],
    ];
    const front = lines.flatMap(([key, value]) =>
      value === undefined ? [] : [`${key}: ${value}`],
    );
    return ['---', ...front, '---', '', type.instructions.trim(), ''].join('\n');
  }

  /** A value as it is written in the frontmatter: as it is when plain, else quoted as JSON. */
  private quoted(value: string): string {
    return /^[\w .,()/-]*$/.test(value) && value.trim() === value ? value : JSON.stringify(value);
  }
}
