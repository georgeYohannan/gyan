import type { ComponentRef, RefObject } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View, type ViewProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Colors, MaxContentWidth, Spacing } from '@/constants/theme';

type ScreenProps = ViewProps & {
  /** Scroll when content is taller than the window. Default true. */
  scroll?: boolean;
  /** Lets a screen scroll itself, for example to jump to one transcript line. */
  scrollRef?: RefObject<ComponentRef<typeof ScrollView> | null>;
  /**
   * Lift the page clear of the keyboard on iOS.
   *
   * OFF by default, and on for the screens that are mostly a form: Log in, Sign up and Forgot
   * password. Those three are also the only ones centred in the window rather than anchored to
   * the top, so on an iPhone the password box and the button sat UNDER the keyboard that was
   * opened to type into them. Android resizes the window itself (Expo's default
   * `softwareKeyboardLayoutMode`), and the web has no keyboard of its own, so neither needs it
   * -- `behavior` being undefined off iOS is what React Native's own docs ask for.
   *
   * The pattern is the one `src/components/notes/chat-body.tsx` has used since the chat was
   * built; this is the second place in the app that needs it, which is what made it a prop.
   */
  keyboardAvoid?: boolean;
};

/**
 * The dark navy page every screen sits on. Content is centered and not too wide.
 *
 * There used to be 88 points of padding at the top on the web, and nothing on a phone. It was
 * there for one reason: to clear a navigation bar that floated over the top of the page. The
 * bar is along the bottom now (or down the left side), so the padding is gone and the web and
 * the phone finally agree.
 *
 * Nothing is added at the BOTTOM here on purpose. The sign in and sign up screens use Screen
 * too and sit outside the tabs, so they must not get room for a bar that is not there. The one
 * place that knows how tall the bar is wraps the slot in `app-tabs.web.tsx`.
 */
export function Screen({ scroll = true, scrollRef, keyboardAvoid, children, style, ...rest }: ScreenProps) {
  const content = (
    <View
      style={[
        {
          width: '100%',
          maxWidth: MaxContentWidth,
          alignSelf: 'center',
          padding: Spacing.three,
          gap: Spacing.four,
        },
        style,
      ]}
      {...rest}>
      {children}
    </View>
  );
  const inside = scroll ? (
    <ScrollView
      ref={scrollRef}
      contentContainerStyle={{ flexGrow: 1 }}
      // The first tap with the keyboard up presses the button, rather than being spent closing
      // the keyboard. React Native's default ("never") swallows it, which reads as a dead
      // button: Show, Log in and Send all sit within a thumb's reach of an open keyboard.
      keyboardShouldPersistTaps="handled">
      {content}
    </ScrollView>
  ) : (
    content
  );
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: Colors.background }}>
      {keyboardAvoid ? (
        <KeyboardAvoidingView
          // Named so a test can see it. On Android and the web this renders as a plain View
          // with no behaviour at all, so there is otherwise nothing in the tree to find.
          testID="keyboard-avoid"
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={{ flex: 1 }}>
          {inside}
        </KeyboardAvoidingView>
      ) : (
        inside
      )}
    </SafeAreaView>
  );
}
