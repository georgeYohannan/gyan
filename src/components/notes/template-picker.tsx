import { ScrollView, View } from 'react-native';

import { HelpButton } from '@/components/help/help-button';
import { Body } from '@/components/ui/body';
import { Button } from '@/components/ui/button';
import { Heading } from '@/components/ui/heading';
import { Pressable } from '@/components/ui/pressable';
import { SlidePanel } from '@/components/ui/slide-panel';
import { Colors, MinTouchTarget, Radius, Spacing } from '@/constants/theme';
import type { SummaryTemplate } from '@/lib/summary-templates';

type TemplatePickerProps = {
  title: string;
  /** One short sentence under the title saying what picking one will do. */
  hint: string;
  templates: SummaryTemplate[];
  /** The one already chosen, shown with a tick. */
  selectedId: string | null;
  visible: boolean;
  onPick: (template: SummaryTemplate) => void;
  onClose: () => void;
  /** Set while something is being saved, so the list cannot be tapped twice. */
  busyId?: string;
  busyLabel?: string;
  helpId?: string;
};

/**
 * Pick the template a note is written with.
 *
 * Built on the shared SlidePanel rather than on LanguagePicker's forty hand-rolled lines -- that
 * file's own header says it is the one copy and that the five older panels are still to be moved
 * onto it, so adding a sixth copy would have made that worse.
 *
 * The rows themselves follow LanguagePicker exactly: a real radiogroup, each row OUTLINED when
 * it is the one you are on and FILLED when your finger is on it, so "this is mine" and "I am
 * pressing this" never look the same.
 *
 * Each row shows the sections the template will produce, because the name alone does not say
 * what will be different -- "Sales call" tells you nothing until you see "Objections raised".
 */
export function TemplatePicker({
  title,
  hint,
  templates,
  selectedId,
  visible,
  onPick,
  onClose,
  busyId,
  busyLabel = 'Saving…',
  helpId,
}: TemplatePickerProps) {
  return (
    <SlidePanel visible={visible} onClose={onClose} label={title} testIDPrefix="template-picker">
      <View
        style={{
          padding: Spacing.four,
          paddingBottom: Spacing.three,
          gap: Spacing.two,
          borderBottomWidth: 1,
          borderBottomColor: Colors.glassBorder,
        }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two }}>
          <Heading level={3}>{title}</Heading>
          {helpId ? <HelpButton helpId={helpId} /> : null}
        </View>
        <Body small color="textSecondary">
          {hint}
        </Body>
      </View>

      <ScrollView
        accessibilityRole="radiogroup"
        aria-label={title}
        accessibilityLabel={title}
        contentContainerStyle={{ padding: Spacing.three, gap: Spacing.one }}>
        {templates.length === 0 ? (
          <Body small color="textSecondary" style={{ padding: Spacing.three }}>
            Gyan could not load your templates just now.
          </Body>
        ) : null}

        {templates.map((template) => {
          const chosen = template.id === selectedId;
          const busy = busyId === template.id;
          const headings = template.sections.map((one) => one.heading).join(' · ');
          return (
            <Pressable
              key={template.id}
              testID={`template-option-${template.key ?? template.id}`}
              accessibilityRole="radio"
              accessibilityState={{ selected: chosen, disabled: busyId !== undefined }}
              // Phones read accessibilityState; the web reads nothing from it. A radio is
              // answered by aria-checked, not aria-selected.
              aria-checked={chosen}
              accessibilityLabel={`${template.name}. ${template.description ?? ''} Sections: ${headings}`}
              disabled={busyId !== undefined}
              onPress={() => onPick(template)}
              style={({ pressed }) => ({
                minHeight: MinTouchTarget,
                paddingVertical: Spacing.two,
                paddingHorizontal: Spacing.three,
                borderRadius: Radius.panel,
                flexDirection: 'row',
                alignItems: 'flex-start',
                gap: Spacing.two,
                borderWidth: 1,
                borderColor: chosen ? Colors.brand : 'transparent',
                backgroundColor: chosen || pressed ? Colors.backgroundSelected : 'transparent',
              })}>
              <View style={{ flex: 1, gap: Spacing.half }}>
                <Body weight="semibold">{template.name}</Body>
                {template.description ? (
                  <Body small color="textSecondary">
                    {template.description}
                  </Body>
                ) : null}
                {/* What this template will actually produce. The reason somebody can choose
                    between two of them without trying both. */}
                <Body small color="textSecondary">
                  {headings}
                </Body>
              </View>
              {busy ? (
                <Body small color="link">
                  {busyLabel}
                </Body>
              ) : chosen ? (
                <Body small color="success" accessibilityElementsHidden>
                  {'✓'}
                </Body>
              ) : null}
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={{ padding: Spacing.three, borderTopWidth: 1, borderTopColor: Colors.glassBorder }}>
        <Button label="Close" variant="secondary" onPress={onClose} />
      </View>
    </SlidePanel>
  );
}
