/**
 * Reading the words somebody has dragged across in a transcript. The browser's half.
 *
 * A browser can tell Gyan exactly what was selected and which element it was inside, so on a
 * computer a highlight can be part of a line rather than the whole of it. A phone cannot --
 * see text-selection.ts, which is the other half of this pair and deliberately does nothing.
 *
 * HOW A LINE IS IDENTIFIED. react-native-web renders `testID` as `data-testid`, so every
 * transcript line already carries `transcript-line-<segment id>` in the page. Walking up from
 * where the selection starts to the nearest one of those is what says which line it is -- no
 * new attribute, and nothing that only exists for this feature.
 *
 * A SELECTION THAT CROSSES TWO LINES IS REFUSED. A highlight belongs to one moment in the
 * recording, so two speakers' words in one quote would have to claim one of their times and
 * drop the other. The screen says so rather than quietly keeping half.
 */
import { useEffect, useState } from 'react';

export type TranscriptSelection = {
  text: string;
  segmentId: string;
};

export const CAN_SELECT_TEXT = true;

const PREFIX = 'transcript-line-';

/** The transcript line an element sits inside, or null when it is not in one. */
function lineOf(node: Node | null): string | null {
  let at: Node | null = node;
  while (at) {
    if (at instanceof Element) {
      const found = at.closest(`[data-testid^="${PREFIX}"]`);
      if (found) return found.getAttribute('data-testid')!.slice(PREFIX.length);
      return null;
    }
    at = at.parentNode;
  }
  return null;
}

export function clearSelection(): void {
  try {
    window.getSelection()?.removeAllRanges();
  } catch {
    // A browser that will not give up its selection is not worth failing a render over.
  }
}

/** The words selected inside one transcript line right now, or null. */
export function useTranscriptSelection(): TranscriptSelection | null {
  const [selection, setSelection] = useState<TranscriptSelection | null>(null);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const read = () => {
      const live = window.getSelection();
      const text = live?.toString().trim() ?? '';
      if (!live || live.rangeCount === 0 || text.length === 0) {
        setSelection(null);
        return;
      }
      const from = lineOf(live.anchorNode);
      const to = lineOf(live.focusNode);
      // Not in the transcript at all, or across two lines. Both are "no highlight to offer".
      if (!from || from !== to) {
        setSelection(null);
        return;
      }
      setSelection({ text, segmentId: from });
    };
    document.addEventListener('selectionchange', read);
    read();
    return () => document.removeEventListener('selectionchange', read);
  }, []);

  return selection;
}
