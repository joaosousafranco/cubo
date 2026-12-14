import type { Clock } from '../../domain/ports/System';

export class SystemClock implements Clock {
  now(): string {
    return new Date().toISOString();
  }
}
