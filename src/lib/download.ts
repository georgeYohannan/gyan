/**
 * Handing a finished file to the person. The PHONE's half.
 *
 * On a phone there is no "downloads folder" to drop a file into, so a file is written to the
 * app's own cache and then handed to the operating system's share sheet -- which is where
 * "Save to Files", "Mail" and every other app the person has appear. That is the normal shape
 * of this on iOS and Android, not a workaround.
 *
 * THE PDF IS MADE BY THE PHONE ITSELF. `Print.printToFileAsync` renders the document with the
 * operating system's own print engine, which is the only thing on the device that shapes
 * Arabic and Devanagari correctly -- see the top of src/lib/note-export.ts for why that
 * decided the whole design. The browser's half of this pair is download.web.ts.
 */
import { Directory, File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

export type Saved = { ok: true } | { ok: false; message: string };

/** Where finished files are written before being handed over. Cleared by the system as it likes. */
const FOLDER = 'exports';

export const MESSAGES = {
  cannotShare: 'This device cannot share files, so Gyan cannot hand the file over.',
  problem: 'Gyan could not make that file. Try again in a moment.',
} as const;

/** Writes a file and offers it to the share sheet. */
export async function saveFile(input: {
  name: string;
  bytes: Uint8Array | string;
  mimeType: string;
}): Promise<Saved> {
  try {
    if (!(await Sharing.isAvailableAsync())) return { ok: false, message: MESSAGES.cannotShare };
    const folder = new Directory(Paths.cache, FOLDER);
    if (!folder.exists) folder.create({ intermediates: true });
    const file = new File(folder, input.name);
    if (file.exists) file.delete();
    file.create();
    await file.write(input.bytes);
    await Sharing.shareAsync(file.uri, { mimeType: input.mimeType, dialogTitle: input.name });
    return { ok: true };
  } catch {
    return { ok: false, message: MESSAGES.problem };
  }
}

/**
 * Turns a document into a PDF with the phone's own print engine, then offers it.
 *
 * `name` cannot be given to `printToFileAsync` -- it names the file itself -- so the PDF is
 * moved to the name the person expects before it is handed over. Without that step every
 * exported PDF on a phone is called something like `3f9c...pdf`, which is the sort of detail
 * that only shows up on a real device.
 */
export async function printDocument(html: string, name: string): Promise<Saved> {
  try {
    if (!(await Sharing.isAvailableAsync())) return { ok: false, message: MESSAGES.cannotShare };
    const { uri } = await Print.printToFileAsync({ html });
    const made = new File(uri);
    const folder = new Directory(Paths.cache, FOLDER);
    if (!folder.exists) folder.create({ intermediates: true });
    const wanted = new File(folder, name);
    if (wanted.exists) wanted.delete();
    // Awaited: File.move returns a promise, and sharing a file that has not finished moving
    // hands the share sheet a path with nothing at it.
    await made.move(wanted);
    await Sharing.shareAsync(wanted.uri, { mimeType: 'application/pdf', UTI: '.pdf', dialogTitle: name });
    return { ok: true };
  } catch {
    return { ok: false, message: MESSAGES.problem };
  }
}
