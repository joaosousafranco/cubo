import { Injectable } from '@nestjs/common';
import type { Clock } from '../../domain/ports/System';

@Injectable()
export class SystemClock implements Clock {
  now(): string {
    return new Date().toISOString();
  }
}
