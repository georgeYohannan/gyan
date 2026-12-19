import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { LanguagePicker } from '@/components/notes/language-picker';
import { BackLink } from '@/components/ui/back-link';
import { Body } from '@/components/ui/body';
import { Button } from '@/components/ui/button';
import { GlassPanel } from '@/components/ui/glass-panel';
import { Heading } from '@/components/ui/heading';
import { Screen } from '@/components/ui/screen';
import { SettingRow } from '@/components/ui/setting-row';
import { TextField } from '@/components/ui/text-field';
import { languageName } from '@/constants/languages';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/lib/auth';
import { MIN_PASSWORD_LENGTH } from '@/lib/auth-errors';
import { MAX_NAME_LENGTH, useProfile } from '@/lib/profile';
import { TemplatePicker } from '@/components/notes/template-picker';
import {
  getDefaultTemplateId,
  listTemplates,
  setDefaultTemplateId as setDefaultTemplateId_,
  type SummaryTemplate,
} from '@/lib/summary-templates';

/**
 * Profile: the things that are yours rather than the account's.
 *
 * A person can only ever change their own. There is no id anywhere on this page: everything
 * here acts on whoever is signed in, which is what makes that true rather than just intended.
 */
export default function ProfileScreen() {
  const { session, changePassword, hasPassword } = useAuth();
  const { displayName, languageCode, setDisplayName, setLanguage } = useProfile();

  const [name, setName] = useState(displayName);
  const [nameSaving, setNameSaving] = useState(false);
  const [nameSaved, setNameSaved] = useState(false);
  const [nameError, setNameError] = useState<string>();

  const [languageOpen, setLanguageOpen] = useState(false);
  const [languageError, setLanguageError] = useState<string>();

  // The template new notes start on. A salesperson and a recruiter on one account each get
  // their own, which is why it sits on the person's profile and not on the workspace.
  const [templates, setTemplates] = useState<SummaryTemplate[]>([]);
  const [defaultTemplateId, setDefaultTemplateId] = useState<string | null>(null);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [templateBusyId, setTemplateBusyId] = useState<string>();
  const [templateError, setTemplateError] = useState<string>();

  // Read once when the screen opens. A failure here leaves the row saying "General meeting",
  // which is what a person with no default actually gets, so it is true either way.
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [list, chosen] = await Promise.all([
          listTemplates(),
          session?.user.id ? getDefaultTemplateId(session.user.id) : Promise.resolve(null),
        ]);
        if (!alive) return;
        setTemplates(list);
        setDefaultTemplateId(chosen ?? list.find((one) => one.key === 'general')?.id ?? null);
      } catch {
        if (alive) setTemplates([]);
      }
    })();
    return () => {
      alive = false;
    };
  }, [session?.user.id]);

  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordSaved, setPasswordSaved] = useState(false);
  const [passwordError, setPasswordError] = useState<string>();

  const email = session?.user.email ?? '';

  async function saveName() {
    setNameSaving(true);
    setNameError(undefined);
    setNameSaved(false);
    const result = await setDisplayName(name);
    setNameSaving(false);
    if (result.error) setNameError(result.error);
    else setNameSaved(true);
  }

  async function savePassword() {
    setPasswordSaved(false);
    if (current.trim() === '') {
      setPasswordError('Type your current password first.');
      return;
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      setPasswordError(`Use at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (password !== again) {
      setPasswordError('Those two passwords are not the same. Check them and try again.');
      return;
    }
    setPasswordSaving(true);
    setPasswordError(undefined);
    const result = await changePassword(password, current);
    setPasswordSaving(false);
    if (result.error) {
      setPasswordError(result.error);
      return;
    }
    // Clear every box, so no password is left sitting on screen.
    setCurrent('');
    setPassword('');
    setAgain('');
    setPasswordSaved(true);
  }

  return (
    <Screen>
      <BackLink label="Settings" href="/settings" helpId="settingsProfile" />
      <Heading level={1}>Profile</Heading>

      <GlassPanel>
        <Heading level={3}>Your name</Heading>
        <Body small color="textSecondary">
          This is what your team sees next to the notes you make.
        </Body>
        {/* "Your name" is already the heading two lines above, so a label reading "Name" over
            the box is the same word twice. Hidden rather than removed: a screen reader still
            announces it. The password boxes below keep theirs, because three boxes that look
            alike cannot be told apart by anything except their labels. */}
        <TextField
          label="Name"
          hideLabel
          value={name}
          onChangeText={(next) => {
            setName(next);
            setNameSaved(false);
          }}
          maxLength={MAX_NAME_LENGTH}
          autoCapitalize="words"
          placeholder="Your name"
          error={nameError}
        />
        <Button
          label="Save name"
          variant="secondary"
          loading={nameSaving}
          disabled={name.trim() === displayName.trim()}
          onPress={saveName}
        />
        {nameSaved && !nameError ? (
          <Body small color="success" accessibilityRole="alert">
            Saved
          </Body>
        ) : null}
      </GlassPanel>

      <GlassPanel>
        <Heading level={3}>Email</Heading>
        <SettingRow
          // A NAME, so a script can assert on THIS address rather than on any copy of it
          // anywhere on the page. The sidebar footer also shows the signed-in address since
          // 2026-12-07, which made an exact match find two and fail this screen's own script.
          testID="settings-profile-email"
          value={email}
          note="This is how you sign in. Ask us if you need to change it."
        />
      </GlassPanel>

      <GlassPanel>
        <Heading level={3}>New notes</Heading>
        <SettingRow
          value={
            templates.find((one) => one.id === defaultTemplateId)?.name ??
            (templates.length === 0 ? 'Loading…' : 'General meeting')
          }
          note="The kind of meeting Gyan assumes when you add a note. You can change it on any note."
          action={
            <Button
              testID="profile-change-template"
              label="Change"
              variant="secondary"
              onPress={() => setTemplateOpen(true)}
            />
          }
          error={templateError}
        />
      </GlassPanel>

      <GlassPanel>
        <Heading level={3}>Language</Heading>
        <SettingRow
          value={languageName(languageCode)}
          note="Gyan writes your summaries, your to-dos and its chat answers in this language."
          action={
            <Button label="Change language" variant="secondary" onPress={() => setLanguageOpen(true)} />
          }
          error={languageError}
        />
        <Body small color="textSecondary">
          You can also change this from any note, without coming here.
        </Body>
      </GlassPanel>

      {hasPassword ? (
        <GlassPanel>
          <Heading level={3}>Password</Heading>
          <Body small color="textSecondary">
            Type the password you use now, then pick a new one and type it twice. You stay
            signed in on this device.
          </Body>
          {/*
            ASKING FOR THE CURRENT PASSWORD IS THE POINT OF THIS BOX.
            It used to be enough to be signed in. That turned an unattended laptop, or a
            stolen session, straight into a full account takeover: whoever had it could set a
            new password and lock the real person out of their own meetings.
          */}
          <TextField
            label="Your current password"
            value={current}
            onChangeText={(next) => {
              setCurrent(next);
              setPasswordError(undefined);
              setPasswordSaved(false);
            }}
            revealable
            autoComplete="current-password"
            textContentType="password"
            placeholder="The one you use now"
          />
          <TextField
            label="New password"
            value={password}
            onChangeText={(next) => {
              setPassword(next);
              setPasswordSaved(false);
            }}
            revealable
            autoCapitalize="none"
            autoComplete="new-password"
            textContentType="newPassword"
          />
          <TextField
            label="New password again"
            value={again}
            onChangeText={(next) => {
              setAgain(next);
              setPasswordSaved(false);
            }}
            revealable
            autoCapitalize="none"
            autoComplete="new-password"
            textContentType="newPassword"
            error={passwordError}
          />
          <Button
            label="Change password"
            variant="secondary"
            loading={passwordSaving}
            disabled={password === '' || again === ''}
            onPress={savePassword}
          />
          {passwordSaved && !passwordError ? (
            <Body small color="success" accessibilityRole="alert">
              Your password is changed.
            </Body>
          ) : null}
        </GlassPanel>
      ) : (
        /* AN ACCOUNT MADE WITH GOOGLE HAS NO PASSWORD, and this panel would have been a trap
           for it. Every box is fillable, the button looks ready, and the change can only ever
           fail -- `changePassword` sends the current password Supabase has never been given,
           so it would come back as "that is not your current password" to somebody who has
           never had one. Saying where the password actually lives is the only useful thing
           this space can hold. */
        <GlassPanel>
          <Heading level={3}>Password</Heading>
          <Body small color="textSecondary">
            You sign in with Google, so Gyan has no password for you to change. Your password
            is your Google one, and you change it with Google.
          </Body>
        </GlassPanel>
      )}

      <TemplatePicker
        title="Your default template"
        hint="New notes start on this one. Changing it does not change any note you have already made."
        templates={templates}
        selectedId={defaultTemplateId}
        visible={templateOpen}
        busyId={templateBusyId}
        helpId="noteTemplate"
        onPick={(template) => {
          void (async () => {
            if (!session?.user.id) return;
            setTemplateBusyId(template.id);
            setTemplateError(undefined);
            try {
              await setDefaultTemplateId_(session.user.id, template.id);
              setDefaultTemplateId(template.id);
              setTemplateOpen(false);
            } catch {
              setTemplateError('Gyan could not save that just now.');
            } finally {
              setTemplateBusyId(undefined);
            }
          })();
        }}
        onClose={() => setTemplateOpen(false)}
      />

      <LanguagePicker
        title="Your language"
        hint="Gyan writes your summaries, your to-dos and its chat answers in this language."
        selected={languageCode}
        visible={languageOpen}
        helpId="translation"
        onClose={() => setLanguageOpen(false)}
        onPick={async (code) => {
          setLanguageOpen(false);
          setLanguageError(undefined);
          const result = await setLanguage(code);
          if (result.error) setLanguageError(result.error);
        }}
      />

      <View style={{ height: Spacing.six }} />
    </Screen>
  );
}
