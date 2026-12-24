import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';

import { Body } from '@/components/ui/body';
import { Button } from '@/components/ui/button';
import { HelpButton } from '@/components/help/help-button';
import { GlassPanel } from '@/components/ui/glass-panel';
import { Heading } from '@/components/ui/heading';
import { Pressable } from '@/components/ui/pressable';
import { SlidePanel } from '@/components/ui/slide-panel';
import { Skeleton } from '@/components/ui/skeleton';
import { Colors, MinTouchTarget, Radius, Spacing } from '@/constants/theme';
import {
  CHANNEL_LABEL,
  getChannels,
  postToChannel,
  previewPost,
  type ChannelKind,
  type ChannelPostPreview,
  type ChannelState,
} from '@/lib/channels';

type Props = {
  visible: boolean;
  meetingId: string;
  onClose: () => void;
};

type Stage =
  | { state: 'loading' }
  | { state: 'none' }
  | { state: 'error'; message: string }
  | { state: 'ready'; post: ChannelPostPreview; postingTo: string }
  | { state: 'done'; postingTo: string };

/**
 * Posting a note into a Slack or Teams channel, with a look first.
 *
 * NOTHING IS POSTED UNTIL THE BUTTON AT THE BOTTOM IS PRESSED, and the thing above that button
 * is the real message rather than a drawing of one. The preview and the post come from the SAME
 * call on the server (`channels/message.ts`), so there is no second builder that could drift --
 * which matters more here than anywhere else in Gyan, because the failure would be somebody
 * approving one message while a different one lands in a room full of people.
 *
 * WHEN THE WORKSPACE KEEPS SUMMARIES OUT, THE PREVIEW ITSELF SHRINKS. The first drawing of this
 * screen put the words "your workspace keeps what was said out of posts" UNDER a preview that
 * was still showing the overview and every action item, which is a sentence contradicting the
 * thing directly above it. Here the preview shows exactly what will go: a title, a date and a
 * link, and the line explains the gap rather than describing one that is not there.
 */
