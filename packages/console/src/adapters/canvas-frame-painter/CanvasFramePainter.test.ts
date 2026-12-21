import { CanvasFramePainter } from './CanvasFramePainter';

type Bitmap = { width: number; height: number; close: ReturnType<typeof vi.fn> };

function setup() {
  const drawn: unknown[] = [];
  const context = { drawImage: (...args: unknown[]) => drawn.push(args) };
  const canvas = document.createElement('canvas');
  vi.spyOn(canvas, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
  const decoding: ((bitmap: Bitmap) => void)[] = [];
  const blobs: Blob[] = [];
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn((blob: Blob) => {
      blobs.push(blob);
      return new Promise<Bitmap>((resolve) => decoding.push(resolve));
    }),
  );
  const bitmap = (width: number, height: number): Bitmap => ({ width, height, close: vi.fn() });
  return { canvas, drawn, decoding, blobs, bitmap, painter: new CanvasFramePainter() };
}

describe('CanvasFramePainter', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('happy path', () => {
    it('decodes the JPEG, sizes the canvas to the picture, draws it and frees the bitmap', async () => {
      // Arrange
      const { canvas, drawn, decoding, blobs, bitmap, painter } = setup();
      const decoded = bitmap(1600, 1200);

      // Act
      const painting = painter.paint(canvas, new Uint8Array([1, 2]));
      decoding[0]?.(decoded);
      await painting;

      // Assert
      expect({
        size: [canvas.width, canvas.height],
        drawn: drawn.length,
        closed: decoded.close.mock.calls.length,
        mediaType: blobs[0]?.type,
      }).toEqual({ size: [1600, 1200], drawn: 1, closed: 1, mediaType: 'image/jpeg' });
    });

    it('keeps the canvas size when the picture is the same size', async () => {
      // Arrange
      const { canvas, decoding, bitmap, painter } = setup();
      canvas.width = 800;
      canvas.height = 600;
      const spy = vi.spyOn(canvas, 'width', 'set');

      // Act
      const painting = painter.paint(canvas, new Uint8Array([1]));
      decoding[0]?.(bitmap(800, 600));
      await painting;

      // Assert
      expect(spy).not.toHaveBeenCalled();
    });

    it('leaves out a picture a newer one overtook while it decoded', async () => {
      // Arrange
      const { canvas, drawn, decoding, bitmap, painter } = setup();
      const old = bitmap(10, 10);
      const next = bitmap(20, 20);

      // Act
      const first = painter.paint(canvas, new Uint8Array([1]));
      const second = painter.paint(canvas, new Uint8Array([2]));
      decoding[0]?.(old);
      decoding[1]?.(next);
      await Promise.all([first, second]);

      // Assert
      expect({
        drawn: drawn.length,
        size: [canvas.width, canvas.height],
        freed: [old.close.mock.calls.length, next.close.mock.calls.length],
      }).toEqual({ drawn: 1, size: [20, 20], freed: [1, 1] });
    });
  });

  describe('error handling', () => {
    it('draws nothing on a canvas that has no 2D context', async () => {
      // Arrange
      const { canvas, decoding, bitmap, painter } = setup();
      vi.spyOn(canvas, 'getContext').mockReturnValue(null);

      // Act
      const painting = painter.paint(canvas, new Uint8Array([1]));
      decoding[0]?.(bitmap(1, 1));

      // Assert
      await expect(painting).resolves.toBeUndefined();
    });
  });
});
