import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { InvalidSkillSourceFailure } from './InvalidSkillSourceFailure';
import type { SkillSource, SkillSourceKind } from './SkillSource';

const REF = /^[A-Za-z0-9_][\w./-]{0,199}$/;

const MAX_NAME = 80;

/** Reads the address, name and pin of a skill source, checked. */
@Injectable()
export class SkillSourceRefs {
  /** A pin as the user wrote it, checked: a commit, a tag or a branch name, never an option for git. */
  sourceRefFrom(raw: string | undefined): Result<string | undefined, InvalidSkillSourceFailure> {
    const ref = raw?.trim();
    if (!ref) return Ok(undefined);
    return REF.test(ref) && !ref.includes('..')
      ? Ok(ref)
      : Fail(new InvalidSkillSourceFailure(`${ref} is not a commit, a tag or a branch.`));
  }

  /** A source's name as the user wrote it: trimmed, at most 80 characters; empty leaves it out. */
  sourceNameFrom(raw: string | undefined): Result<string | undefined, InvalidSkillSourceFailure> {
    const name = raw?.trim();
    if (!name) return Ok(undefined);
    return name.length <= MAX_NAME
      ? Ok(name)
      : Fail(new InvalidSkillSourceFailure(`A source's name has at most ${MAX_NAME} characters.`));
  }

  /** A source from what the user gave: a web address, read over http or https. */
  skillSourceFrom(input: {
    readonly id: string;
    readonly kind: SkillSourceKind;
    readonly url: string;
    readonly now: string;
  }): Result<SkillSource, InvalidSkillSourceFailure> {
    const url = input.url.trim();
    if (!URL.canParse(url) || !/^https?:$/.test(new URL(url).protocol)) {
      return Fail(
        new InvalidSkillSourceFailure('A skill source is a web address starting with https://.'),
      );
    }
    return Ok({ id: input.id, kind: input.kind, url, addedAt: input.now });
  }
}
