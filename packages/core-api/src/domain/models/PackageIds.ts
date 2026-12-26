import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { InvalidToolFailure } from './InvalidToolFailure';
import type { PackageManager } from './ToolCatalogue';

/** What an id of each manager looks like: letters, digits and a few dots and dashes; never a slash, a colon, a space or a leading dash. */
const ID_SHAPES: Readonly<Record<PackageManager, RegExp>> = {
  brew: /^[a-z0-9][a-z0-9+._@-]{0,99}$/,
  apt: /^[a-z0-9][a-z0-9+._@-]{0,99}$/,
  winget: /^[A-Za-z0-9][A-Za-z0-9.-]{0,127}$/,
};

/** A version as the managers print it: `1.7.1`, `1.7.1-3`, `2:1.7~rc1+dfsg`. It ends in a letter, digit or `~`: apt reads a trailing `-` or `+` as remove or install. */
const VERSION_SHAPE = /^[A-Za-z0-9](?:[A-Za-z0-9.+:~_-]{0,62}[A-Za-z0-9~])?$/;

/** Checks the package ids and versions an agent names, before any install is built from them. */
@Injectable()
export class PackageIds {
  /** The id, when it has the shape its manager uses. */
  check(manager: PackageManager, id: string): Result<string, InvalidToolFailure> {
    return ID_SHAPES[manager].test(id)
      ? Ok(id)
      : Fail(
          new InvalidToolFailure(
            `Not a ${manager} package id: use only the letters, digits and . - _ + @ the manager's own name for the package has (no spaces, slashes, colons, quotes or a leading dash).`,
            'packageId',
          ),
        );
  }

  /** The version, when it is only the characters a version has. */
  checkVersion(version: string): Result<string, InvalidToolFailure> {
    return VERSION_SHAPE.test(version)
      ? Ok(version)
      : Fail(
          new InvalidToolFailure(
            'Not a version: use only letters, digits and . + : ~ _ - .',
            'version',
          ),
        );
  }
}
