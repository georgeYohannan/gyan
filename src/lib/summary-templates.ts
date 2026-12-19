/**
 * Meeting templates: the six built-in ones, an account's own, and which one somebody writes with.
 *
 * THE TEMPLATE TEXT IS NOT IN THIS FILE. Every heading, every line of guidance and every name
 * lives in `public.summary_templates`, so the founder can add a seventh template, or change what
 * a sales call asks for, in the Supabase dashboard without a release. This file only reads it.
 */
import { getSupabase } from '@/lib/supabase';

/** One section of a template: the heading people read, and what Claude is told to put in it. */
export type TemplateSection = { key: string; heading: string; guidance: string };

export type SummaryTemplate = {
  id: string;
  /** One of the six built-in words ('general', 'sales_call', ...), or null for a custom one. */
  key: string | null;
  name: string;
  description: string | null;
  sections: TemplateSection[];
  isBuiltIn: boolean;
};

export const MESSAGES = {
  loadFailed: 'Gyan could not load your templates just now. Please try again.',
  saveFailed: 'Gyan could not save that template. Please try again.',
  notAllowed: 'Only the account owner can change templates.',
  tooMany: 'You already have 20 templates. Turn one off before adding another.',
  badSections: 'Those sections cannot be saved. Each heading needs to be short and on one line.',
  noSections: 'Please describe at least one section.',
  describeFailed: 'Gyan could not turn that into sections just now. Please try again.',
} as const;

/** Turns a Postgres error from one of the template functions into a plain sentence. */
export function messageForError(message: string | undefined): string {
  const m = message ?? '';
  if (m.includes('not_allowed')) return MESSAGES.notAllowed;
  if (m.includes('too_many_templates')) return MESSAGES.tooMany;
  if (m.includes('bad_sections')) return MESSAGES.badSections;
  return MESSAGES.saveFailed;
}

function asSections(value: unknown): TemplateSection[] {
  if (!Array.isArray(value)) return [];
  const out: TemplateSection[] = [];
  for (const raw of value) {
    if (typeof raw !== 'object' || raw === null) continue;
    const row = raw as Record<string, unknown>;
    const heading = typeof row.heading === 'string' ? row.heading.trim() : '';
    if (heading === '') continue;
    out.push({
      key: typeof row.key === 'string' ? row.key : heading,
      heading,
      guidance: typeof row.guidance === 'string' ? row.guidance.trim() : '',
    });
  }
  return out;
}

/**
 * Every template this person can write with: the six built-in ones and their own account's.
 * The read rule on the table is what decides that, not this query.
 */
export async function listTemplates(): Promise<SummaryTemplate[]> {
  const { data, error } = await getSupabase()
    .from('summary_templates')
    .select('id, key, name, description, sections, is_built_in, sort_order')
    .eq('is_active', true)
    .order('is_built_in', { ascending: false })
    .order('sort_order', { ascending: true })
    .order('name', { ascending: true });
  if (error) throw error;
  return (data ?? []).map((row) => ({
    id: row.id as string,
    key: (row.key as string) ?? null,
    name: (row.name as string) ?? 'Template',
    description: (row.description as string) ?? null,
    sections: asSections(row.sections),
    isBuiltIn: row.is_built_in === true,
  }));
}

/** The account's own templates, including the ones that have been turned off. Owner screen. */
export async function listCustomTemplates(accountId: string): Promise<(SummaryTemplate & { isActive: boolean })[]> {
  const { data, error } = await getSupabase()
    .from('summary_templates')
    .select('id, key, name, description, sections, is_built_in, is_active')
    .eq('account_id', accountId)
    .order('name', { ascending: true });
  if (error) throw error;
  return (data ?? []).map((row) => ({
    id: row.id as string,
    key: null,
    name: (row.name as string) ?? 'Template',
    description: (row.description as string) ?? null,
    sections: asSections(row.sections),
    isBuiltIn: false,
    isActive: row.is_active === true,
  }));
}

