import type { FramePainter } from '../src/domain/ports/FramePainter';

/** A painter that remembers what it was asked to draw. */
export class FakeFramePainter implements FramePainter {
  readonly painted: { canvas: HTMLCanvasElement; bytes: Uint8Array<ArrayBuffer> }[] = [];

  async paint(canvas: HTMLCanvasElement, bytes: Uint8Array<ArrayBuffer>): Promise<void> {
    this.painted.push({ canvas, bytes });
  }
}
