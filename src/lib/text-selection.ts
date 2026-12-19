/**
 * Reading the words somebody has dragged across in a transcript.
 *
 * THIS IS THE PHONE'S HALF, AND IT DOES NOTHING, which is the honest answer rather than a gap.
 * React Native gives no way at all to read a text selection: `selectable` text gets the
 * operating system's own copy menu, and the app is never told what was inside it. There is no
 * workaround short of drawing the transcript in a web view, which would cost the whole screen.
 *
 * So on a phone the star on each line is how a highlight is made, and the help says so in
 * words rather than leaving somebody to wonder why dragging does nothing. The web half is
 * text-selection.web.ts.
 */

export type TranscriptSelection = {
  /** The words chosen, trimmed. */
  text: string;
  /** The transcript line they were chosen inside. */
  segmentId: string;
};

/** Always nothing on a phone. See the note above. */
export function useTranscriptSelection(): TranscriptSelection | null {
  return null;
}

/** Whether dragging across words to highlight is possible here at all. */
export const CAN_SELECT_TEXT = false;

/** Clears whatever is selected. Nothing to clear on a phone. */
export function clearSelection(): void {}
