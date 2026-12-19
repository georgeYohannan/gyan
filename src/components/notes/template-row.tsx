import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Body } from '@/components/ui/body';
import { TextButton } from '@/components/ui/text-button';
import { TemplatePicker } from '@/components/notes/template-picker';
import { Spacing } from '@/constants/theme';
import { getDefaultTemplateId, listTemplates, type SummaryTemplate } from '@/lib/summary-templates';
import { useAuth } from '@/lib/auth';

type TemplateRowProps = {
  /** Told the chosen template whenever it changes, including the default on first load. */
  onChange: (templateId: string | null) => void;
  testID?: string;
};

/**
 * "Written up as: General meeting · Change" -- one quiet line on each screen that starts a note.
 *
 * A LINE AND NOT A CARD. Choosing a template is a thing most people will do once, in Settings,
 * and then never think about again; it must not compete with the Record button or the file
 * picker, which is what the screen is actually for. So it sits below them, reads as a statement
 * of what will happen rather than a question, and the control is a text link.
 *
 * It starts on the person's own default, which is why it reports that default upward on first
 * load: the screen that owns it does not have to know what the default is.
 */
export function TemplateRow({ onChange, testID = 'template-row' }: TemplateRowProps) {
  const { session } = useAuth();
  const [templates, setTemplates] = useState<SummaryTemplate[]>([]);
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [list, mine] = await Promise.all([
          listTemplates(),
          session?.user.id ? getDefaultTemplateId(session.user.id) : Promise.resolve(null),
        ]);
        if (!alive) return;
        setTemplates(list);
        const start = mine ?? list.find((one) => one.key === 'general')?.id ?? null;
        setChosenId(start);
        onChange(start);
      } catch {
        // A template that could not be read must never stop somebody making a note. The server
        // falls back to the general template by itself, so doing nothing here is correct.
        if (alive) setTemplates([]);
      }
    })();
    return () => {
      alive = false;
    };
    // `onChange` is deliberately not a dependency: the screens pass an inline function, and
    // depending on it would re-read the templates on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user.id]);

  const chosen = templates.find((one) => one.id === chosenId);
  if (templates.length === 0) return null;

  return (
    <View
      testID={testID}
      style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: Spacing.two }}>
      <Body small color="textSecondary">
        Written up as {chosen?.name ?? 'General meeting'}
      </Body>
      <TextButton testID={`${testID}-change`} label="Change" onPress={() => setOpen(true)} />

      <TemplatePicker
        title="Write it up as"
        hint="This decides what headings the summary has. You can change it on the note afterwards."
        templates={templates}
        selectedId={chosenId}
        visible={open}
        helpId="noteTemplate"
        onPick={(template) => {
          setChosenId(template.id);
          onChange(template.id);
          setOpen(false);
        }}
        onClose={() => setOpen(false)}
      />
    </View>
  );
}
