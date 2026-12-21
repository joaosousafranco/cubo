/** Draws a picture of a page on a canvas. */
export type FramePainter = {
  /** Draws the JPEG on the canvas, sized to it; a picture that a newer one overtook meanwhile is left out. */
  paint(canvas: HTMLCanvasElement, bytes: Uint8Array<ArrayBuffer>): Promise<void>;
};
