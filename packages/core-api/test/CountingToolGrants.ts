import { ToolGrants } from '../src/communication/tools/tool-grants/ToolGrants';

/** The office's tool keys, numbered so a test can tell them: `<prefix>-1`, `<prefix>-2`… */
export class CountingToolGrants extends ToolGrants {
  private issued = 0;

  constructor(private readonly prefix = 'key') {
    super();
  }

  protected override newToken(): string {
    this.issued += 1;
    return `${this.prefix}-${this.issued}`;
  }
}
