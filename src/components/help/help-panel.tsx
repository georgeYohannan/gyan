import { Image } from 'expo-image';
import { useEffect } from 'react';
import { Modal, Platform, ScrollView, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { Body } from '@/components/ui/body';
import { Button } from '@/components/ui/button';
import { Heading } from '@/components/ui/heading';
import { Pressable } from '@/components/ui/pressable';
import { Colors, Radius, Spacing, WideBreakpoint } from '@/constants/theme';
import type { HelpEntry } from '@/content/help';
import { useMotion } from '@/hooks/use-motion';
import { usePanelTurn } from '@/hooks/use-panel-turn';

type HelpPanelProps = { entry: HelpEntry; visible: boolean; onClose: () => void };

const SIDE_WIDTH = 420;

/**
 * The help panel. On a phone (or a narrow web window) it slides up from the bottom.
 * On a wide web window it opens as a panel on the right side.
 */
export function HelpPanel({ entry, visible, onClose }: HelpPanelProps) {
  const { width, height } = useWindowDimensions();
  const { reveal } = useMotion();
  const side = Platform.OS === 'web' && width >= WideBreakpoint;

  const mounted = usePanelTurn(visible, reveal.duration);
  const progress = useSharedValue(0);


  // `mounted` is owned by usePanelTurn, which also keeps this panel off screen until any panel
  // still sliding away has gone. The animation only ever runs once it really is on screen.
  useEffect(() => {
    if (!mounted) return;
    progress.set(withTiming(visible ? 1 : 0, reveal));
  }, [visible, mounted, reveal, progress]);

  // On the web, the Escape key closes the panel.
  useEffect(() => {
    if (Platform.OS !== 'web' || !visible) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [visible, onClose]);

  const panelStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: side
      ? [{ translateX: (1 - progress.value) * SIDE_WIDTH }]
      : [{ translateY: (1 - progress.value) * height * 0.5 }],
  }));
  const backdropStyle = useAnimatedStyle(() => ({ opacity: progress.value }));

  if (!mounted) return null;

  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, justifyContent: side ? 'flex-start' : 'flex-end', alignItems: side ? 'flex-end' : 'stretch' }}>
        <Animated.View style={[{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(0,0,0,0.55)' }, backdropStyle]}>
          <Pressable
            testID="help-backdrop"
            accessibilityLabel="Close help"
            style={{ flex: 1 }}
            onPress={onClose}
          />
        </Animated.View>

        <Animated.View
          accessibilityViewIsModal
          accessibilityLabel={`Help: ${entry.title}`}
          style={[
            {
              backgroundColor: Colors.backgroundElement,
              borderColor: Colors.glassBorder,
              borderWidth: 1,
              overflow: 'hidden',
            },
            side
              ? { width: SIDE_WIDTH, height: '100%', borderTopLeftRadius: Radius.panel, borderBottomLeftRadius: Radius.panel }
              : { maxHeight: '88%', borderTopLeftRadius: Radius.panel, borderTopRightRadius: Radius.panel },
            panelStyle,
          ]}>
          <ScrollView contentContainerStyle={{ padding: Spacing.four, gap: Spacing.three }}>
            {entry.builderOnly ? (
              <Body small color="link" style={{ letterSpacing: 1, textTransform: 'uppercase' }}>
                For builders only
              </Body>
            ) : null}
            <Heading level={2}>{entry.title}</Heading>
            {entry.sentences.map((s) => (
              <Body key={s}>{s}</Body>
            ))}
            {entry.lists?.map((list) => (
              <View key={list.heading} style={{ gap: Spacing.one }}>
                <Heading level={3}>{list.heading}</Heading>
                {list.items.map((item) => (
                  <Body key={item}>{`\u2022 ${item}`}</Body>
                ))}
              </View>
            ))}
            {entry.images.map((img, i) => (
              <Image
                key={i}
                source={img.source}
                alt={img.alt}
                accessibilityLabel={img.alt}
                contentFit="contain"
                style={{ width: '100%', aspectRatio: 1.6, borderRadius: Radius.panel, backgroundColor: Colors.background }}
              />
            ))}
            <Button label="Close" variant="secondary" onPress={onClose} />
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}
