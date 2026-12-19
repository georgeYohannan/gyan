import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';

import { BackLink } from '@/components/ui/back-link';
import { Body } from '@/components/ui/body';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { GlassPanel } from '@/components/ui/glass-panel';
import { Heading } from '@/components/ui/heading';
import { PageHeader } from '@/components/ui/page-header';
import { Screen } from '@/components/ui/screen';
import { Section } from '@/components/ui/section';
import { TextButton } from '@/components/ui/text-button';
import { TextField } from '@/components/ui/text-field';
import { Colors, Spacing } from '@/constants/theme';
import { getPlanAndUsage } from '@/lib/plans';
import {
  createTemplate,
  describeTemplate,
  listCustomTemplates,
  listTemplates,
  setTemplateActive,
  type SummaryTemplate,
  type TemplateSection,
} from '@/lib/summary-templates';

type Load =
  | { state: 'loading' }
  | { state: 'error' }
  | { state: 'ready'; accountId: string; isOwner: boolean; builtIn: SummaryTemplate[]; mine: (SummaryTemplate & { isActive: boolean })[] };

/**
 * The account's own meeting templates.
 *
 * OWNER ONLY, and the database is what enforces that -- `create_summary_template` and its two
 * neighbours all check `private.is_account_owner` and refuse a built-in whatever they are
 * handed. A team member sees this page and is told why the controls are not theirs, exactly as
 * the Recaps page does.
 *
 * THE OWNER ALWAYS READS THE SECTIONS BEFORE THEY ARE SAVED. Claude turns the description into a
 * list, the list appears in boxes, and Save is a separate press -- because these headings go
 * into the prompt of every summary this template writes, and "you chose these words" is a much
 * better story than "the AI chose them and we used them".
 */
