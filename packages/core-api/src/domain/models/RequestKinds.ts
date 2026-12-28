import type { ToolKind } from '@cubo/contract/kernel/AgentActivity';
import { Injectable } from '@nestjs/common';

import type { Reported } from './Task';

/** What kind a request is read as. */
@Injectable()
export class RequestKinds {
  /** Its own, or the one its call's reports gave where it names none. */
  of({
    toolKind,
    reportedKind,
  }: { readonly toolKind?: ToolKind } & Reported): ToolKind | undefined {
    return toolKind ?? reportedKind;
  }
}
