import { useState } from 'react';
import { Platform, View } from 'react-native';

import { HelpButton } from '@/components/help/help-button';
import { Body } from '@/components/ui/body';
import { Button } from '@/components/ui/button';
import { Pressable } from '@/components/ui/pressable';
import { SlidePanel } from '@/components/ui/slide-panel';
import { TickBox } from '@/components/ui/tick-box';
import { Colors, MinTouchTarget, Spacing } from '@/constants/theme';
import { printDocument, saveFile } from '@/lib/download';
import {
  buildDocx,
  buildMarkdown,
  buildPrintHtml,
  fileNameFor,
  FORMAT_LABEL,
  FORMATS,
  MESSAGES,
  type ExportFormat,
  type ExportNote,
} from '@/lib/note-export';
import { recordMyAction } from '@/lib/audit';

/** What each format is called in the world, under its button. */
const WHAT_IT_IS: Record<ExportFormat, string> = {
  pdf: 'For sending, printing or filing. Looks the same everywhere.',
  docx: 'For editing in Word, Pages or Google Docs.',
  md: 'Plain text with headings. For a wiki, a repository or a notes app.',
};

/**
 * Exporting one note as a file.
 *
 * ONE TICK BOX AND THREE BUTTONS, which is the whole of it. The transcript is the only thing
 * worth a choice, because it is the long part and the part somebody may not want to pass on;
 * the summary, the action items and the highlights are what a note IS, so they are always in.
 *
 * WHY THE PDF BUTTON BEHAVES DIFFERENTLY ON A COMPUTER. It opens the document and asks for the
 * print box rather than downloading a file, and the button says so before it is pressed. The
 * reason is in src/lib/note-export.ts: it is the only way the file reads correctly in Hindi,
 * Arabic, Japanese and Chinese, and the founder chose that over a download that would be broken
 * in those languages and fine in English.
 */
export function ExportDialog({
  note,
  visible,
  onClose,
  meetingId,
}: {
  /** Everything to put in the file, except whether to include the transcript. */
  note: Omit<ExportNote, 'transcript'> & { transcript: ExportNote['transcript'] };
  visible: boolean;
  onClose: () => void;
  meetingId: string;
}) {
  const [withTranscript, setWithTranscript] = useState(true);
  const [busy, setBusy] = useState<ExportFormat>();
  const [error, setError] = useState<string>();
  const [done, setDone] = useState<ExportFormat>();

  const hasTranscript = (note.transcript?.length ?? 0) > 0;
  /** On a computer the PDF arrives through the print box, so the button has to say so. */
  const printBox = Platform.OS === 'web';

  async function run(format: ExportFormat) {
    if (busy) return;
    setBusy(format);
    setError(undefined);
    setDone(undefined);

    const full: ExportNote = {
      ...note,
      transcript: withTranscript && hasTranscript ? note.transcript : null,
    };
    const name = fileNameFor(full, format);

    try {
      const result =
        format === 'pdf'
          ? await printDocument(buildPrintHtml(full), name)
          : format === 'md'
            ? await saveFile({ name, bytes: buildMarkdown(full), mimeType: 'text/markdown' })
            : await saveFile({
                name,
                bytes: buildDocx(full),
                mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              });
      if (result.ok) {
        setDone(format);
        // Written down for the account owner to see. Never the file, never the words -- only
        // that a note was exported, by whom, and when.
        void recordMyAction('note_export', meetingId).catch(() => {});
      } else {
        setError(result.message);
      }
    } catch {
      setError(MESSAGES.problem);
    }
    setBusy(undefined);
  }

  return (
    <SlidePanel visible={visible} onClose={onClose} label="Export this note" testIDPrefix="export">
      <View style={{ gap: Spacing.four }}>
        <View style={{ gap: Spacing.two }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.three }}>
            <View style={{ flex: 1 }}>
              <Body weight="semibold">Export this note</Body>
            </View>
            <HelpButton helpId="noteExport" />
          </View>
          <Body small color="textSecondary">
            The summary, the action items and anything you have highlighted are always included.
          </Body>
          <Body small color="textSecondary">
            {MESSAGES.ownWords}
          </Body>
        </View>

        <Pressable
          testID="export-with-transcript"
          accessibilityRole="checkbox"
          accessibilityLabel="Include the transcript"
          accessibilityState={{ checked: withTranscript && hasTranscript, disabled: !hasTranscript }}
          aria-checked={withTranscript && hasTranscript}
          disabled={!hasTranscript}
          onPress={() => setWithTranscript((v) => !v)}
          style={{
            flexDirection: 'row',
            gap: Spacing.two,
            minHeight: MinTouchTarget,
            alignItems: 'center',
            opacity: hasTranscript ? 1 : 0.5,
          }}>
          <TickBox checked={withTranscript && hasTranscript} />
          <View style={{ flex: 1 }}>
            <Body small>Include the transcript</Body>
            {!hasTranscript ? (
              <Body small color="textSecondary">
                This note has no transcript to include.
              </Body>
            ) : null}
          </View>
        </Pressable>

        <View style={{ gap: Spacing.three }}>
          {FORMATS.map((format) => (
            <View key={format} style={{ gap: Spacing.one }}>
              <Button
                testID={`export-${format}`}
                label={FORMAT_LABEL[format]}
                variant={format === 'pdf' ? 'primary' : 'secondary'}
                loading={busy === format}
                onPress={() => run(format)}
              />
              <Body small color="textSecondary">
                {WHAT_IT_IS[format]}
                {format === 'pdf' && printBox ? ' Opens your browser’s print box: choose “Save as PDF”.' : ''}
              </Body>
            </View>
          ))}
        </View>

        {done ? (
          <Body small color="success" accessibilityRole="alert" testID="export-done">
            {done === 'pdf' && printBox
              ? 'Your note opened in a new tab, ready to print.'
              : `Your ${FORMAT_LABEL[done]} file is ready.`}
          </Body>
        ) : null}

        {error ? (
          <Body small color="danger" accessibilityRole="alert" testID="export-error">
            {error}
          </Body>
        ) : null}
      </View>

      <View style={{ height: Spacing.three }} />
      <Body small color="textSecondary" style={{ color: Colors.textSecondary }}>
        Nothing is uploaded. The file is made on this device.
      </Body>
    </SlidePanel>
  );
}
