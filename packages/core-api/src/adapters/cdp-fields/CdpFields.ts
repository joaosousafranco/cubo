import { Injectable } from '@nestjs/common';

/** What the DevTools protocol answers: untyped JSON. */
export type Fields = Record<string, unknown>;

/** Reads what the DevTools protocol answers, which is untyped JSON, without casts. */
@Injectable()
export class CdpFields {
  text(fields: Fields, key: string): string {
    const value = fields[key];
    return typeof value === 'string' ? value : '';
  }

  number(fields: Fields, key: string): number {
    const value = fields[key];
    return typeof value === 'number' ? value : 0;
  }

  isFields(value: unknown): value is Fields {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  record(fields: Fields, key: string): Fields {
    const value = fields[key];
    return this.isFields(value) ? value : {};
  }

  list(fields: Fields, key: string): Fields[] {
    const value = fields[key];
    return Array.isArray(value) ? value.filter((item) => this.isFields(item)) : [];
  }
}
