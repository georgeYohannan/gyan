import { getSupabase } from '@/lib/supabase';

/**
 * Reminder emails about to-dos, which each person controls for themselves.
 *
 * THIS IS THE ONE SETTING IN THIS ROUND THAT IS NOT THE OWNER'S. Everything about channels is
 * per-workspace and owner-only, because posting into a channel is a thing the workspace does.
 * A reminder arrives in ONE person's inbox, so it is theirs to switch on and theirs to switch
 * off -- which is why it lives on `profiles`, beside the language they read Gyan in and the
 * template they write notes with, rather than on `integrations`.
 *
 * BOTH START OFF. Gyan does not begin emailing somebody because a feature shipped.
 */

export type ReminderSettings = {
  dueSoon: boolean;
  weekly: boolean;
  hour: number;
  zone: string;
};

export const DEFAULT_SETTINGS: ReminderSettings = {
  dueSoon: false,
  weekly: false,
  hour: 8,
  zone: 'UTC',
};

/**
 * The hours offered.
 *
 * Four, not twenty-four. A reminder about a to-do is read at the start of a day or at the end of
 * one, and a list of twenty-four is a scroll nobody wants in exchange for a choice nobody makes.
 * Sleek drew four mornings; the afternoon one is added because somebody who clears their to-dos
 * before going home is served by neither 6 am nor 9 am.
 */
export const HOURS = [6, 8, 12, 17] as const;

export function hourLabel(hour: number): string {
  if (hour === 0) return 'midnight';
  if (hour === 12) return 'midday';
  return hour < 12 ? `${hour} am` : `${hour - 12} pm`;
}

/**
 * The zones offered, and why there is a short list rather than every zone there is.
 *
 * A person picks this once and never again, and the only thing it decides is which hour of
 * THEIR day an email lands in. The full list is about 400 names; this is the handful that covers
 * where Gyan's customers are, with UTC as the honest fallback for anybody else.
 */
export const ZONES = [
  { id: 'UTC', label: 'UTC' },
  { id: 'America/Los_Angeles', label: 'Los Angeles' },
  { id: 'America/Denver', label: 'Denver' },
  { id: 'America/Chicago', label: 'Chicago' },
  { id: 'America/New_York', label: 'New York' },
  { id: 'Europe/London', label: 'London' },
  { id: 'Europe/Berlin', label: 'Berlin' },
  { id: 'Asia/Dubai', label: 'Dubai' },
  { id: 'Asia/Kolkata', label: 'India' },
  { id: 'Asia/Singapore', label: 'Singapore' },
  { id: 'Australia/Sydney', label: 'Sydney' },
] as const;

export const MESSAGES = {
  loadProblem: 'Gyan could not read your reminder settings just now.',
  saveProblem: 'Gyan could not save that just now.',
  unsubscribeProblem:
    'That link did not work. You can turn reminders off in Settings, then Reminders.',
} as const;

/** The device's own zone, if it is one Gyan offers. Used only as a first suggestion. */
export function guessZone(): string {
  try {
    const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return ZONES.some((z) => z.id === here) ? here : DEFAULT_SETTINGS.zone;
  } catch {
    return DEFAULT_SETTINGS.zone;
  }
}

export async function getReminders(): Promise<ReminderSettings> {
  const supabase = getSupabase();
  const { data: who } = await supabase.auth.getUser();
  const id = who?.user?.id;
  if (!id) throw new Error(MESSAGES.loadProblem);

  const { data, error } = await supabase
    .from('profiles')
    .select('reminder_due_soon, reminder_weekly, reminder_hour, reminder_zone')
    .eq('id', id)
    .maybeSingle<{
      reminder_due_soon: boolean;
      reminder_weekly: boolean;
      reminder_hour: number;
      reminder_zone: string;
    }>();
  if (error) throw new Error(MESSAGES.loadProblem);
  if (!data) return DEFAULT_SETTINGS;

  return {
    // Off unless the database says otherwise, every time.
    dueSoon: data.reminder_due_soon === true,
    weekly: data.reminder_weekly === true,
    hour: typeof data.reminder_hour === 'number' ? data.reminder_hour : DEFAULT_SETTINGS.hour,
    zone: (data.reminder_zone ?? '').trim() || DEFAULT_SETTINGS.zone,
  };
}

/**
 * Saves a change.
 *
 * A DIRECT WRITE, not a server function, because the row rules already say a person may only
 * write their own row and the column grant says which four columns. That is the same shape
 * `preferred_language` and `default_template_id` use, and adding a function in front of it
 * would be a second thing to keep in step with no extra safety.
 */
export async function saveReminders(changes: Partial<ReminderSettings>): Promise<void> {
  const supabase = getSupabase();
  const { data: who } = await supabase.auth.getUser();
  const id = who?.user?.id;
  if (!id) throw new Error(MESSAGES.saveProblem);

  const row: Record<string, unknown> = {};
  if (changes.dueSoon !== undefined) row.reminder_due_soon = changes.dueSoon;
  if (changes.weekly !== undefined) row.reminder_weekly = changes.weekly;
  if (changes.hour !== undefined) row.reminder_hour = changes.hour;
  if (changes.zone !== undefined) row.reminder_zone = changes.zone;
  if (Object.keys(row).length === 0) return;

  const { error } = await supabase.from('profiles').update(row).eq('id', id);
  if (error) throw new Error(MESSAGES.saveProblem);
}

/** Turns somebody's reminders off from the link at the bottom of an email. No login needed. */
export async function unsubscribe(token: string): Promise<{ ok: boolean; name?: string }> {
  const { data, error } = (await getSupabase().functions.invoke('unsubscribe', {
    body: { token },
  })) as { data?: { ok?: boolean; name?: string }; error: unknown };
  if (error || !data?.ok) return { ok: false };
  return { ok: true, name: data.name ?? '' };
}

/** One plain sentence saying what is set right now, for the top of the page. */
export function stateSentence(settings: ReminderSettings): string {
  if (!settings.dueSoon && !settings.weekly) {
    return 'Gyan is not sending you any reminders.';
  }
  const when = `${hourLabel(settings.hour)}, ${
    ZONES.find((z) => z.id === settings.zone)?.label ?? settings.zone
  } time`;
  if (settings.dueSoon && settings.weekly) {
    return `Gyan emails you about to-dos due soon, and once a week about everything open, at ${when}.`;
  }
  if (settings.dueSoon) return `Gyan emails you about to-dos due soon, at ${when}.`;
  return `Gyan emails you once a week about everything open, at ${when}.`;
}
