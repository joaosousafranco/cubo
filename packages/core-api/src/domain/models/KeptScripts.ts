// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  KeptScriptNames,
  MAX_LISTED_SCRIPTS,
  MAX_SCRIPT_BYTES,
  MAX_SCRIPT_DESCRIPTION,
  MAX_SCRIPT_NAME,
  MAX_SCRIPT_USAGE,
  SCRIPT_PATH_TOKEN,
  SCRIPT_STAGING,
  type ScriptScope,
} from '@cubo/contract/kernel/KeptScripts';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { InvalidKeptScriptFailure } from './InvalidKeptScriptFailure';
import type { KeptScript, ScriptPlace } from './KeptScript';

/** What an agent sends to propose keeping a script. */
export type ScriptProposalInput = {
  readonly path: string;
  readonly name: string;
  readonly description: string;
  readonly usage: string;
};

/** A proposal as the office reads it: where it is staged, what it is called and how it runs. */
export type ReadProposal = {
  readonly stagedPath: string;
  readonly name: string;
  readonly extension: string;
  readonly description: string;
  readonly usage: string;
};

/** A kept script as a first prompt lists it. */
export type ListedScript = {
  readonly name: string;
  readonly description: string;
  readonly usage: string;
  readonly path: string;
};

const SEGMENT = /^[\w@+-][\w.@+-]*$/;
const EXTENSION = /^[A-Za-z0-9]+$/;
const BLOCK_TITLE = '[Kept scripts: run one of these instead of redoing its work]';

/** The rules of kept scripts: what may be proposed, where files go, what a floor sees, and how a first prompt lists them. */
@Injectable()
export class KeptScripts {
  constructor(private readonly names: KeptScriptNames) {}

  readProposal(input: ScriptProposalInput): Result<ReadProposal, InvalidKeptScriptFailure> {
    const stagedPath = input.path.trim();
    const inside = stagedPath.startsWith(`${SCRIPT_STAGING}/`)
      ? stagedPath.slice(SCRIPT_STAGING.length + 1)
      : '';
    const segments = inside.split('/');
    if (!inside || !segments.every((segment) => SEGMENT.test(segment))) {
      return this.refuse(
        `Write the script in ${SCRIPT_STAGING}/ in your folder, and give its path from there.`,
      );
    }
    const file = segments.at(-1)!;
    const dot = file.lastIndexOf('.');
    const extension = dot > 0 ? file.slice(dot + 1) : '';
    if (!EXTENSION.test(extension)) {
      return this.refuse(
        'The script’s file needs an extension of letters and digits, such as .mjs, .py or .sh.',
      );
    }
    if (!this.names.isName(input.name)) {
      return this.refuse(
        `The name must be kebab-case, at most ${MAX_SCRIPT_NAME} characters, such as db-report.`,
      );
    }
    const description = input.description.trim();
    if (!description || description.length > MAX_SCRIPT_DESCRIPTION) {
      return this.refuse(`Say what it does in at most ${MAX_SCRIPT_DESCRIPTION} characters.`);
    }
    const usage = input.usage.trim();
    if (!usage.includes(SCRIPT_PATH_TOKEN) || usage.length > MAX_SCRIPT_USAGE) {
      return this.refuse(
        `Say how to run it in at most ${MAX_SCRIPT_USAGE} characters, with ${SCRIPT_PATH_TOKEN} where its path goes.`,
      );
    }
    return Ok({ stagedPath, name: input.name, extension, description, usage });
  }

  /** A script's text: at most {@link MAX_SCRIPT_BYTES}, valid UTF-8, with no NUL. */
  readText(bytes: Uint8Array): Result<string, InvalidKeptScriptFailure> {
    if (bytes.byteLength > MAX_SCRIPT_BYTES) {
      return this.refuse(`The script is larger than ${MAX_SCRIPT_BYTES / 1024} KB.`);
    }
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      return this.refuse('The script is not UTF-8 text.');
    }
    return text.includes('\0') ? this.refuse('The script is not text: it holds a NUL.') : Ok(text);
  }

  fileOf(name: string, extension: string): string {
    return `${name}.${extension}`;
  }

  placeOf(script: Pick<KeptScript, 'scope' | 'floorId'>): ScriptPlace {
    return script.scope === 'global'
      ? { scope: 'global' }
      : { scope: 'floor', floorId: script.floorId };
  }

  /** The kept scripts a task on the floor sees: the floor's own and the global ones, oldest first. */
  visibleOn(scripts: readonly KeptScript[], floorId: string): readonly KeptScript[] {
    return scripts
      .filter((script) => script.kept && (script.scope === 'global' || script.floorId === floorId))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  /** The kept script a name means on a floor. */
  matching(scripts: readonly KeptScript[], floorId: string, name: string): KeptScript | undefined {
    return this.visibleOn(scripts, floorId).find((script) => script.name === name);
  }

  /** The floor whose own script of the same name blocks moving a script to every floor, or back to its own floor. */
  scopeClash(
    scripts: readonly KeptScript[],
    script: KeptScript,
    to: ScriptScope,
  ): string | undefined {
    return scripts.find(
      (other) =>
        other.id !== script.id &&
        other.kept &&
        other.scope === 'floor' &&
        other.name === script.name &&
        (to === 'global' || other.floorId === script.floorId),
    )?.floorId;
  }

  /**
   * The block a task's first prompt carries after the notebook: the scripts given, oldest first, at most
   * {@link MAX_LISTED_SCRIPTS} (the newest), each with how to run it from its full path. Empty without scripts.
   */
  scriptsBlock(scripts: readonly ListedScript[]): string {
    if (scripts.length === 0) return '';
    const lines = scripts.slice(-MAX_LISTED_SCRIPTS).map((script) => {
      const path = script.path.includes(' ') ? `"${script.path}"` : script.path;
      return `- ${script.name}: ${script.description} Run: ${script.usage.replaceAll(SCRIPT_PATH_TOKEN, path)}`;
    });
    return `${BLOCK_TITLE}\n${lines.join('\n')}\n\n`;
  }

  private refuse<T>(message: string): Result<T, InvalidKeptScriptFailure> {
    return Fail(new InvalidKeptScriptFailure(message));
  }
}
