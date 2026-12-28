import { toast } from 'sonner';

/** How long a notice still in sight stands for its repeats before one is said anew. */
export const NOTICE_PAUSE_MS = 1000;

/** How many notices sonner shows: the newest ones, the latest in front. */
const NOTICES_IN_SIGHT = 3;

interface Raised {
  readonly id: string;
  readonly at: number;
  closed: boolean;
}

/** The notice each key raised last. It is kept for the page, as sonner keeps its notices. */
const raised = new Map<string, Raised>();
let count = 0;

/**
 * Whether a repeat changes nothing the reader could see: the notice is up and was said a moment ago. The notices raised
 * here do not count as covering it, or a few keys taking turns would raise each other without end.
 */
function stands(last: Raised): boolean {
  if (last.closed || Date.now() - last.at >= NOTICE_PAUSE_MS) return false;
  const up = toast.getToasts();
  const position = up.findIndex((each) => each.id === last.id);
  if (position < 0) return false;
  const own = new Set<string | number>([...raised.values()].map((each) => each.id));
  return up.slice(position + 1).filter((each) => !own.has(each.id)).length < NOTICES_IN_SIGHT;
}

/**
 * Says an error that may be repeated very fast, with one notice at a time for each key. A repeat of one that stands only
 * brings its words up to date, where it is; any other closes the earlier notice and raises a new one, which is drawn in
 * front and read out again.
 */
export function raiseNotice(key: string, message: string): void {
  const last = raised.get(key);
  const notice =
    last && stands(last) ? last : { id: `${key}:${++count}`, at: Date.now(), closed: false };
  if (last && last !== notice) toast.dismiss(last.id);
  raised.set(key, notice);
  const close = () => {
    notice.closed = true;
  };
  toast.error(message, { id: notice.id, onDismiss: close, onAutoClose: close });
}
