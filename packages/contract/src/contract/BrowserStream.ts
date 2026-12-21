import { z } from 'zod';

/** Where a pane opens the live picture of a browser tab; the tab is named in the `tabId` query parameter. */
export const BROWSER_STREAM_PATH = '/api/browser';

/** Each picture is one binary message: this many bytes of header (width and height, uint32 big-endian), then the JPEG. */
export const FRAME_HEADER_BYTES = 8;

const size = z.number().int().min(1).max(10000);
const coordinate = z.number().min(-100000).max(100000);
const modifiers = z.number().int().min(0).max(15);

/** What the reader does on the page's picture, as the page should feel it. */
export const browserInput = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('mouse'),
    type: z.enum(['mousePressed', 'mouseReleased', 'mouseMoved']),
    x: coordinate,
    y: coordinate,
    button: z.enum(['none', 'left', 'middle', 'right']),
    clickCount: z.number().int().min(0).max(3),
    modifiers,
  }),
  z.object({
    kind: z.literal('wheel'),
    x: coordinate,
    y: coordinate,
    deltaX: coordinate,
    deltaY: coordinate,
    modifiers,
  }),
  z.object({
    kind: z.literal('key'),
    type: z.enum(['keyDown', 'keyUp']),
    key: z.string().max(50),
    code: z.string().max(50),
    text: z.string().max(10).optional(),
    keyCode: z.number().int().min(0).max(1000),
    modifiers,
  }),
  z.object({ kind: z.literal('text'), text: z.string().max(10000) }),
]);

/**
 * What a pane sends over the socket: the size it draws at (`scale` is its pixel density), that it has shown the last
 * picture, or an input. The server sends pictures as binary messages and the page's address as `{ kind: 'url' }`.
 */
export const browserStreamMessage = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('size'),
    width: size,
    height: size,
    scale: z.number().min(1).max(2),
  }),
  z.object({ kind: z.literal('shown') }),
  ...browserInput.options,
]);

export type BrowserStreamMessage = z.infer<typeof browserStreamMessage>;
export type BrowserInput = z.infer<typeof browserInput>;

/**
 * What the server tells besides pictures, as text: the page's address where it is known, and for a task's test browser
 * whose browser it shows, the agent's own or the one of a test run it started.
 */
export const browserStreamPage = z.object({
  kind: z.literal('page'),
  url: z.string().optional(),
  source: z.enum(['browser', 'testRun']).optional(),
});

export type BrowserStreamPage = z.infer<typeof browserStreamPage>;
