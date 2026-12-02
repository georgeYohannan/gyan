import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';

import { Body } from '@/components/ui/body';
import { Button } from '@/components/ui/button';
import { GlassPanel } from '@/components/ui/glass-panel';
import { Colors, Spacing } from '@/constants/theme';
import {
  finishRecording,
  joinRecording,
  listUnfinished,
  MESSAGES,
  type Unfinished,
} from '@/lib/browser-recording';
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
 */
export function UnfinishedRecordings({ accountId }: { accountId?: string }) {
  const router = useRouter();
  const [rows, setRows] = useState<Unfinished[]>([]);
  const [busy, setBusy] = useState<string>();
  const [problem, setProblem] = useState<string>();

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
      try {
        // Anything still on this computer goes up before the pieces are joined.
        const uploader = makeUploader(accountId, row.meetingId);
        await uploader.resume();
        await uploader.drain(30000);
        uploader.stop();

        await finishRecording(row.meetingId, 'interrupted');
        const joined = await joinRecording(row.meetingId);
        if (!joined.ok) {
          setBusy(undefined);
          setProblem(joined.message ?? MESSAGES.joinProblem);
          return;
        }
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
            {MESSAGES.interrupted} Gyan has {formatTime(row.secondsRecorded * 1000)} of it.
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
