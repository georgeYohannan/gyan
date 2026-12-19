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
 *
 * WHY `expo-print` AND `expo-sharing` ARE ASKED FOR INSIDE THE FUNCTIONS AND NOT AT THE TOP.
 * Both are NATIVE: their JavaScript is only a doorway to code that has to be compiled into the
 * installed app, and asking for one that was not compiled in throws at IMPORT time -- before a
 * single line of this file runs. Imported at the top, that throw travels: download.ts is
 * imported by export-dialog.tsx, which is imported by the note screen, so one missing native
 * part took the WHOLE NOTE SCREEN down on both phones on 2026-12-19. The installed
 * development builds were made on 12 and 14 December and these two arrived on the 17th; a
 * native part cannot reach an installed app over the air, only a new build carries it.
 * Asking for them here, where they are used, keeps the failure the size of the thing that
 * failed: the note opens, and only the export buttons say what is wrong. `expo-file-system`
 * stays at the top deliberately -- it has been in every build since 16 November and recording
 * would be dead without it long before anyone reached this file.
 */
import { Directory, File, Paths } from 'expo-file-system';

export type Saved = { ok: true } | { ok: false; message: string };

/** Where finished files are written before being handed over. Cleared by the system as it likes. */
const FOLDER = 'exports';

export const MESSAGES = {
  cannotShare: 'This device cannot share files, so Gyan cannot hand the file over.',
  problem: 'Gyan could not make that file. Try again in a moment.',
  tooOld:
    'This copy of Gyan was installed before saving files was built, so it cannot make one. Install the newest version of Gyan and try again.',
} as const;

/** The two native parts, together, because every path here needs both. */
type PhoneParts = {
  Print: typeof import('expo-print');
  Sharing: typeof import('expo-sharing');
};

/**
 * Fetches the native parts, or `null` if this build does not carry them.
 *
 * Asking here rather than at the top of the file is the whole point of this function -- see the
 * note at the top of the file -- and `require` rather than `await import(...)` is deliberate
 * too. Metro is happy with either, but Jest runs this project as CommonJS and hands `import(...)`
 * to Node, which refuses it without `--experimental-vm-modules`. Every export would then have
 * answered "this app is too old" in every test while working perfectly on a phone, which is the
 * same kind of blindness that let this bug out in the first place.
 */
function phoneParts(): PhoneParts | null {
  try {
    return {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      Print: require('expo-print') as typeof import('expo-print'),
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      Sharing: require('expo-sharing') as typeof import('expo-sharing'),
    };
  } catch {
    return null;
  }
}

/** Writes a file and offers it to the share sheet. */
export async function saveFile(input: {
  name: string;
  bytes: Uint8Array | string;
  mimeType: string;
}): Promise<Saved> {
  const parts = phoneParts();
  if (!parts) return { ok: false, message: MESSAGES.tooOld };
  const { Sharing } = parts;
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
  const parts = phoneParts();
  if (!parts) return { ok: false, message: MESSAGES.tooOld };
  const { Print, Sharing } = parts;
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
