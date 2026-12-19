/**
 * Handing a finished file to the person. The BROWSER's half.
 *
 * A browser downloads a file by being given a link with `download` on it and having that link
 * clicked, which is what `saveFile` does. Nothing is uploaded anywhere: the bytes are made in
 * the page and never leave the computer.
 *
 * THE PDF IS DIFFERENT, AND HONESTLY SO. A browser will not write a PDF to disk for a page --
 * only its print engine can turn a document into one, and that engine is behind the print box,
 * which no page may open on its own terms and no test can press a button inside. So the
 * document is opened in a new tab and the print box is asked for; the person chooses "Save as
 * PDF". The tab itself carries one line saying exactly that, and that line is hidden from the
 * printed page (see `.hint` in buildPrintHtml). The founder chose this on 2026-12-15, knowing
 * the extra step, because it is the only way the PDF reads correctly in Hindi and Arabic.
 *
 * NO `document.write` AND NO `innerHTML`. Both are banned across this app by
 * __tests__/no-html-rendering-test.ts, and the ban is worth more than the convenience: the new
 * tab is navigated to a blob of the document instead, which runs no script of ours at all.
 */

export type Saved = { ok: true } | { ok: false; message: string };

export const MESSAGES = {
  cannotShare: 'Gyan could not hand the file to your browser.',
  problem: 'Gyan could not make that file. Try again in a moment.',
  popupBlocked: 'Your browser blocked the new tab. Allow pop-ups for Gyan and press PDF again.',
} as const;

function toBlob(bytes: Uint8Array | string, mimeType: string): Blob {
  if (typeof bytes === 'string') return new Blob([bytes], { type: mimeType });
  // A fresh ArrayBuffer, because a Uint8Array over a larger buffer would carry the whole of it.
  return new Blob([bytes.slice().buffer as ArrayBuffer], { type: mimeType });
}

/** Downloads a file, by clicking a link the page makes and then throws away. */
export async function saveFile(input: {
  name: string;
  bytes: Uint8Array | string;
  mimeType: string;
}): Promise<Saved> {
  try {
    const url = URL.createObjectURL(toBlob(input.bytes, input.mimeType));
    const link = document.createElement('a');
    link.href = url;
    link.download = input.name;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
    // Let the download start before the address stops meaning anything.
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return { ok: true };
  } catch {
    return { ok: false, message: MESSAGES.problem };
  }
}

/**
 * Opens the document in a new tab and asks for the print box.
 *
 * `name` is taken and not used, which is deliberate rather than untidy: this has to have the
 * same shape as the phone's `printDocument`, where the name really is used -- a PDF written by
 * the print engine arrives with a name nobody chose and has to be renamed before it is handed
 * over. A browser takes its file name from the print box instead, so there is nowhere to put it.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function printDocument(html: string, name: string): Promise<Saved> {
  try {
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    /**
     * NO `noopener` HERE, AND THAT IS NOT AN OVERSIGHT.
     *
     * `window.open(url, '_blank', 'noopener')` RETURNS NULL by specification -- the whole point
     * of the flag is that the opener gets no handle on the new window. So with it, this code
     * saw null, said "your browser blocked the new tab", and threw away the address of a tab
     * that had in fact just opened. A browser script caught it; the person would have seen a
     * red line and a perfectly good document side by side.
     *
     * Leaving it off is safe here precisely because of what is being opened: a `blob:` of a
     * document this page built a moment ago, with no script of any kind in it. There is no
     * other site involved to protect anything from. (`settings/data.tsx` DOES pass the flag,
     * and should: it opens a download from outside and needs no handle.)
     */
    const tab = window.open(url, '_blank');
    if (!tab) {
      URL.revokeObjectURL(url);
      return { ok: false, message: MESSAGES.popupBlocked };
    }
    // Asking for the print box is best effort. A browser that refuses leaves the document on
    // screen with its own one-line instruction, which is why that line exists.
    setTimeout(() => {
      try {
        tab.print();
      } catch {
        // The person can still print it themselves. Nothing to say here.
      }
    }, 700);
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return { ok: true };
  } catch {
    return { ok: false, message: MESSAGES.problem };
  }
}
