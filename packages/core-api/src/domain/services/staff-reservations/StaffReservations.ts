import { Injectable } from '@nestjs/common';

/**
 * People picked for a task that is not in the journal yet: from the moment staffing picks them until the task is saved, a
 * sweep sees them as held, so nobody leaves with a task on its way to them. Two tasks may pick the same person; they stay
 * reserved until both let go.
 */
@Injectable()
export class StaffReservations {
  private readonly held = new Map<string, number>();

  reserve(staffId: string): void {
    this.held.set(staffId, (this.held.get(staffId) ?? 0) + 1);
  }

  release(staffId: string): void {
    const count = this.held.get(staffId) ?? 0;
    if (count > 1) this.held.set(staffId, count - 1);
    else this.held.delete(staffId);
  }

  isReserved(staffId: string): boolean {
    return this.held.has(staffId);
  }
}
