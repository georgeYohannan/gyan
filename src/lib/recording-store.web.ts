/**
 * Keeping the pieces of a recording on the person's own computer until they are uploaded.
 *
 * WHY THIS EXISTS AT ALL. Every five seconds the browser hands over a piece of audio, and that
 * piece is uploaded straight away -- so the usual case never touches this file. What it is for is
 * the unusual case the rules of this feature are written around: the connection drops, or the
 * laptop goes to sleep, and a piece cannot be sent right now. Without somewhere to put it, those
 * seconds of the meeting are gone the moment the next piece arrives.
 *
 * So a piece is written here FIRST, uploaded second, and forgotten third. The order is the whole
 * point: at no moment does a piece of somebody's meeting exist only in a variable.
 *
 * IndexedDB rather than localStorage, because localStorage holds strings and has a few megabytes;
 * this holds Blobs and needs room for an hour of audio. It is the first use of IndexedDB in Gyan.
 *
 * EVERY CALL IS WRAPPED. Private windows, cleared site data and blocked storage all make these
 * throw or come back empty, and a recording must never fail because the safety net could not be
 * put up. A failure here means "this piece has no second home", which is worth being quieter
 * about than losing the recording outright.
 */
import type { Piece, Sendable } from '@/lib/recording-piece';


const DB = 'gyan-recordings';
const STORE = 'parts';
const VERSION = 1;

export const canKeepParts: boolean = typeof indexedDB !== 'undefined';

/** The key one piece is filed under. Meeting first, so one recording's pieces sort together. */
const keyFor = (meetingId: string, index: number) => `${meetingId}:${String(index).padStart(6, '0')}`;

let opening: Promise<IDBDatabase | undefined> | undefined;

function open(): Promise<IDBDatabase | undefined> {
  if (!canKeepParts) return Promise.resolve(undefined);
  if (opening) return opening;
  opening = new Promise<IDBDatabase | undefined>((resolve) => {
    try {
      const request = indexedDB.open(DB, VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) {
          const store = db.createObjectStore(STORE, { keyPath: 'key' });
          // So the pieces of one recording can be read back in the order they were made.
          store.createIndex('byMeeting', 'meetingId', { unique: false });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(undefined);
      request.onblocked = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
  return opening;
}

/** Runs one piece of work against the store, and answers `fallback` rather than throwing. */
async function withStore<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest,
  fallback: T,
): Promise<T> {
  const db = await open();
  if (!db) return fallback;
  return new Promise<T>((resolve) => {
    try {
      const tx = db.transaction(STORE, mode);
      const request = work(tx.objectStore(STORE));
      request.onsuccess = () => resolve((request.result as T) ?? fallback);
      request.onerror = () => resolve(fallback);
      tx.onabort = () => resolve(fallback);
    } catch {
      resolve(fallback);
    }
  });
}

/** Writes one piece down before it is uploaded. */
export async function keepPart(
  meetingId: string,
  index: number,
  part: Piece,
  // Accepted and ignored. A browser piece carries its own container in its bytes, and the path
  // it goes to is decided by the uploader, not here. The argument exists so this file and
  // recording-store.ts (where it matters) have the one signature the uploader calls.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  ext: string = '.webm',
): Promise<void> {
  if (!(part instanceof Blob)) return;
  await withStore(
    'readwrite',
    (store) => store.put({ key: keyFor(meetingId, index), meetingId, index, part }),
    undefined,
  );
}

/** Forgets one piece, once it is safely in the bucket. */
export async function forgetPart(meetingId: string, index: number): Promise<void> {
  await withStore('readwrite', (store) => store.delete(keyFor(meetingId, index)), undefined);
}

/**
 * The pieces still waiting to be uploaded, oldest first.
 *
 * Read on the way back in as well as during a recording: a tab that closed mid-upload leaves
 * pieces here, and sending them is what makes finishing an interrupted recording work.
 */
export async function waitingParts(meetingId: string): Promise<{ index: number; part: Sendable }[]> {
  const rows = await withStore<{ meetingId: string; index: number; part: Blob }[]>(
    'readonly',
    (store) => store.index('byMeeting').getAll(meetingId),
    [],
  );
  return rows
    .filter((row) => row && row.part instanceof Blob)
    .map((row) => ({ index: row.index, part: row.part }))
    .sort((a, b) => a.index - b.index);
}

/** Throws away everything kept for one recording, once the whole thing is uploaded. */
export async function forgetRecording(meetingId: string): Promise<void> {
  const rows = await withStore<{ index: number }[]>(
    'readonly',
    (store) => store.index('byMeeting').getAllKeys(meetingId) as unknown as IDBRequest,
    [],
  );
  const keys = rows as unknown as IDBValidKey[];
  for (const key of keys) {
    await withStore('readwrite', (store) => store.delete(key), undefined);
  }
}
