import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { BrowserFrame } from '../../domain/models/Browser';
import type { BrowserFailure } from '../../domain/models/BrowserFailure';
import type { CdpConnection, CdpEvent } from '../cdp-connection/CdpConnection';
import type { CdpFields, Fields } from '../cdp-fields/CdpFields';

/** How the picture is sent: JPEG at a quality that keeps text readable and frames small. */
const QUALITY = 80;

/**
 * Pictures of a browser that something else drives (the agent's Playwright, say), over a DevTools connection of its own:
 * of its newest page, following a page that opens later, and falling back to another when the page closes.
 */
export class PageScreen {
  private target: string | undefined;
  private session: string | undefined;
  private url = '';

  constructor(
    private readonly cdp: CdpConnection,
    private readonly fields: CdpFields,
    private readonly width: number,
    private readonly height: number,
    private readonly scale: number,
    private readonly onFrame: (frame: BrowserFrame) => void,
  ) {}

  async start(): Promise<Result<void, BrowserFailure>> {
    this.cdp.on((event) => this.heard(event));
    const [, failure] = await this.cdp.send('Target.setDiscoverTargets', { discover: true });
    if (failure) return Fail(failure);
    return this.newest();
  }

  stop(): void {
    this.cdp.close();
  }

  private async newest(): Promise<Result<void, BrowserFailure>> {
    const [targets, failure] = await this.cdp.send('Target.getTargets');
    if (failure) return Fail(failure);
    const page = this.fields
      .list(targets, 'targetInfos')
      .filter((info) => this.fields.text(info, 'type') === 'page')
      .at(-1);
    if (page) await this.attach(this.fields.text(page, 'targetId'), this.fields.text(page, 'url'));
    return Ok(undefined);
  }

  private async attach(targetId: string, url: string): Promise<void> {
    const previous = this.session;
    this.target = targetId;
    this.url = url;
    this.session = undefined;
    if (previous) void this.cdp.send('Target.detachFromTarget', { sessionId: previous });
    const [attached] = await this.cdp.send('Target.attachToTarget', { targetId, flatten: true });
    if (!attached || this.target !== targetId) return;
    const sessionId = this.fields.text(attached, 'sessionId');
    this.session = sessionId;
    const size = {
      maxWidth: Math.round(this.width * this.scale),
      maxHeight: Math.round(this.height * this.scale),
    };
    await this.cdp.send(
      'Page.startScreencast',
      { format: 'jpeg', quality: QUALITY, ...size },
      sessionId,
    );
  }

  private heard(event: CdpEvent): void {
    if (event.method === 'Target.targetCreated') {
      const info = this.fields.record(event.params, 'targetInfo');
      if (this.fields.text(info, 'type') === 'page')
        void this.attach(this.fields.text(info, 'targetId'), this.fields.text(info, 'url'));
    } else if (event.method === 'Target.targetInfoChanged') {
      const info = this.fields.record(event.params, 'targetInfo');
      if (this.fields.text(info, 'targetId') === this.target)
        this.url = this.fields.text(info, 'url');
    } else if (
      event.method === 'Target.targetDestroyed' &&
      this.fields.text(event.params, 'targetId') === this.target
    ) {
      this.target = undefined;
      this.session = undefined;
      void this.newest();
    } else if (
      event.method === 'Page.screencastFrame' &&
      this.session &&
      event.sessionId === this.session
    ) {
      this.framed(event.params, this.session);
    }
  }

  private framed(params: Fields, sessionId: string): void {
    void this.cdp.send('Page.screencastFrameAck', { sessionId: params.sessionId }, sessionId);
    const metadata = this.fields.record(params, 'metadata');
    this.onFrame({
      data: this.fields.text(params, 'data'),
      width: this.fields.number(metadata, 'deviceWidth'),
      height: this.fields.number(metadata, 'deviceHeight'),
      ...(this.url ? { url: this.url } : {}),
    });
  }
}
