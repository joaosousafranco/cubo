import { BROWSER_STREAM_PATH } from '@cubo/contract/contract/BrowserStream';
import { z } from 'zod';

import type { PairingOutcome } from '../../domain/models/PairingOutcome';
import type { SessionStore } from '../session-store/SessionStore';

/** How long a tab with nothing kept waits for another tab of this browser to hand it the session. */
export const PAIRING_ASK_MS = 300;

const SESSION = 'session';
const PAIR_PATH = '/api/pair';
const STATUS_PATH = '/api/pair/status';
const CONSOLE_KEY_HEADER = 'Cubo-Console-Key';
const FRAGMENT = /^#pair=([\w-]+)$/;
/** The keys the token was kept under before a session was a tab's own: gone once the page loads. */
const LEGACY_KEYS = ['cubo.token', 'xp-office.token'];

/** What a tab keeps and hands another, and is given when it pairs: the token and the key. */
const sessionSchema = z.object({ token: z.string().min(1), key: z.string().min(1) });
const pairedSchema = sessionSchema;
const statusSchema = z.object({ paired: z.boolean() });
const refusalSchema = z.object({ reason: z.enum(['unknown', 'expired', 'used', 'too-many']) });

/** What this tab holds: the key is gone once the office refuses it, and the token stays so it can read and chat on. */
type Session = { readonly token: string; readonly key?: string };

export type SessionLocation = { readonly href: string; readonly hash: string };
export type SessionHistory = { replaceState(data: unknown, unused: string, url: string): void };
export type LegacyStorage = Pick<Storage, 'removeItem'>;
/** The part of a `BroadcastChannel` the session uses. */
export type SessionChannel = {
  postMessage(message: unknown): void;
  addEventListener(type: 'message', listener: (event: { readonly data: unknown }) => void): void;
};
export type PairingFetch = (url: string, init: RequestInit) => Promise<Response>;
export type PairingTimers = {
  setTimeout(action: () => void, ms: number): unknown;
  clearTimeout(timer: unknown): void;
};

const ASK = { kind: 'ask' };

/**
 * How this tab is the office's console. A link carries a one-time code in its fragment: the tab reads it, hides it at once,
 * and swaps it at the office for the office's token and a console key, kept for this tab only. A tab without a link asks the
 * other tabs of the browser for theirs. The token and key are kept in this tab's `sessionStorage`, never in `localStorage`, and never put in an address.
 */
export class ConsoleSession {
  private session: Session | undefined;
  private loaded = false;
  private starting: Promise<PairingOutcome> | undefined;
  /** Set while this tab waits for another tab to hand it the session. */
  private waiting: (() => void) | undefined;
  private readonly listeners = new Set<(held: boolean) => void>();

  constructor(
    private readonly location: SessionLocation,
    private readonly history: SessionHistory,
    private readonly store: SessionStore,
    private readonly legacy: LegacyStorage,
    private readonly channel: SessionChannel,
    private readonly send: PairingFetch,
    private readonly timers: PairingTimers,
  ) {}

  /** Pairs this tab, once: from the link, else from what this tab kept, else from another tab of this browser. */
  start(): Promise<PairingOutcome> {
    this.starting ??= this.pair();
    return this.starting;
  }

  /** The office's token, once this tab is paired. */
  token(): string | undefined {
    return this.current()?.token;
  }

  /** The console key, once this tab is paired and until the office refuses it. */
  key(): string | undefined {
    return this.current()?.key;
  }

