import { HarnessUnavailableFailure } from './HarnessUnavailableFailure';

/** The computer's managed settings refuse a session without tools; one with tools may still open. */
export class ToollessRefusedFailure extends HarnessUnavailableFailure {
  constructor(harnessId: string) {
    super(harnessId, 'the managed settings of this computer refuse a session without tools');
  }
}
