import { Injectable } from '@nestjs/common';

/** The ids under which the office writes the floor's library into a harness folder. */
@Injectable()
export class MaterializedIds {
  /** The id under which a floor's materialized set for a home folder is kept. */
  materializedId(floorId: string, home: string): string {
    return `${floorId}:${home}`;
  }
}