  /** Tells when a key arrives (another tab paired, or this one did) and when the office refuses the one this tab holds. */
  onKey(listener: (held: boolean) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The office refused the key: the tab keeps its token, so it reads and chats on, but holds no key until one arrives. */
  forgetKey(): void {
    const session = this.current();
    if (!session?.key) return;
    // Only this tab's memory keeps the token: a reload asks to pair, as it does after the office started again.
    this.session = { token: session.token };
    this.store.remove(SESSION);
    for (const listener of this.listeners) listener(false);
  }

  /** Whether the office still holds this tab's key: `undefined` when it could not say. */
  async holdsKey(): Promise<boolean | undefined> {
    const session = this.current();
    if (!session) return undefined;
    const reply = await this.send(new URL(STATUS_PATH, this.location.href).toString(), {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${session.token}`,
        ...(session.key ? { [CONSOLE_KEY_HEADER]: session.key } : {}),
      },
    }).catch(() => undefined);
    const status = statusSchema.safeParse(await reply?.json().catch(() => undefined));
    return reply?.ok && status.success ? status.data.paired : undefined;
  }

  /** Where the office's event socket listens for a token. */
  eventsUrl(token: string): string {
    const url = new URL('/api/events', this.location.href);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    url.searchParams.set('token', token);
    return url.toString();
  }

  /** Where a browser tab's live view listens for a token. */
  browserUrl(token: string, tabId: string): string {
    const url = new URL(BROWSER_STREAM_PATH, this.location.href);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    url.searchParams.set('token', token);
    url.searchParams.set('tabId', tabId);
    return url.toString();
  }

  private async pair(): Promise<PairingOutcome> {
    for (const name of LEGACY_KEYS) this.legacy.removeItem(name);
    this.channel.addEventListener('message', ({ data }) => this.heard(data));
    const code = FRAGMENT.exec(this.location.hash)?.[1];
    if (code) return this.swap(code);
    this.hideOldToken();
    const kept = this.current();
    if (kept) return this.stillPaired(kept);
    return this.askOtherTabs();
  }

  /** An old link carried the token in its query: it is removed from the address, whether or not pairing follows. */
  private hideOldToken(): void {
    const url = new URL(this.location.href);
    if (!url.searchParams.has('token')) return;
    url.searchParams.delete('token');
    this.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  }

  /**
   * A session kept from before the office restarted is no session: the office holds only digests of keys, in memory.
   * It is dropped when the office says it does not hold the key or refuses the token. Any other answer (or none) says
   * nothing about the session, so it is kept.
   */
  private async stillPaired(session: Session): Promise<PairingOutcome> {
    const reply = await this.send(new URL(STATUS_PATH, this.location.href).toString(), {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${session.token}`,
        ...(session.key ? { [CONSOLE_KEY_HEADER]: session.key } : {}),
      },
    }).catch(() => undefined);
    const status = statusSchema.safeParse(await reply?.json().catch(() => undefined));
    const refused = reply?.status === 401 || reply?.status === 403;
    if (refused || (reply?.ok && status.success && !status.data.paired)) {
      this.session = undefined;
      this.store.remove(SESSION);
      return 'unpaired';
    }
    return 'paired';
  }

  /** Hides the link's code from the address bar before anything else, then swaps it for the session. */
  private async swap(code: string): Promise<PairingOutcome> {
    const url = new URL(this.location.href);
    url.searchParams.delete('token');
    this.history.replaceState(null, '', `${url.pathname}${url.search}`);
    const reply = await this.send(new URL(PAIR_PATH, this.location.href).toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    }).catch(() => undefined);
    if (!reply) return 'unpaired';
    const body: unknown = await reply.json().catch(() => undefined);
    const paired = pairedSchema.safeParse(body);
    if (reply.ok && paired.success) {
      this.keep(paired.data);
      this.channel.postMessage({ kind: SESSION, ...paired.data });
      return 'paired';
    }
    const refused = refusalSchema.safeParse(body);
    return refused.success && (refused.data.reason === 'used' || refused.data.reason === 'expired')
      ? refused.data.reason
      : 'unpaired';
  }

  private askOtherTabs(): Promise<PairingOutcome> {
    return new Promise((resolve) => {
      const timer = this.timers.setTimeout(() => resolve('unpaired'), PAIRING_ASK_MS);
      this.waiting = () => {
        this.timers.clearTimeout(timer);
        resolve('paired');
      };
      this.channel.postMessage(ASK);
    });
  }

  /** Another tab asked for the session, or handed one over. */
  private heard(data: unknown): void {
    if (data !== null && typeof data === 'object' && 'kind' in data) {
      if (data.kind === ASK.kind) {
        const session = this.current();
        if (session?.key) this.channel.postMessage({ kind: SESSION, ...session });
        return;
      }
      const given = pairedSchema.safeParse(data);
      if (data.kind === SESSION && given.success) {
        this.keep(given.data);
        this.waiting?.();
        this.waiting = undefined;
      }
    }
  }

  private keep(session: z.infer<typeof sessionSchema>): void {
    this.session = session;
    this.loaded = true;
    this.store.write(SESSION, JSON.stringify(session));
    for (const listener of this.listeners) listener(true);
  }

  private current(): Session | undefined {
    if (!this.loaded) {
      this.loaded = true;
      const kept = this.store.read(SESSION);
      this.session = this.parse(kept);
    }
    return this.session;
  }

  private parse(kept: string | null): Session | undefined {
    if (kept === null) return undefined;
    try {
      const parsed = sessionSchema.safeParse(JSON.parse(kept));
      return parsed.success ? parsed.data : undefined;
    } catch {
      return undefined;
    }
  }
}