export default function TemplatesScreen() {
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [description, setDescription] = useState('');
  const [name, setName] = useState('');
  const [sections, setSections] = useState<TemplateSection[]>([]);
  const [describing, setDescribing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const [turningOff, setTurningOff] = useState<SummaryTemplate>();

  const refresh = useCallback(async () => {
    try {
      const plan = await getPlanAndUsage();
      const [builtIn, mine] = await Promise.all([
        listTemplates(),
        listCustomTemplates(plan.accountId).catch(() => []),
      ]);
      setLoad({
        state: 'ready',
        accountId: plan.accountId,
        isOwner: plan.isOwner,
        builtIn: builtIn.filter((one) => one.isBuiltIn),
        mine,
      });
    } catch {
      setLoad({ state: 'error' });
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function describe() {
    if (load.state !== 'ready') return;
    setDescribing(true);
    setError(undefined);
    try {
      const made = await describeTemplate(load.accountId, description);
      setSections(made.sections);
      if (name.trim() === '') setName(made.name);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gyan could not turn that into sections.');
    } finally {
      setDescribing(false);
    }
  }

  async function save() {
    if (load.state !== 'ready') return;
    setSaving(true);
    setError(undefined);
    try {
      await createTemplate(load.accountId, name, description.trim() || null, sections);
      setDescription('');
      setName('');
      setSections([]);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gyan could not save that template.');
    } finally {
      setSaving(false);
    }
  }

  const isOwner = load.state === 'ready' && load.isOwner;

  return (
    <Screen scroll>
      <BackLink label="Settings" href="/settings" />
      <PageHeader
        title="Meeting templates"
        lead="A template decides what headings a summary has. Gyan comes with six; you can add your own."
        helpId="settingsTemplates"
      />

      {load.state === 'loading' ? <Body color="textSecondary">Loading…</Body> : null}
      {load.state === 'error' ? (
        <Body color="danger" accessibilityRole="alert">
          Gyan could not load your templates. Check your internet and try again.
        </Body>
      ) : null}

      {load.state === 'ready' ? (
        <View style={{ gap: Spacing.four }}>
          {!isOwner ? (
            <GlassPanel>
              <Body small color="textSecondary">
                Only the account owner can add or change templates. You can use any of them on a note.
              </Body>
            </GlassPanel>
          ) : null}

          <Section title="Comes with Gyan">
            {load.builtIn.map((one) => (
              <View key={one.id} style={{ gap: Spacing.half, paddingVertical: Spacing.two }}>
                <Body weight="semibold">{one.name}</Body>
                <Body small color="textSecondary">
                  {one.sections.map((s) => s.heading).join(' · ')}
                </Body>
              </View>
            ))}
          </Section>

          {load.mine.length > 0 ? (
            <Section title="Yours">
              {load.mine.map((one) => (
                <View
                  key={one.id}
                  style={{
                    gap: Spacing.half,
                    paddingVertical: Spacing.two,
                    opacity: one.isActive ? 1 : 0.5,
                  }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.three }}>
                    <Body weight="semibold" style={{ flex: 1 }}>
                      {one.name}
                      {one.isActive ? '' : ' (off)'}
                    </Body>
                    {isOwner ? (
                      <TextButton
                        testID={`template-toggle-${one.id}`}
                        label={one.isActive ? 'Turn off' : 'Turn on'}
                        onPress={() => {
                          if (one.isActive) {
                            setTurningOff(one);
                            return;
                          }
                          void setTemplateActive(one.id, true).then(refresh).catch(() => setError('Gyan could not do that.'));
                        }}
                      />
                    ) : null}
                  </View>
                  <Body small color="textSecondary">
                    {one.sections.map((s) => s.heading).join(' · ')}
                  </Body>
                </View>
              ))}
            </Section>
          ) : null}

          {isOwner ? (
            <GlassPanel style={{ gap: Spacing.three }}>
              <Heading level={3}>Add your own</Heading>
              <Body small color="textSecondary">
                Describe the sections you want, in your own words. Gyan turns that into a list you
                can change before you save it.
              </Body>

              <TextField
                testID="template-description"
                label="What should this write-up have in it?"
                value={description}
                onChangeText={setDescription}
                multiline
                numberOfLines={5}
                hint="For example: a section for what the client asked for, one for what we promised, and one for anything we could not answer."
              />

              <Button
                testID="template-describe"
                label={sections.length > 0 ? 'Try again' : 'Turn this into sections'}
                variant={sections.length > 0 ? 'secondary' : 'primary'}
                loading={describing}
                disabled={description.trim() === ''}
                onPress={() => void describe()}
              />

              {error ? (
                <Body small color="danger" accessibilityRole="alert" testID="template-error">
                  {error}
                </Body>
              ) : null}

              {sections.length > 0 ? (
                <View style={{ gap: Spacing.three }} testID="template-sections">
                  <TextField
                    testID="template-name"
                    label="What is this template called?"
                    value={name}
                    onChangeText={setName}
                  />
                  <Body small color="textSecondary">
                    Change any heading before you save it. These are the words that will appear on
                    every note written this way.
                  </Body>
                  {sections.map((one, i) => (
                    <TextField
                      key={one.key}
                      testID={`template-heading-${i}`}
                      label={`Section ${i + 1}`}
                      value={one.heading}
                      onChangeText={(next) =>
                        setSections((was) => was.map((s, j) => (j === i ? { ...s, heading: next } : s)))
                      }
                      hint={one.guidance}
                    />
                  ))}
                  <Button
                    testID="template-save"
                    label="Save this template"
                    loading={saving}
                    disabled={name.trim() === '' || sections.some((one) => one.heading.trim() === '')}
                    onPress={() => void save()}
                  />
                </View>
              ) : null}
            </GlassPanel>
          ) : null}

          <Body small color="textSecondary" style={{ color: Colors.textSecondary }}>
            Changing a template does not change a note that has already been written. Write that
            note up again to use the new sections.
          </Body>
        </View>
      ) : null}

      <ConfirmDialog
        visible={turningOff !== undefined}
        title="Turn this template off?"
        message={`Nobody will be able to choose "${turningOff?.name ?? ''}" for a new note.`}
        details={[
          'Notes already written this way keep their headings. Nothing is deleted.',
          'You can turn it back on at any time.',
        ]}
        confirmLabel="Turn it off"
        testIDPrefix="template-off"
        onConfirm={() => {
          const one = turningOff;
          setTurningOff(undefined);
          if (one) void setTemplateActive(one.id, false).then(refresh).catch(() => setError('Gyan could not do that.'));
        }}
        onCancel={() => setTurningOff(undefined)}
      />
    </Screen>
  );
}