/**
 * Asks Claude to turn a description of the sections somebody wants into a list of them.
 *
 * NOTHING IS SAVED BY THIS. The owner reads what comes back, edits it, and then saves it --
 * which is deliberate, because the headings end up inside the prompt of every summary that
 * template writes, and "the AI chose your headings" is a worse story than "you did".
 */
export async function describeTemplate(
  accountId: string,
  description: string,
): Promise<{ name: string; sections: TemplateSection[] }> {
  const { data, error, response } = (await getSupabase().functions.invoke('summary-template', {
    body: { account_id: accountId, description },
  })) as {
    data?: { name?: string; sections?: unknown };
    error: { message?: string } | null;
    response?: Response;
  };
  if (error) {
    if (response?.status === 429) throw new Error('Too many tries just now. Please wait a minute.');
    throw new Error(MESSAGES.describeFailed);
  }
  return {
    name: typeof data?.name === 'string' ? data.name : 'My template',
    sections: asSections(data?.sections),
  };
}

/** Saves a new template for the account. Owner only -- the database is what enforces that. */
export async function createTemplate(
  accountId: string,
  name: string,
  description: string | null,
  sections: TemplateSection[],
): Promise<string> {
  if (sections.length === 0) throw new Error(MESSAGES.noSections);
  const { data, error } = await getSupabase().rpc('create_summary_template', {
    p_account_id: accountId,
    p_name: name,
    p_description: description,
    p_sections: sections.map((one) => ({ key: one.key, heading: one.heading, guidance: one.guidance })),
  });
  if (error) throw new Error(messageForError(error.message));
  return data as string;
}

/** Changes one of the account's own templates. A built-in one is refused by the database. */
export async function updateTemplate(
  templateId: string,
  name: string,
  description: string | null,
  sections: TemplateSection[],
): Promise<void> {
  if (sections.length === 0) throw new Error(MESSAGES.noSections);
  const { error } = await getSupabase().rpc('update_summary_template', {
    p_template_id: templateId,
    p_name: name,
    p_description: description,
    p_sections: sections.map((one) => ({ key: one.key, heading: one.heading, guidance: one.guidance })),
  });
  if (error) throw new Error(messageForError(error.message));
}

/** Turns one of the account's own templates on or off. Nothing is ever deleted. */
export async function setTemplateActive(templateId: string, active: boolean): Promise<void> {
  const { error } = await getSupabase().rpc('set_summary_template_active', {
    p_template_id: templateId,
    p_active: active,
  });
  if (error) throw new Error(messageForError(error.message));
}

/**
 * The person's own default template, or null when they have not chosen one.
 *
 * It works out WHO from the Supabase client rather than taking a user id, so nothing that needs
 * it has to be inside the app's AuthProvider. That is not tidiness: the template row sits on the
 * Record screen, and making that screen depend on the sign-in context broke fourteen tests that
 * render it on its own -- which is exactly the warning a test is for.
 */
export async function getDefaultTemplateId(): Promise<string | null> {
  const supabase = getSupabase();
  const { data: auth } = await supabase.auth.getUser();
  const userId = auth?.user?.id;
  if (!userId) return null;
  const { data, error } = await supabase
    .from('profiles')
    .select('default_template_id')
    .eq('id', userId)
    .maybeSingle();
  if (error) throw error;
  return (data?.default_template_id as string) ?? null;
}

/**
 * Sets the person's own default. Written straight to `profiles` from here, exactly the way
 * `preferred_language` is (see src/lib/profile.tsx): the column has its own update permission
 * and the row's rule only ever lets somebody write their own.
 */
export async function setDefaultTemplateId(userId: string, templateId: string | null): Promise<void> {
  const { error } = await getSupabase()
    .from('profiles')
    .update({ default_template_id: templateId })
    .eq('id', userId);
  if (error) throw error;
}
