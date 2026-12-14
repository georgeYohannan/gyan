/**
 * Keeping the pieces of a recording on the phone's own storage until they are uploaded.
 *
 * THIS FILE USED TO BE A STUB THAT DID NOTHING, and the comment on it said recording only ever
 * happened on a computer. Prompt 17 is what makes it untrue: a phone now records the people in
 * the room with you, and the rule the uploader exists to keep -- "a piece is never only in a
 * variable" -- has to be true here too, or the rule is a thing that happens to hold on one
 * platform rather than a rule.
 *
 * HOW IT WORKS, AND WHY IT IS SO MUCH SIMPLER THAN THE BROWSER'S. The browser version is an
 * IndexedDB database with a key path and an index, because a browser has nowhere else to put
 * bytes. A phone has a file system. One piece is one small file in
 *
 *     <cache>/gyan-parts/<meeting id>/000000.m4a
 *
 * and the four jobs below are write, delete, list and delete-the-folder. `uploadFile` already
 * knows how to send a file by its path on a phone, so nothing new was needed to get them up.
 *
 * WHY THE CACHE DIRECTORY HERE, WHEN THE RECORDING ITSELF IS IN THE DOCUMENT DIRECTORY. These are
 * copies. The recording -- the thing that cannot be remade -- lives in the document directory,
 * which Expo's docs say is "safe from being deleted by the system". A piece is a two-megabyte
 * slice of that file and can be cut again from it at any time, so if the phone runs short of
 * space and the system empties the cache, nothing is lost that was not still on the phone. Having
 * the pieces in the document directory as well would mean carrying every recording twice.
 *
 * EVERY CALL IS WRAPPED, the same as the web version. A phone whose storage is full, or which
 * refuses a write for a reason Gyan cannot see, must degrade to "there is no second home for this
 * piece" and let the upload carry on -- never to a failed recording.
 */
import { Directory, File, Paths } from 'expo-file-system';

import type { Piece, Sendable } from '@/lib/recording-piece';

/** The folder every piece of one recording goes in. */
const FOLDER = 'gyan-parts';

export const canKeepParts = true;

function pieceName(index: number, ext: string): string {
  return `${String(index).padStart(6, '0')}${ext}`;
}

/** 000007.m4a -> 7. Anything else -> undefined, so a stray file cannot be read as a piece. */
export function pieceNumber(name: string): number | undefined {
  const match = /^(\d{6})\.[A-Za-z0-9]+$/.exec(name);
  if (!match) return undefined;
  const n = Number(match[1]);
  return Number.isInteger(n) ? n : undefined;
}

export async function keepPart(
  meetingId: string,
  index: number,
  part: Piece,
  ext: string = '.m4a',
): Promise<Sendable | undefined> {
  try {
    const folder = new Directory(Paths.cache, FOLDER, meetingId);
    if (!folder.exists) folder.create({ intermediates: true });
    const file = new File(folder, pieceName(index, ext));
    // Written whole, in one call. A half-written piece would be listed by waitingParts and
    // uploaded as if it were complete, which is the one failure here that would corrupt a
    // recording rather than shorten it -- so there is no append path and no streaming write.
    const bytes =
      part instanceof Uint8Array ? part : new Uint8Array(await (part as Blob).arrayBuffer());
    if (file.exists) file.delete();
    file.create();
    await file.write(bytes);
    // HANDED BACK SO THE CALLER CAN SEND IT FROM HERE. On a phone this is the only shape the
    // uploader can take: `uploadFile` sends a Blob or a file, and React Native's Blob cannot be
    // built from bytes at all, so bytes in memory have nowhere to go. Writing the piece down and
    // sending the file is both the only way to upload it and the thing that makes it survive
    // the app closing.
    return { uri: file.uri };
  } catch {
    // No second home for this piece. The upload still has it, and the recording is still on the
    // phone in one file, so the piece can be cut again.
    return undefined;
  }
}

export async function forgetPart(meetingId: string, index: number): Promise<void> {
  try {
    const folder = new Directory(Paths.cache, FOLDER, meetingId);
    if (!folder.exists) return;
    for (const item of folder.list()) {
      if (pieceNumber(item.name) === index) item.delete();
    }
  } catch {
    // A piece left behind is tidied when the recording finishes, and is harmless until then:
    // the uploader will not send it twice, because it keeps its own set of what it has handled.
  }
}

export async function waitingParts(meetingId: string): Promise<{ index: number; part: Sendable }[]> {
  try {
    const folder = new Directory(Paths.cache, FOLDER, meetingId);
    if (!folder.exists) return [];
    const found: { index: number; part: Sendable }[] = [];
    for (const item of folder.list()) {
      const index = pieceNumber(item.name);
      // A directory cannot be a piece, and a file of nothing is worse than no file -- joining it
      // in would leave a gap in the middle of the recording rather than at its end.
      if (index === undefined) continue;
      if (!('size' in item) || typeof item.size !== 'number' || item.size <= 0) continue;
      found.push({ index, part: { uri: item.uri } });
    }
    return found.sort((a, b) => a.index - b.index);
  } catch {
    return [];
  }
}

export async function forgetRecording(meetingId: string): Promise<void> {
  try {
    const folder = new Directory(Paths.cache, FOLDER, meetingId);
    if (folder.exists) folder.delete();
  } catch {
    // Left for the system to clear out of the cache. Nothing reads it again.
  }
}
