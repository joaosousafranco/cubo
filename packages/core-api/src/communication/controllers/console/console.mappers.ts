import { DOCS_MEDIA_URL } from '@cubo/contract/kernel/DocsMedia';

/**
 * What the console page may load: only the office itself, so a reply, a report or a page an agent wrote cannot make the
 * browser fetch from, or send to, anywhere else. Pictures and fonts also come inline (`data:`) and a deck's pictures from
 * its own file (`blob:`). The one place outside the office is the Docs' videos and their posters, a folder of the project's
 * repository (the posters as pictures, the videos as media). `connect-src 'self'` covers the office's WebSocket as well as its HTTP API. Inline scripts and
 * styles stay allowed because the mock-up, deck and app panes are `srcdoc` frames, which hold the page's policy as their
 * own; each of those carries a tighter policy of its own that loads nothing from the network.
 */
export const CONSOLE_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${DOCS_MEDIA_URL}/`,
  "font-src 'self' data:",
  `media-src 'self' ${DOCS_MEDIA_URL}/`,
  "connect-src 'self'",
  "frame-src 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');
