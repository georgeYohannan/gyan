import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';

import { Body } from '@/components/ui/body';
import { Button } from '@/components/ui/button';
import { GlassPanel } from '@/components/ui/glass-panel';
import { Colors, Spacing } from '@/constants/theme';
import {
  CONTAINERS,
  containerFor,
  finishRecording,
  joinRecording,
  joiningProgress,
  listUnfinished,
  MESSAGES,
  type Unfinished,
} from '@/lib/browser-recording';
import { discardRecording, piecesOf } from '@/lib/mic-capture';
import { MESSAGES as PHONE } from '@/lib/phone-recording';

import { makeUploader } from '@/lib/recording-upload';
import { formatTime } from '@/lib/transcripts';

/**
 * A recording that stopped before anybody pressed Stop, offering to finish it.
 *
 * WHY THIS IS ON HOME AND NOT ONLY ON THE RECORDING SCREEN. The whole point of uploading the
 * pieces as they are made is that a closed tab does not lose the meeting -- but a person whose
 * tab closed is not on the recording screen any more. They are back on Home wondering where
 * their meeting went. So this is where the offer belongs.
 *
 * It has an orange edge, which on this screen means one thing: a note that wants something from
 * you (docs/decisions.md, 2026-11-24). This is the only kind of note that wants something and
 * cannot say so from its own row, because until it is finished it has no transcript, no summary
 * and nothing to show.
 *
 * WHAT FINISHING DOES. Any pieces still on this computer go up first, then the server joins what
 * is in the bucket and the note carries on exactly like an upload. Done from a different computer
 * it still works: the pieces that reached the bucket are there, and what never left the other
 * machine is simply not in the recording. That is the honest cost of the tab having closed, and
 * it is a recording missing its end rather than no recording at all.
 *
 * A PHONE RECORDING IS FINISHED DIFFERENTLY, AND BETTER (prompt 17). A browser recording left
 * behind is missing whatever never got sent. A phone recording left behind is still on the phone
 * IN FULL -- one file, in the document directory, which the system does not clear -- so finishing
 * it cuts that file up again and sends the whole thing. Nothing is lost at all, as long as it is
 * the same phone. On another phone, or after Gyan was reinstalled, the file is gone and only what
 * already reached the bucket can be joined; the row says which of the two it is rather than
 * promising one and delivering the other.
 */
export function UnfinishedRecordings({ accountId }: { accountId?: string }) {
  const router = useRouter();
  const [rows, setRows] = useState<Unfinished[]>([]);
  const [busy, setBusy] = useState<string>();
  const [problem, setProblem] = useState<string>();
  /** How far a long join has got, shown under the button while it works. */
  const [progress, setProgress] = useState<string>();

  useEffect(() => {
    if (!accountId) return;
    let alive = true;
    listUnfinished(accountId).then(
      (found) => alive && setRows(found),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [accountId]);

  const finish = useCallback(
    async (row: Unfinished) => {
      if (!accountId || busy) return;
      setBusy(row.meetingId);
      setProblem(undefined);
      setProgress(undefined);
      try {
        const phone = row.kind === 'phone';
        // WHAT IT WAS RECORDED IN, NOT WHAT KIND IT IS. These were the same thing until
        // 2026-12-14, and they are not: the Record screen makes a 'phone' recording in a
        // browser too, and a browser writes WebM. Sending those pieces as `.m4a` because the
        // row says 'phone' puts them where the server never looks.
        const container = containerFor(row.mime);
        const byBytes = container === CONTAINERS.mp4;
        const uploader = makeUploader(
          accountId,
          row.meetingId,
          undefined,
          byBytes
            ? {
                contentType: container.contentType,
                partExtension: container.partExtension,
                // The length was counted while it was being recorded and is already on the row.
                // A phone's pieces are bytes, so counting them would say nothing about it.
                secondsFor: () => row.secondsRecorded,
              }
            : undefined,
        );

        // A PHONE'S WHOLE RECORDING IS STILL HERE, so it is cut up again before anything else.
        // Pieces that already went up are not sent twice: each one goes to the same path and the
        // uploader keeps its own set of what it has handled.
        if (phone) {
          const cut = await piecesOf(row.meetingId);
          for (let i = 0; i < cut.count; i++) {
            uploader.add(await cut.read(i), i);
          }
        }

        // Anything still on this computer goes up before the pieces are joined.
        await uploader.resume();
        await uploader.drain(phone ? 120000 : 30000);
        uploader.stop();

        // DELIBERATELY NO "nothing was uploaded" GUARD HERE, and the first version had one.
        //
        // It read `uploader.state().uploaded === 0` and refused to go on -- but that counts the
        // pieces sent in THIS sitting, not the pieces already in the bucket. A phone recording
        // being finished from another device, or after Gyan was reinstalled, sends nothing new
        // and has everything that already arrived waiting on the server. The guard told those
        // people "nothing had reached Gyan yet" over a recording that was almost all there, and
        // then refused to make the note. A browser script caught it.
        //
        // The server is the only thing that knows what is really in the bucket, and
        // `joinRecording` already answers plainly when there is nothing to join. So the answer
        // comes from there.

        await finishRecording(row.meetingId, 'interrupted');
        // Putting a long recording together takes several calls, so say how far it has got
        // rather than leaving the button spinning with nothing to show for it.
        const joined = await joinRecording(row.meetingId, (done, total) => {
          setProgress(joiningProgress(done, total));
        });
        if (!joined.ok) {
          setBusy(undefined);
          setProblem(joined.message ?? MESSAGES.joinProblem);
          return;
        }
        if (phone) await discardRecording(row.meetingId);
        setRows((was) => was.filter((r) => r.meetingId !== row.meetingId));
        router.push(`/note/${row.meetingId}`);
      } catch {
        setProblem(MESSAGES.joinProblem);
      }
      setBusy(undefined);
    },
    [accountId, busy, router],
  );

  if (rows.length === 0) return null;

  return (
    <View style={{ gap: Spacing.three }} testID="home-unfinished-recordings">
      {rows.map((row) => (
        <GlassPanel
          key={row.meetingId}
          style={{
            gap: Spacing.three,
            borderLeftWidth: 3,
            borderLeftColor: Colors.record,
          }}>
          <Body weight="semibold">{row.title}</Body>
          <Body small color="textSecondary">
            {row.kind === 'phone' ? PHONE.interruptedOnPhone : MESSAGES.interrupted} Gyan has{' '}
            {formatTime(row.secondsRecorded * 1000)} of it.
          </Body>
          <View style={{ alignSelf: 'flex-start' }}>
            <Button
              testID="home-finish-recording"
              label="Finish it"
              loading={busy === row.meetingId}
              disabled={!!busy}
              onPress={() => finish(row)}
              glow={false}
            />
          </View>
          {/* How far a long join has got. A four-hour meeting is put together a block at a time,
              and a button that just spins for a minute looks broken. */}
          {busy === row.meetingId && progress ? (
            <Body small color="textSecondary" testID="home-finish-progress">
              {progress}
            </Body>
          ) : null}
        </GlassPanel>
      ))}
      {problem ? (
        <Body small color="danger" accessibilityRole="alert">
          {problem}
        </Body>
      ) : null}
    </View>
  );
}
