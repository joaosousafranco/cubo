import type { FramePainter } from '../../domain/ports/FramePainter';

/**
 * Draws pictures on a canvas: the browser decodes the JPEG off the main thread (`createImageBitmap`), and only the
 * drawing of the finished bitmap happens on it.
 */
export class CanvasFramePainter implements FramePainter {
  private readonly latest = new WeakMap<HTMLCanvasElement, number>();
  private count = 0;

  async paint(canvas: HTMLCanvasElement, bytes: Uint8Array<ArrayBuffer>): Promise<void> {
    const order = ++this.count;
    this.latest.set(canvas, order);
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
    try {
      if (this.latest.get(canvas) !== order) return;
      if (canvas.width !== bitmap.width) canvas.width = bitmap.width;
      if (canvas.height !== bitmap.height) canvas.height = bitmap.height;
      canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
    } finally {
      bitmap.close();
    }
  }
}
