import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

import { BrowserFailure } from '../../domain/models/BrowserFailure';
import { CdpConnection, type CdpSocket } from '../cdp-connection/CdpConnection';

/** How long a browser gets to answer a new connection. */
const OPEN_TIMEOUT_MS = 10_000;

/** WebSockets to Chrome's DevTools endpoints. */
@Injectable()
export class CdpSockets {
  protected readonly timeoutMs: number = OPEN_TIMEOUT_MS;

  open(url: string): Promise<Result<CdpSocket, BrowserFailure>> {
    return new Promise((resolve) => {
      const socket = new WebSocket(url);
      const timer = setTimeout(() => {
        socket.close();
        resolve(Fail(new BrowserFailure('The browser did not answer.')));
      }, this.timeoutMs);
      socket.addEventListener('open', () => {
        clearTimeout(timer);
        resolve(
          Ok({
            send: (text) => socket.send(text),
            close: () => socket.close(),
            onMessage: (listener) =>
              socket.addEventListener('message', (event) => listener(String(event.data))),
            onClose: (listener) => socket.addEventListener('close', () => listener()),
          }),
        );
      });
      socket.addEventListener('error', () => {
        clearTimeout(timer);
        resolve(Fail(new BrowserFailure('The browser could not be reached.')));
      });
    });
  }

  async connect(endpoint: string): Promise<Result<CdpConnection, BrowserFailure>> {
    const [socket, failure] = await this.open(endpoint);
    return failure ? Fail(failure) : Ok(new CdpConnection(socket));
  }
}