export function ChannelDialog({ visible, meetingId, onClose }: Props) {
  const [channels, setChannels] = useState<ChannelState | undefined>();
  const [kind, setKind] = useState<ChannelKind | undefined>();
  const [stage, setStage] = useState<Stage>({ state: 'loading' });
  const [posting, setPosting] = useState(false);

  const connected = channels
    ? (['slack', 'teams'] as const).filter((k) => channels[k].connected)
    : [];

  // Which channels exist is read once each time the panel opens, not once per app run: somebody
  // may have connected one in another tab, and the panel is the moment they would notice.
  useEffect(() => {
    if (!visible) return;
    let alive = true;
    setStage({ state: 'loading' });
    setPosting(false);
    getChannels()
      .then((next) => {
        if (!alive) return;
        setChannels(next);
        const first = (['slack', 'teams'] as const).find((k) => next[k].connected);
        setKind(first);
        if (!first) setStage({ state: 'none' });
      })
      .catch((e: Error) => {
        if (alive) setStage({ state: 'error', message: e.message });
      });
    return () => {
      alive = false;
    };
  }, [visible]);

  const buildPreview = useCallback(async () => {
    if (!kind) return;
    setStage({ state: 'loading' });
    const answer = await previewPost(meetingId, kind);
    if (!answer.ok) {
      setStage({ state: 'error', message: answer.message });
      return;
    }
    setStage({ state: 'ready', post: answer.post, postingTo: answer.postingTo });
  }, [kind, meetingId]);

  useEffect(() => {
    if (visible && kind) void buildPreview();
  }, [visible, kind, buildPreview]);

  const send = async () => {
    if (!kind || stage.state !== 'ready') return;
    setPosting(true);
    const answer = await postToChannel(meetingId, kind);
    setPosting(false);
    if (!answer.ok) {
      setStage({ state: 'error', message: answer.message ?? 'Gyan could not post that.' });
      return;
    }
    setStage({ state: 'done', postingTo: answer.postingTo ?? stage.postingTo });
  };

  if (!visible) return null;

  return (
    <SlidePanel visible onClose={onClose} label="Post to a channel" testIDPrefix="channel">
      <View style={{ gap: Spacing.four }}>
        {/* The heading and its help button on one line, the way every Section in Gyan puts a
            small button at the right of its title. The `channels` help entry was unreachable
            from anywhere in the app until 2026-12-22. */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.three }}>
          <View style={{ flex: 1 }}>
            <Heading level={2}>Post to a channel</Heading>
          </View>
          <HelpButton helpId="channels" label="Help with Slack and Teams" />
        </View>

        {stage.state === 'none' ? (
          <View style={{ gap: Spacing.three }} testID="channel-none">
            <Body>No channel is connected yet.</Body>
            <Body color="textSecondary">
              {
                'The account owner can connect Slack or Microsoft Teams in Settings, then Integrations.'
              }
            </Body>
            <Button label="Close" variant="secondary" onPress={onClose} testID="channel-close" />
          </View>
        ) : null}

        {/* Where it goes. Only drawn with more than one connected -- offering a choice of one is
            a decision nobody has to make, taking up the space the preview needs. */}
        {connected.length > 1 ? (
          <View
            style={{ gap: Spacing.two }}
            accessibilityRole="radiogroup"
            accessibilityLabel="Which channel to post to">
            <Heading level={3}>Where</Heading>
            {connected.map((option) => {
              const chosen = kind === option;
              return (
                <Pressable
                  key={option}
                  testID={`channel-pick-${option}`}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: chosen }}
                  aria-checked={chosen}
                  accessibilityLabel={`Post to ${CHANNEL_LABEL[option]}, ${channels?.[option].postingTo}`}
                  onPress={() => setKind(option)}
                  style={({ pressed }) => ({
                    minHeight: MinTouchTarget,
                    justifyContent: 'center',
                    padding: Spacing.three,
                    borderRadius: Radius.panel,
                    borderWidth: 1,
                    borderColor: chosen ? Colors.brand : Colors.glassBorder,
                    backgroundColor: chosen || pressed ? Colors.backgroundSelected : Colors.glass,
                  })}>
                  <Body>{`${CHANNEL_LABEL[option]} — ${channels?.[option].postingTo}`}</Body>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        {stage.state === 'loading' ? (
          <View style={{ gap: Spacing.two }} testID="channel-loading">
            <Skeleton height={28} />
            <Skeleton height={120} />
          </View>
        ) : null}

        {stage.state === 'error' ? (
          <View style={{ gap: Spacing.three }}>
            <Body color="danger" accessibilityLiveRegion="polite" testID="channel-problem">
              {stage.message}
            </Body>
            <Button label="Try again" variant="secondary" onPress={buildPreview} testID="channel-retry" />
          </View>
        ) : null}

        {stage.state === 'ready' ? (
          <View style={{ gap: Spacing.three }}>
            <GlassPanel style={{ gap: Spacing.two }} testID="channel-preview">
              <Body small color="textSecondary">
                This is what will be posted
              </Body>
              <Heading level={3}>{stage.post.title}</Heading>
              <Body small color="textSecondary">
                {[stage.post.when, stage.post.howLong].filter(Boolean).join(' · ')}
              </Body>
              {stage.post.overview ? <Body>{stage.post.overview}</Body> : null}
              {stage.post.actionItems && stage.post.actionItems.length > 0 ? (
                <View style={{ gap: Spacing.one }}>
                  <Body small weight="semibold">
                    Action items
                  </Body>
                  {stage.post.actionItems.map((item, at) => (
                    <Body key={`${item.text}-${at}`} small>
                      {`• ${item.text}`}
                      {item.owner ? (
                        <Body small color="textSecondary">{` — ${item.owner}`}</Body>
                      ) : null}
                    </Body>
                  ))}
                </View>
              ) : null}
              <Body small color="link">
                Open in gyan
              </Body>
            </GlassPanel>

            {stage.post.heldBack ? (
              <Body small color="textSecondary" testID="channel-held-back">
                {
                  'Your workspace keeps what was said out of channels, so the summary and the to-dos are not in this post. The account owner can change that in Settings, then Data and privacy.'
                }
              </Body>
            ) : null}

            <Button
              label={stage.postingTo ? `Post to ${stage.postingTo}` : 'Post it'}
              loading={posting}
              onPress={send}
              testID="channel-post"
            />

            {/* A quiet link, not a second full-size button. Two buttons side by side say the two
                answers are equally likely, and they are not -- the same correction three other
                screens got on 2026-12-15. */}
            <Pressable
              testID="channel-cancel"
              accessibilityRole="button"
              accessibilityLabel="Cancel, and post nothing"
              onPress={onClose}
              style={{ minHeight: MinTouchTarget, alignItems: 'center', justifyContent: 'center' }}>
              <Body small color="link">
                Cancel
              </Body>
            </Pressable>
          </View>
        ) : null}

        {stage.state === 'done' ? (
          <View style={{ gap: Spacing.three }} testID="channel-done">
            <Body color="success" accessibilityLiveRegion="polite">
              {stage.postingTo ? `Posted to ${stage.postingTo}.` : 'Posted.'}
            </Body>
            <Button label="Close" onPress={onClose} testID="channel-close" />
          </View>
        ) : null}
      </View>
    </SlidePanel>
  );
}
