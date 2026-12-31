import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ScrollView, View } from 'react-native';

import { HelpButton } from '@/components/help/help-button';
import { BotLive } from '@/components/notes/bot-live';
import { WaysOn } from '@/components/notes/ways-on';
import { AudioPlayer, type NotePlayerApi } from '@/components/notes/audio-player';
import { ChatBody } from '@/components/notes/chat-body';
import { HighlightList } from '@/components/notes/highlight-list';
import { HighlightStar } from '@/components/notes/highlight-star';
import { ExportDialog } from '@/components/notes/export-dialog';
import { ShareDialog } from '@/components/notes/share-dialog';
import { MindMapTab } from '@/components/notes/mind-map-tab';

import { LanguagePicker } from '@/components/notes/language-picker';
import { ChannelDialog } from '@/components/notes/channel-dialog';
import { RecapDialog } from '@/components/notes/recap-dialog';
import { SummaryTab } from '@/components/notes/summary-tab';
import { TranslationBar } from '@/components/notes/translation-bar';
import { Body } from '@/components/ui/body';
import { Button } from '@/components/ui/button';
import { GlassPanel } from '@/components/ui/glass-panel';
import { Heading } from '@/components/ui/heading';
import { ActionMenu, type ActionItem as MenuItem } from '@/components/ui/action-menu';
import { Pressable } from '@/components/ui/pressable';
import { Screen } from '@/components/ui/screen';
import { Skeleton } from '@/components/ui/skeleton';
import { BOT_LIVE_STATUSES, isWorking, StatusBadge } from '@/components/ui/status-badge';
import { ScriptText } from '@/components/ui/script-text';
import { TabBar } from '@/components/ui/tab-bar';
import { baseCode, languageName, sameLanguage } from '@/constants/languages';
import { Colors, MaxContentWidth, MinTouchTarget, Radius, Spacing } from '@/constants/theme';
import {
  CHAT_BLURB,
  noteChat,
  NO_TRANSCRIPT_MESSAGE,
  NO_WORDS_MESSAGE,
  SUGGESTED,
  type ChatSource,
} from '@/lib/chat';
import {
  getBotState,
  listPlatforms,
  platformByKey,
  stopBot,
  type BotState,
  type MeetingPlatform,
} from '@/lib/meeting-bot';
import {
  deleteHighlight,
  isHighlightBusy,
  listHighlights,
  MESSAGES as HIGHLIGHT_MESSAGES,
  saveHighlight,
  setHighlightNote,
  type Highlight,
} from '@/lib/highlights';
import { formatNoteDate } from '@/lib/dates';
import { audioPathFor } from '@/lib/note-audio';
import { MESSAGES as EXPORT_MESSAGES, type ExportNote } from '@/lib/note-export';
import { listPassages, type Passage } from '@/lib/passages';
import { listTemplates, type SummaryTemplate } from '@/lib/summary-templates';
import { FollowUpDialog } from '@/components/notes/follow-up-dialog';
import { SpeakerPanel } from '@/components/notes/speaker-panel';
import { TemplatePicker } from '@/components/notes/template-picker';
import {
  calendarAttendeeNames,
  clearSpeakerName,
  getSpeakerNames,
  nameSuggestions,
  saveSpeakerName,
  speakerName,
  type SpeakerNames,
} from '@/lib/speaker-names';
import { noteTitle } from '@/lib/notes';
import { tickActionItem } from '@/lib/action-items';
import {
  chooseNoteTemplate,
  getSummary,
  listActionItems,
  startSummary,
  type ActionItem,
  type Summary,
} from '@/lib/summaries';
import {
  formatTime,
  getNote,
  listSegments,
  startTranscription,
  transcribeAgain,
  type NoteDetail,
  type TranscriptLine,
} from '@/lib/transcripts';
import { useProfile } from '@/lib/profile';
import { getSharingSettings, MESSAGES as SHARE_MESSAGES } from '@/lib/sharing';
import { CAN_SELECT_TEXT, clearSelection, useTranscriptSelection } from '@/lib/text-selection';
import {
  getSavedTranslation,
  MESSAGES as TRANSLATE_MESSAGES,
  translate,
  type SummaryTranslation,
  type TranscriptTranslation,
  type TranslateKind,
  type TranslationContent,
} from '@/lib/translations';

type Ready = {
  state: 'ready';
  note: NoteDetail;
  /** A recording's transcript lines. Empty for a pasted-text note. */
  lines: TranscriptLine[];
  /** A pasted-text note's numbered paragraphs. Empty for a recording. */
  passages: Passage[];
  summary?: Summary;
  items: ActionItem[];
  /** Everything marked on this note. Shared with the account, like the summary and the to-dos. */
  highlights: Highlight[];
  /** The real names somebody has given the speakers. Shared with the account too. */
  speakerNames: SpeakerNames;
};

type Load = { state: 'loading' } | { state: 'error' } | { state: 'missing' } | Ready;

const TABS = ['Summary', 'Transcript', 'Mind map', 'Chat'] as const;
type Tab = (typeof TABS)[number];

/**
 * Each tab translates its own thing -- and two tabs translate nothing.
 *
 * This map used to be a `Record<Tab, ...>`, so adding Chat was a compile error until the
 * question "what does translating a conversation mean?" had an answer. It means nothing: a
 * chat is written in your own language already, because Gyan answers in it. So Chat is left
 * out of the map and the Translate button is off while that tab is open.
 *
 * Mind map is out for the same reason and it is worth being clear which reason. A map is
 * WRITTEN in the language you read, not translated into it: `mind_maps` is keyed on
 * (meeting, language), so asking for a map while reading Hindi draws a Hindi map rather than
 * putting an English one through the translator. Translating one would buy the same words twice.
 */
const KIND_FOR_TAB: Partial<Record<Tab, TranslateKind>> = { Summary: 'summary', Transcript: 'transcript' };

/** One tab's translation: the language it is in, and the words. */
type TabTranslation = { language: string; content: TranslationContent };

const SAME_LANGUAGE_NOTE = 'This note is already in that language, so there is nothing to translate.';

/** Statuses where a transcript, a summary, or action items may already exist. */
const HAS_WORDS = ['Summarizing', 'Ready', 'Failed'];

/** Reads the note, and its words when there are any. Never throws: problems become the error state. */
async function fetchState(id: string): Promise<Load> {
  try {
    const note = await getNote(id);
    if (!note) return { state: 'missing' };
    if (!HAS_WORDS.includes(note.status))
      return { state: 'ready', note, lines: [], passages: [], items: [], highlights: [], speakerNames: {} };

    // A recording has transcript lines. Pasted text has paragraphs instead, kept in the file.
    const isText = note.source === 'text';
    const [lines, passages, summary, items, highlights, speakerNames] = await Promise.all([
      isText ? Promise.resolve([]) : listSegments(id),
      isText ? listPassages(note.file_path).catch(() => []) : Promise.resolve([]),
      getSummary(id),
      listActionItems(id),
      // Swallowed rather than failing the whole note: a note whose highlights could not be read
      // is still a perfectly readable note, and the list simply is not drawn.
      listHighlights(id).catch(() => []),
      // Same rule for the names: a note whose names could not be read still reads perfectly,
      // with "Speaker 1" where a name would have been.
      getSpeakerNames(id).catch(() => ({})),
    ]);
    return { state: 'ready', note, lines, passages, summary, items, highlights, speakerNames };
  } catch {
    return { state: 'error' };
  }
}

// The one list, in src/components/ui/status-badge.tsx, so a new status cannot be missed here.
const POLL_MS = 3000;

/** Note detail: a Summary tab, a Transcript tab, the Mind map, and the side chat. */
export default function NoteDetailScreen() {
  const { id, line, recap } = useLocalSearchParams<{ id: string; line?: string; recap?: string }>();
  const router = useRouter();
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [tab, setTab] = useState<Tab>('Summary');
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState(false);
  const [savingItemId, setSavingItemId] = useState<string>();
  const [itemError, setItemError] = useState(false);
  const [recapOpen, setRecapOpen] = useState(false);
  const [channelOpen, setChannelOpen] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [followUpOpen, setFollowUpOpen] = useState(false);
  const [templates, setTemplates] = useState<SummaryTemplate[]>([]);
  const [templateBusyId, setTemplateBusyId] = useState<string>();
  /** The speaker whose name is being changed, or undefined when the panel is shut. */
  const [renaming, setRenaming] = useState<string>();
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [shareOpen, setShareOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  /**
   * Whether this account allows link sharing at all. Undefined until it has been asked.
   *
   * Read once when the note opens rather than when the dialog does, so the More menu can say
   * why the entry is off BEFORE somebody presses it -- an entry that opens a panel only to
   * refuse is worse than one that says no with the reason beside it.
   */
  const [sharingAllowed, setSharingAllowed] = useState<boolean>();
  const [moreOpen, setMoreOpen] = useState(false);
  /** The transcript line a passage number pointed at. It stays lit until another one is tapped. */
  const [highlightId, setHighlightId] = useState<string>();
  /**
   * Where the Chat tab sends its questions: this note's own side chat.
   *
   * Made once per note rather than once per render. `ChatBody` reads the conversation the
   * first time it is shown, and watches this object to know when the chat it is drawing has
   * changed -- so a fresh object every render would be a fresh chat every render.
   */
  const chat = useMemo(() => noteChat(id ?? ''), [id]);

  const { languageCode, setLanguage } = useProfile();
  /** Which picker is open, if either. */
  const [picker, setPicker] = useState<'mine' | 'translate' | 'redo'>();
  /** The language somebody picked for Transcribe again, waiting to be confirmed. */
  const [redoLanguage, setRedoLanguage] = useState<string>();
  const [redoing, setRedoing] = useState(false);
  const [redoFailed, setRedoFailed] = useState(false);
  /** The translation held for each tab. Each tab translates its own words. */
  const [translated, setTranslated] = useState<Partial<Record<Tab, TabTranslation>>>({});
  /** Tabs where the person has asked to see the original words again. */
  const [showOriginal, setShowOriginal] = useState<Partial<Record<Tab, boolean>>>({});
  /** The language being fetched right now, so the list cannot be tapped twice. */
  const [translateBusy, setTranslateBusy] = useState<string>();
  const [translateError, setTranslateError] = useState<string>();
  /** A quiet note, such as "already in that language". Not a problem, so not red. */
  const [translateNote, setTranslateNote] = useState<string>();
  /** The meeting bot behind this note, when it came from one. */
  const [bot, setBot] = useState<BotState>();
  // The platform rows, for the bot panel's wording. Empty until the note turns out to be a bot
  // note, because every other note in Gyan must not pay for the question.
  const [platforms, setPlatforms] = useState<MeetingPlatform[]>([]);
  const [stopping, setStopping] = useState(false);
  const [stopMessage, setStopMessage] = useState<{ text: string; bad: boolean }>();

  const pageRef = useRef<ComponentRef<typeof ScrollView>>(null);
  /** How far down the page each transcript line starts, so we can scroll to it. */
  const lineTops = useRef<Record<string, number>>({});

  /** What the transcript asks when a line is tapped. Filled in by the player bar. */
  const playerApi = useRef<NotePlayerApi | null>(null);
  /** The line being spoken right now. Undefined until something has been played. */
  const [playingLineId, setPlayingLineId] = useState<string>();
  /**
   * Whether the transcript walks along with the talking.
   *
   * On to begin with, and off the moment the reader scrolls somewhere themselves -- a page
   * that drags you back to where the audio is while you are trying to read something else is
   * worse than one that does not follow at all.
   */
  const [following, setFollowing] = useState(true);
  /**
   * Scrolls Gyan did itself are ignored for a moment afterwards.
   *
   * Every scroll, ours included, arrives as an `onScroll`, and an animated one arrives thirty
   * times over. Comparing positions does not separate them, because the intermediate ones are
   * nowhere near the target. A short window after we ask for a scroll is what does.
   */
  const ourScrollUntil = useRef(0);

  // The account's sharing switch. A failure is read as "allowed", because the database checks
  // again when a link is really made and refuses there -- guessing "not allowed" here would
  // hide a working feature behind a network blip.
  useEffect(() => {
    let alive = true;
    void getSharingSettings()
      .then((s) => alive && setSharingAllowed(s.allowed))
      .catch(() => alive && setSharingAllowed(true));
    return () => {
      alive = false;
    };
  }, []);

  /** The highlight being saved or removed right now, and anything that went wrong. */
  const [highlightBusy, setHighlightBusy] = useState<string>();
  const [highlightError, setHighlightError] = useState<string>();
  /** Words dragged across inside one transcript line. Always null on a phone -- see the lib. */
  const selection = useTranscriptSelection();

  /** Scrolls the page to one transcript line, remembering that we were the ones who did it. */
  const scrollToLine = useCallback((lineId: string) => {
    const top = lineTops.current[lineId];
    if (typeof top !== 'number') return;
    ourScrollUntil.current = Date.now() + 700;
    pageRef.current?.scrollTo({ y: Math.max(top - 80, 0), animated: true });
  }, []);

  const refresh = useCallback(
    // 'again' shows the loading state first. 'quiet' is a background check that keeps what is on screen if it fails.
    async (mode: 'again' | 'quiet' = 'again') => {
      if (!id) return;
      if (mode === 'again') setLoad({ state: 'loading' });
      const next = await fetchState(id);
      if (mode === 'quiet' && next.state === 'error') return;
      setLoad(next);
    },
    [id],
  );

  // Load the note when the screen opens.
  useEffect(() => {
    if (!id) return;
    let alive = true;
    fetchState(id).then((next) => {
      if (alive) setLoad(next);
    });
    return () => {
      alive = false;
    };
  }, [id]);

  // While the note is still being made, check again every few seconds.
  const status = load.state === 'ready' ? load.note.status : undefined;
  useEffect(() => {
    if (!status || !isWorking(status)) return;
    const t = setInterval(() => refresh('quiet'), POLL_MS);
    return () => clearInterval(t);
  }, [status, refresh]);

  // The bot behind this note, if there is one. Asked for alongside the note rather than inside
  // fetchState, because every other note in Gyan has no bot and must not pay for the question.
  const fromBot = load.state === 'ready' && load.note.source === 'bot';
  const botLive = !!status && BOT_LIVE_STATUSES.includes(status);
  useEffect(() => {
    if (!id || !fromBot) {
      setBot(undefined);
      return;
    }
    let alive = true;
    // The bot AND the platform rows, side by side. The panel needs the platform's own name and
    // its admitting advice, which are columns on that row since prompt 15.5.
    Promise.all([getBotState(id), listPlatforms()]).then(([next, rows]) => {
      if (!alive) return;
      setBot(next);
      setPlatforms(rows);
    });
    // Asked again on every status change, so the panel keeps up with the three-second poll
    // without a second timer of its own.
    return () => {
      alive = false;
    };
  }, [id, fromBot, status]);

  /** Makes the bot leave the call now. */
  async function stopTheBot() {
    if (!id || stopping) return;
    setStopping(true);
    setStopMessage(undefined);
    const result = await stopBot(id);
    setStopping(false);
    setStopMessage({ text: result.message, bad: !result.ok });
    // The service's own "call ended" event is what moves the note on, so there is nothing to
    // write here -- only one place ever changes a phase. A quiet re-read picks it up.
    if (result.ok) await refresh('quiet');
  }

  /** Starts a step on the server: the transcript, or the summary. */
  async function start(step: 'transcript' | 'summary') {
    if (!id) return;
    setStarting(true);
    setStartError(false);
    try {
      if (step === 'transcript') await startTranscription(id);
      else await startSummary(id);
      await refresh('quiet');
    } catch {
      setStartError(true);
    }
    setStarting(false);
  }

  /**
   * Listens to the recording again, in the language somebody named.
   *
   * It costs money and it throws away the summary, the action items and every translation of
   * this note, which is why nothing happens here until the confirm panel has been through.
   */
  async function redo() {
    if (!id || !redoLanguage) return;
    setRedoing(true);
    setRedoFailed(false);
    try {
      await transcribeAgain(id, redoLanguage);
      setRedoLanguage(undefined);
      await refresh('quiet');
    } catch {
      setRedoFailed(true);
    }
    setRedoing(false);
  }

  /** Ticks one action item, and puts it back if saving did not work. */
  async function toggleItem(item: ActionItem) {
    setItemError(false);
    setSavingItemId(item.id);
    // Show the tick straight away, so it feels instant.
    setLoad((current) =>
      current.state === 'ready'
        ? { ...current, items: current.items.map((i) => (i.id === item.id ? { ...i, done: !item.done } : i)) }
        : current,
    );
    try {
      // THE RPC, not a write to the table. The table's update permission was revoked on
      // 2026-12-21 (`revoke update (done) on public.action_items from authenticated`) because
      // `done`, `done_at` and `done_by` have to move together and a column grant cannot make
      // three columns agree. This screen was not moved over with it, so every tick here failed
      // for nine days while the same tick on the to-do hub worked. See the note in
      // src/lib/summaries.ts where the old door used to be.
      await tickActionItem(item.id, !item.done);
    } catch {
      setItemError(true);
      setLoad((current) =>
        current.state === 'ready'
          ? { ...current, items: current.items.map((i) => (i.id === item.id ? { ...i, done: item.done } : i)) }
          : current,
      );
    }
    setSavingItemId(undefined);
  }

  /** Reads the highlights again after one has been added, changed or removed. */
  async function refreshHighlights() {
    if (!id) return;
    const next = await listHighlights(id).catch(() => undefined);
    if (!next) return;
    setLoad((current) => (current.state === 'ready' ? { ...current, highlights: next } : current));
  }

  /**
   * The star on a line. Marks the whole line, or takes the mark off again.
   *
   * It is a toggle rather than two controls, so pressing it on a line that is already marked
   * removes it -- and the database makes that safe by holding one highlight per line per
   * person, so a double tap cannot leave two.
   */
  async function toggleHighlight(lineId: string, text: string) {
    if (!id || highlightBusy) return;
    setHighlightError(undefined);
    const existing = load.state === 'ready' ? load.highlights.find((h) => h.segmentId === lineId) : undefined;
    setHighlightBusy(existing?.id ?? lineId);
    try {
      if (existing) await deleteHighlight(existing.id);
      else await saveHighlight({ meetingId: id, segmentId: lineId, quote: text });
      await refreshHighlights();
    } catch {
      setHighlightError(HIGHLIGHT_MESSAGES.problem);
    }
    setHighlightBusy(undefined);
  }

  /** Highlights just the words somebody dragged across. The web only; see src/lib/text-selection.ts. */
  async function highlightSelection() {
    if (!id || !selection) return;
    setHighlightError(undefined);
    setHighlightBusy(selection.segmentId);
    try {
      await saveHighlight({ meetingId: id, segmentId: selection.segmentId, quote: selection.text });
      clearSelection();
      await refreshHighlights();
    } catch {
      setHighlightError(HIGHLIGHT_MESSAGES.problem);
    }
    setHighlightBusy(undefined);
  }

  /** Writes or clears the note on one highlight. */
  async function writeHighlightNote(highlight: Highlight, text: string) {
    setHighlightError(undefined);
    setHighlightBusy(highlight.id);
    try {
      await setHighlightNote(highlight.id, text);
      await refreshHighlights();
    } catch {
      setHighlightError(HIGHLIGHT_MESSAGES.problem);
    }
    setHighlightBusy(undefined);
  }

  /** Takes one highlight off. */
  async function removeHighlight(highlight: Highlight) {
    setHighlightError(undefined);
    setHighlightBusy(highlight.id);
    try {
      await deleteHighlight(highlight.id);
      await refreshHighlights();
    } catch {
      setHighlightError(HIGHLIGHT_MESSAGES.notYours);
    }
    setHighlightBusy(undefined);
  }

  /**
   * Somebody tapped a passage number in an answer. Open the Transcript tab, scroll to that
   * line, and light it up.
   *
   * It used to close the chat panel as well, so the highlighted line was in plain view. The
   * chat is a tab now, so switching to the Transcript IS leaving the chat -- one move where
   * there were two.
   */
  const jumpTo = useCallback((source: ChatSource) => {
    setTab('Transcript');
    setHighlightId(source.segment_id);
    // Wait for the Transcript tab to be drawn before scrolling to the line.
    setTimeout(() => scrollToLine(source.segment_id), 50);
  }, [scrollToLine]);

  /** A topic on the map was opened in the transcript. The same landing a citation makes. */
  const jumpToLine = useCallback((segmentId: string) => {
    jumpTo({ n: 0, segment_id: segmentId, start_ms: 0, speaker_label: null });
  }, [jumpTo]);

  /**
   * A search result opened this note at a particular line, as "?line=<id>". It is the same
   * jump the chat's passage numbers make, so there is one way to land on a moment, not two.
   * It runs once per line asked for, so scrolling away and back does not drag you back to it.
   */
  const jumped = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!line || load.state !== 'ready' || jumped.current === line) return;
    jumped.current = line;
    jumpTo({ n: 0, segment_id: line, start_ms: 0, speaker_label: null });
  }, [line, load.state, jumpTo]);

  /**
   * A row on Home asked to share this note, as "?recap=1".
   *
   * Share means "send a recap by email", because that is the only sharing Gyan has. It runs
   * once per visit and only when there is something to send, so arriving at a half-finished
   * note opens the note rather than an empty dialog.
   */
  const openedRecap = useRef(false);

  /**
   * The player moved on to another line. Light it, and walk the page to it if we are following.
   *
   * Switching to the Transcript tab is deliberately NOT done here. Somebody listening with the
   * Summary open is listening on purpose, and yanking them onto another tab four seconds later
   * would be the page deciding what they are doing.
   */
  const handleCurrentLine = useCallback(
    (lineId: string | undefined) => {
      setPlayingLineId(lineId);
      if (lineId && following) scrollToLine(lineId);
    },
    [following, scrollToLine],
  );

  const lines = load.state === 'ready' ? load.lines : [];
  const passages = load.state === 'ready' ? load.passages : [];
  const speakerNames = load.state === 'ready' ? load.speakerNames : {};
  const accountId = load.state === 'ready' ? load.note.account_id : undefined;
  const isText = load.state === 'ready' && load.note.source === 'text';
  // A note can be asked about as soon as it has words, whether somebody spoke them or typed them.
  const canAsk = lines.length > 0 || passages.length > 0;

  /**
   * Which line is lit. The one being spoken, or -- before anything has been played -- the one
   * a search result, a chat citation or a mind map topic pointed at. One blue edge, one
   * meaning: "this is the line Gyan is talking about".
   */
  const litId = playingLineId ?? highlightId;
  /** Is there a recording on this note to play at all? */
  const hasAudio = load.state === 'ready' && !!audioPathFor(load.note);

  /**
   * Everything that goes into an exported file.
   *
   * The TRANSCRIPT here is the spoken words, never a translation on screen -- see the note at
   * the top of src/lib/note-export.ts. A pasted note's paragraphs are exported as paragraphs,
   * with no speaker and no time, because there was neither.
   */
  const exportNote: ExportNote | undefined =
    load.state === 'ready'
      ? {
          title: noteTitle(load.note),
          date: formatNoteDate(load.note.created_at),
          spokenLanguage: load.note.spoken_language ? languageName(load.note.spoken_language) : null,
          language: load.summary?.language ?? 'en',
          summary: load.summary,
          items: load.items,
          highlights: load.highlights,
          transcript:
            load.lines.length > 0
              ? load.lines.map((l) => ({
                  speaker: l.speaker_label ?? 'Speaker',
                  time: formatTime(l.start_ms),
                  text: l.text,
                }))
              : load.passages.length > 0
                ? load.passages.map((p, i) => ({ speaker: `Paragraph ${i + 1}`, time: '', text: p.text }))
                : null,
        }
      : undefined;

  const summary = load.state === 'ready' ? load.summary : undefined;
  // The Summary tab can be translated once a summary exists. The Transcript tab, once it has
  // words. The Chat tab, never.
  const canTranslate = tab === 'Summary' ? !!summary : tab === 'Transcript' ? canAsk : false;
  // There is only something worth emailing once the note is finished and has a summary.
  const canSendRecap = load.state === 'ready' && load.note.status === 'Ready' && !!summary;

  /**
   * The templates this person can write with, read EVERY time the picker opens.
   *
   * It used to read them once and keep that list for as long as the note screen stayed open
   * (`if (!templateOpen || templates.length > 0) return`), which on a phone is until you leave
   * the note -- and the tabs keep a screen alive while you go to Settings and come back. So
   * somebody who made a template and then opened this picker was shown the list from before
   * they made it, with no way to tell. The founder hit it on Android on 2026-12-19.
   *
   * The old list stays on screen while the new one is fetched, so the picker never flashes
   * empty, and a failed read leaves what was already there rather than wiping it.
   */
  useEffect(() => {
    if (!templateOpen) return;
    let alive = true;
    listTemplates()
      .then((list) => {
        if (alive) setTemplates(list);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [templateOpen]);

  /**
   * Names to offer, read when the rename panel is first opened. TWO SOURCES, AND THE SCREEN DOES
   * NOT DISTINGUISH THEM, because the person does not care where a name came from:
   *
   *   1. The people invited to this meeting, when it came from this person's own calendar.
   *      Read live and stored NEVER -- Gyan keeps no calendar content at all.
   *   2. The names this account has typed before, which are its own words and not calendar
   *      content, and which is the half that works for every note however it was made.
   *
   * The invited people come first, because on a note from a real meeting they are the likelier
   * answer. Either half failing leaves the other, and both failing leaves somebody typing a
   * name, which is what they would have done anyway.
   */
  useEffect(() => {
    if (renaming === undefined || !accountId || suggestions.length > 0) return;
    void (async () => {
      const [invited, used] = await Promise.all([
        calendarAttendeeNames(id).catch(() => [] as string[]),
        nameSuggestions(accountId).catch(() => [] as string[]),
      ]);
      const seen = new Set<string>();
      const merged: string[] = [];
      for (const name of [...invited, ...used]) {
        const key = name.trim().toLowerCase();
        if (key === '' || seen.has(key)) continue;
        seen.add(key);
        merged.push(name.trim());
      }
      setSuggestions(merged);
    })();
  }, [renaming, accountId, suggestions.length, id]);

  /**
   * Writes the note up again under another template.
   *
   * Two steps, both of which already existed: the template is saved on the note, then the
   * ordinary Regenerate path runs. There is no second code path and no second meeting counted --
   * `finish_summary` only counts a note whose counted_at is still null.
   */
  async function pickTemplate(template: SummaryTemplate) {
    setTemplateBusyId(template.id);
    try {
      await chooseNoteTemplate(id, template.id);
      await startSummary(id);
      setTemplateOpen(false);
      void refresh('quiet');
    } catch {
      setStartError(true);
      setTemplateOpen(false);
    } finally {
      setTemplateBusyId(undefined);
    }
  }

  async function nameSpeaker(label: string, name: string) {
    await saveSpeakerName(id, label, name);
    // Read back rather than patched in, so the screen shows what the database really holds.
    void refresh('quiet');
    if (accountId) nameSuggestions(accountId).then(setSuggestions).catch(() => undefined);
  }

  async function unnameSpeaker(label: string) {
    await clearSpeakerName(id, label);
    void refresh('quiet');
  }
  // Transcribe again needs a recording to listen to and a finished note to replace. Both
  // conditions are checked again in SQL; this only decides whether to show the control.
  const canRedo =
    load.state === 'ready' &&
    !isText &&
    (load.note.status === 'Ready' || load.note.status === 'Failed') &&
    canAsk;
  /** The language the words on this tab are already in. */
  const originalLanguage =
    tab === 'Summary'
      ? (summary?.language ?? 'en')
      : (load.state === 'ready' ? load.note.spoken_language : undefined);

  const tabTranslation = translated[tab];
  const showingTranslation = !!tabTranslation && !showOriginal[tab];

  /** Switches the whole app to a language: summaries and chat answers are written in it. */
  async function pickMyLanguage(code: string) {
    setPicker(undefined);
    const result = await setLanguage(code);
    if (result.error) setTranslateError(result.error);
  }

  /**
   * Translates the open tab into one language.
   * It looks in the database first, so a translation somebody already paid for appears at once and
   * costs nothing. Only when there is none saved does it ask the server to make one.
   */
  async function pickTranslation(code: string) {
    if (!id) return;
    const kind = KIND_FOR_TAB[tab];
    if (!kind) return;
    const language = baseCode(code);
    setPicker(undefined);
    setTranslateError(undefined);
    setTranslateNote(undefined);

    // Nothing to do when the words are already in that language.
    if (sameLanguage(language, originalLanguage)) {
      setTranslated((current) => ({ ...current, [tab]: undefined }));
      setTranslateNote(SAME_LANGUAGE_NOTE);
      return;
    }

    setTranslateBusy(language);
    try {
      const saved = await getSavedTranslation(id, kind, language);
      const content = saved ?? (await askServerToTranslate(id, kind, language));
      if (content) {
        setTranslated((current) => ({ ...current, [tab]: { language, content } }));
        setShowOriginal((current) => ({ ...current, [tab]: false }));
      }
    } catch {
      setTranslateError(TRANSLATE_MESSAGES.problem);
    }
    setTranslateBusy(undefined);
  }

  /** Asks the server function for a translation. Sets the error and gives back nothing if it fails. */
  async function askServerToTranslate(
    noteId: string,
    kind: TranslateKind,
    language: string,
  ): Promise<TranslationContent | undefined> {
    const result = await translate(noteId, kind, language);
    if (result.ok) return result.content;
    setTranslateError(result.message);
    return undefined;
  }

  /** Everything on this page that is not reading the note. */
  const moreItems: MenuItem[] = [
    {
      testID: 'note-template',
      title: summary?.template_name ? `Written as: ${summary.template_name}` : 'Write it as another kind of meeting',
      summary: canSendRecap
        ? 'A sales call, an interview or a standup is written up differently. Costs the same as a summary again.'
        : 'There is no summary yet to write again.',
      accessibilityLabel: 'Write this note up as another kind of meeting',
      enabled: canSendRecap,
      onPress: () => {
        setMoreOpen(false);
        setTemplateOpen(true);
      },
    },
    {
      testID: 'note-follow-up',
      title: 'Draft a follow-up email',
      summary: canSendRecap
        ? 'Gyan writes it from this note. Nothing is sent until you press Send.'
        : 'There is nothing to write a follow-up from yet.',
      accessibilityLabel: 'Draft a follow-up email from this note',
      enabled: canSendRecap,
      onPress: () => {
        setMoreOpen(false);
        setFollowUpOpen(true);
      },
    },
    {
      testID: 'note-language',
      title: `Your language: ${languageName(languageCode)}`,
      summary: 'Gyan writes summaries, to-dos and chat answers in this language.',
      accessibilityLabel: `Your language: ${languageName(languageCode)}`,
      enabled: true,
      onPress: () => {
        setMoreOpen(false);
        setPicker('mine');
      },
    },
    {
      testID: 'note-translate',
      title: `Translate this ${tab.toLowerCase()}`,
      summary: canTranslate
        ? 'Read it in another language, with the original a tap away.'
        : tab === 'Chat'
          ? 'Gyan already answers in your language, so there is nothing to translate.'
          : tab === 'Mind map'
            ? 'Gyan already writes the map in your language, so there is nothing to translate.'
            : 'There is nothing to translate yet.',
      accessibilityLabel: `Translate this ${tab.toLowerCase()}`,
      enabled: canTranslate,
      onPress: () => {
        setMoreOpen(false);
        setPicker('translate');
      },
    },
    {
      testID: 'note-share-link',
      title: 'Share a link',
      summary:
        sharingAllowed === false
          ? SHARE_MESSAGES.sharingOff
          : canSendRecap
            ? 'A view-only page for one note, with an expiry date you choose.'
            : SHARE_MESSAGES.notReady,
      accessibilityLabel: 'Share a view-only link to this note',
      enabled: canSendRecap && sharingAllowed !== false,
      onPress: () => {
        setMoreOpen(false);
        setShareOpen(true);
      },
    },
    {
      testID: 'note-export',
      title: 'Export',
      summary: canSendRecap
        ? 'A PDF, a Word document or Markdown, made on this device.'
        : EXPORT_MESSAGES.noSummary,
      accessibilityLabel: 'Export this note as a file',
      enabled: canSendRecap,
      onPress: () => {
        setMoreOpen(false);
        setExportOpen(true);
      },
    },
    {
      testID: 'note-post-channel',
      title: 'Post to a channel',
      summary: canSendRecap
        ? 'Put the summary into your Slack or Microsoft Teams channel.'
        : 'There is nothing to post until this note is finished and has a summary.',
      accessibilityLabel: 'Post this note to a Slack or Microsoft Teams channel',
      enabled: canSendRecap,
      onPress: () => {
        setMoreOpen(false);
        setChannelOpen(true);
      },
    },
    {
      testID: 'note-send-recap',
      title: 'Send a recap by email',
      summary: canSendRecap
        ? 'The summary and the to-dos, to people on this account.'
        : 'There is nothing to send until this note is finished and has a summary.',
      accessibilityLabel: 'Send a recap of this note by email',
      enabled: canSendRecap,
      onPress: () => {
        setMoreOpen(false);
        setRecapOpen(true);
      },
    },
  ];

  useEffect(() => {
    if (recap !== '1' || openedRecap.current || !canSendRecap) return;
    openedRecap.current = true;
    setRecapOpen(true);
  }, [recap, canSendRecap]);

  const translationBar = tabTranslation || translateBusy || translateError ? (
    <TranslationBar
      language={translateBusy ?? tabTranslation?.language ?? languageCode}
      busy={!!translateBusy}
      error={translateError}
      showing={showingTranslation}
      onToggle={() => setShowOriginal((current) => ({ ...current, [tab]: !current[tab] }))}
      onClear={() => {
        setTranslateError(undefined);
        setTranslated((current) => ({ ...current, [tab]: undefined }));
      }}
    />
  ) : null;

  return (
    <View style={{ flex: 1 }}>
      {/* The Chat tab does its own scrolling, so the page must not. Two scrolling things
          inside each other on a phone walks the question box off the bottom of the screen --
          and that is the likeliest place for this whole redesign to go wrong, so it is said
          out loud here rather than left to be discovered. */}
      <Screen
        testID="note-screen"
        scrollRef={pageRef}
        scroll={tab !== 'Chat' && tab !== 'Mind map'}
        onScroll={() => {
          // Ours, not theirs: ignore it and keep following.
          if (Date.now() < ourScrollUntil.current) return;
          if (following) setFollowing(false);
        }}
        style={tab === 'Chat' ? { flex: 1 } : undefined}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.three }}>
          <Pressable
            accessibilityRole="button"
            testID="note-back"
            accessibilityLabel="Back to Home"
            onPress={() => router.replace('/')}
            style={{ minHeight: MinTouchTarget, minWidth: MinTouchTarget, justifyContent: 'center' }}>
            <Body color="link">‹ Home</Body>
          </Pressable>
          {/* MORE SITS UP HERE, NOT UNDER THE TABS. It shared the tab row until 2026-12-14,
              and on a 390 point phone four tabs and a pill do not fit on one line -- so it
              wrapped, and a lone pill on the line below a tab bar reads as a fifth tab. It is
              not one. Nothing in that menu is a way of reading the note; they are things done
              TO the note, which is why they belong beside the back link and the help, with the
              other controls that are about the page rather than in it. It is also where the
              hand already is. */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
            {load.state === 'ready' ? (
              <Pill
                testID="note-more"
                label="More"
                accessibilityLabel="More things to do with this note"
                tone="quiet"
                onPress={() => setMoreOpen(true)}
              />
            ) : null}
            {/* The help follows the tab. The chat has its own entry -- what you can ask, what
                the little numbers are, how many questions a day -- and it used to be reached
                from a button inside the panel. The panel is gone, so the one "?" on the page
                answers the question you are actually looking at. */}
            {/* The Transcript tab gets its own entry since prompt 20, because that is where the
                player and the stars are and they are what somebody presses "?" about there. */}
            <HelpButton
              helpId={
                tab === 'Chat'
                  ? 'noteChat'
                  : tab === 'Mind map'
                    ? 'noteMindMap'
                    : tab === 'Transcript'
                      ? 'notePlayer'
                      : 'note'
              }
            />
          </View>
        </View>

        {load.state === 'loading' ? (
          <View style={{ gap: Spacing.three }} accessibilityLabel="Loading your note">
            <Skeleton width="60%" height={30} />
            {[0, 1, 2].map((i) => (
              <GlassPanel key={i}>
                <Skeleton width="30%" />
                <Skeleton width="90%" height={18} />
              </GlassPanel>
            ))}
          </View>
        ) : load.state === 'error' ? (
          <GlassPanel>
            <Body color="danger" accessibilityRole="alert">
              We could not load this note. Check your internet and try again.
            </Body>
            <Button label="Retry" variant="secondary" onPress={() => refresh()} />
          </GlassPanel>
        ) : load.state === 'missing' ? (
          <GlassPanel>
            <Heading level={3}>Note not found</Heading>
            <Body color="textSecondary">This note does not exist, or it belongs to another account.</Body>
            <Button label="Back to Home" variant="secondary" onPress={() => router.replace('/')} />
          </GlassPanel>
        ) : (
          <>
            {/* The title is this page's one large thing. A note is a document, and a
                document opens with its name. */}
            <View style={{ gap: Spacing.three }}>
              <Heading level={1} display>
                {noteTitle(load.note)}
              </Heading>
              <StatusBadge status={load.note.status} />
            </View>

            {/* Only while the bot is still in the call. Once the recording is Gyan's own this
                would be saying something that had stopped being true. A failed bot needs nothing
                here: its plain reason is already on the note, in the same place every other
                failure puts one. */}
            {bot && botLive ? (
              <BotLive
                bot={bot}
                platform={platformByKey(bot.platform, platforms)}
                stopping={stopping}
                message={stopMessage}
                onStop={stopTheBot}
              />
            ) : null}


            <View style={{ gap: Spacing.two }}>
              {/* ONE THING ON THIS LINE. It held four pills and two tabs once, then two tabs
                  and a pill; it is now the four ways of reading the note and nothing else, so
                  it is a tab bar rather than a row of controls that happens to contain some
                  tabs. More moved up to the header on 2026-12-14. */}
              <TabBar
                testIDPrefix="note-tab"
                tabs={TABS}
                selected={tab}
                onSelect={(next) => {
                  setTab(next);
                  setHighlightId(undefined);
                }}
              />
              {translateNote ? (
                <Body small color="textSecondary" accessibilityRole="alert">
                  {translateNote}
                </Body>
              ) : null}
            </View>

            {/* THE HIGHLIGHTS, AT THE TOP OF THE NOTE. A note opens on Summary, so the top of
                that tab is the top of the note -- and this way a note with no highlights, which
                is most of them, does not get a heading pushing its four tabs down the screen. */}
            {tab === 'Summary' ? (
              <HighlightList
                highlights={load.highlights}
                language={summary?.language ?? 'en'}
                busyId={highlightBusy}
                error={highlightError}
                onJump={(h) => {
                  jumpTo({ n: 0, segment_id: h.segmentId, start_ms: h.startMs, speaker_label: null });
                  if (hasAudio) {
                    setFollowing(true);
                    playerApi.current?.seekToMs(h.startMs);
                  }
                }}
                onEditNote={writeHighlightNote}
                onRemove={removeHighlight}
              />
            ) : null}

            {tab === 'Summary' ? (
              <SummaryTab
                note={load.note}
                summary={load.summary}
                items={load.items}
                onToggleItem={toggleItem}
                savingItemId={savingItemId}
                itemError={itemError}
                onStart={() => start('summary')}
                starting={starting}
                startError={startError}
                translation={showingTranslation ? (tabTranslation?.content as SummaryTranslation) : undefined}
                translationLanguage={tabTranslation?.language}
                translationBar={translationBar}
                hasTranscript={canAsk}
                speakerNames={speakerNames}
              />
            ) : tab === 'Transcript' ? (
              <TranscriptTab
                note={load.note}
                lines={load.lines}
                passages={load.passages}
                onStart={() => start('transcript')}
                starting={starting}
                startError={startError}
                highlightId={litId}
                onLineLayout={(lineId, y) => {
                  lineTops.current[lineId] = y;
                }}
                highlights={load.highlights}
                onToggleHighlight={toggleHighlight}
                highlightBusy={highlightBusy}
                highlightError={highlightError}
                speakerNames={speakerNames}
                onRenameSpeaker={(label) => setRenaming(label)}
                onSeekMs={
                  hasAudio
                    ? (ms) => {
                        // Tapping a line is a deliberate move to that moment, so following
                        // comes back on: the reader has just said where they want to be.
                        setFollowing(true);
                        playerApi.current?.seekToMs(ms);
                      }
                    : undefined
                }
                translation={showingTranslation ? (tabTranslation?.content as TranscriptTranslation) : undefined}
                translationLanguage={tabTranslation?.language}
                translationBar={translationBar}
                redo={
                  // Only a note with a recording and words to compare against. A pasted-text
                  // note has nothing to listen to, and a note still being worked on would have
                  // its own job pulled out from under it.
                  canRedo
                    ? {
                        open: () => setPicker('redo'),
                        language: redoLanguage,
                        confirm: redo,
                        cancel: () => setRedoLanguage(undefined),
                        busy: redoing,
                        failed: redoFailed,
                      }
                    : undefined
                }
              />
            ) : tab === 'Mind map' ? (
              !id ? null : (
                <MindMapTab
                  meetingId={id}
                  lines={load.lines}
                  language={baseCode(languageCode)}
                  canMap={canAsk}
                  isText={isText}
                  onJump={jumpToLine}
                />
              )
            ) : !canAsk || !id ? (
              <GlassPanel>
                <Heading level={3}>Nothing to ask about yet</Heading>
                <Body color="textSecondary">{isText ? NO_WORDS_MESSAGE : NO_TRANSCRIPT_MESSAGE}</Body>
              </GlassPanel>
            ) : (
              /* No border round it, for the reason Ask gives: the conversation is the whole of
                 this tab, and a box inside a tab inside a page is two frames too many. */
              <View style={{ flex: 1, minHeight: 320 }}>
                {/* Coming back to this tab reads the conversation from the database again,
                    which is where it lives -- so a refresh, a different device and a trip to
                    the Transcript and back all show the same thing. */}
                <ChatBody
                  testID="note-chat"
                  transport={chat}
                  blurb={CHAT_BLURB}
                  suggestions={SUGGESTED}
                  /* Names the box, rather than showing an example: the label above it came
                     off, so this is the only thing that says what it is. The examples are the
                     pills above, and those can be pressed. */
                  placeholder="Ask about this note"
                  active
                  onJump={jumpTo}
                />
              </View>
            )}

            {/* A BOT THAT DID NOT WORK IS NOT A DEAD END (prompt 15.5).
                UNDER the reason, not over it: somebody has to be told what went wrong before
                being offered a way round it. The first draft put this at the top of the page and
                the screenshot made the mistake obvious -- "You can still get a note of this
                meeting" read as an answer to a question nobody had been asked yet. */}
            {fromBot && load.note.status === 'Failed' ? (
              <WaysOn code={bot?.failureCode ?? null} testID="note-ways-on" />
            ) : null}
          </>
        )}
      </Screen>

      {/* HIGHLIGHTING PART OF A LINE, ON A COMPUTER ONLY.
          It is docked rather than floating beside the words for two reasons: a bar that follows
          a selection around has to be positioned in page coordinates, which React Native does
          not give you, and a bar in a fixed place is still there after the page has scrolled.
          On a phone this never appears at all, because React Native cannot read a selection --
          src/lib/text-selection.ts is the honest version of that, and the help says so. */}
      {CAN_SELECT_TEXT && selection && tab === 'Transcript' ? (
        <View
          style={{
            width: '100%',
            maxWidth: MaxContentWidth,
            alignSelf: 'center',
            paddingHorizontal: Spacing.three,
            paddingBottom: Spacing.two,
          }}>
          <Pressable
            testID="highlight-selection"
            accessibilityRole="button"
            accessibilityLabel="Highlight the words you chose"
            onPress={highlightSelection}
            style={{
              minHeight: MinTouchTarget,
              justifyContent: 'center',
              paddingHorizontal: Spacing.three,
              borderRadius: Radius.pill,
              borderWidth: 1,
              borderColor: Colors.brand,
              backgroundColor: Colors.backgroundElement,
            }}>
            <Body small color="link" weight="semibold" numberOfLines={1}>
              Highlight “{selection.text}”
            </Body>
          </Pressable>
        </View>
      ) : null}

      {/* THE PLAYER IS DOCKED, OUTSIDE THE PAGE'S OWN SCROLLING. See the comment at the top of
          audio-player.tsx for why. It is centred in the same 800 point column the page uses, so
          on a wide window it does not stretch the width of the screen. */}
      {load.state === 'ready' && hasAudio ? (
        <View style={{ width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center' }}>
          {!following && playingLineId && tab === 'Transcript' ? (
            <View style={{ alignItems: 'center', paddingBottom: Spacing.two }}>
              <Pressable
                testID="note-follow"
                accessibilityRole="button"
                accessibilityLabel="Follow the audio down the transcript again"
                onPress={() => {
                  setFollowing(true);
                  scrollToLine(playingLineId);
                }}
                style={{
                  minHeight: MinTouchTarget,
                  justifyContent: 'center',
                  paddingHorizontal: Spacing.three,
                  borderRadius: Radius.pill,
                  borderWidth: 1,
                  borderColor: Colors.glassBorder,
                  backgroundColor: Colors.backgroundElement,
                }}>
                <Body small color="link">
                  Follow the audio
                </Body>
              </Pressable>
            </View>
          ) : null}
          <AudioPlayer
            note={load.note}
            lines={load.lines}
            apiRef={playerApi}
            onCurrentLine={handleCurrentLine}
          />
        </View>
      ) : null}

      {id ? (
        <ChannelDialog
          visible={channelOpen}
          meetingId={id}
          onClose={() => setChannelOpen(false)}
        />
      ) : null}

      {id ? (
        <RecapDialog
          meetingId={id}
          visible={recapOpen}
          onClose={() => setRecapOpen(false)}
          noteLanguage={summary?.language ?? 'en'}
          onOpenSettings={() => router.push('/recap-emails')}
        />
      ) : null}

      {id ? (
        <ShareDialog
          meetingId={id}
          visible={shareOpen}
          onClose={() => setShareOpen(false)}
          sharingAllowed={sharingAllowed !== false}
        />
      ) : null}

      {id && exportNote ? (
        <ExportDialog
          meetingId={id}
          note={exportNote}
          visible={exportOpen}
          onClose={() => setExportOpen(false)}
        />
      ) : null}

      <ActionMenu
        visible={moreOpen}
        onClose={() => setMoreOpen(false)}
        title="More"
        testIDPrefix="note-more"
        items={moreItems}
      />

      <TemplatePicker
        title="Write it up as"
        hint="The same recording, written up a different way. This costs the same as writing the summary again."
        templates={templates}
        selectedId={summary?.template_id ?? null}
        visible={templateOpen}
        busyId={templateBusyId}
        busyLabel="Writing…"
        helpId="noteTemplate"
        onPick={(template) => void pickTemplate(template)}
        onClose={() => setTemplateOpen(false)}
      />

      <SpeakerPanel
        visible={renaming !== undefined}
        label={renaming ?? 'Speaker'}
        currentName={renaming ? (speakerNames[renaming] ?? null) : null}
        suggestions={suggestions.filter((one) => one !== (renaming ? speakerNames[renaming] : undefined))}
        onSave={(name) => nameSpeaker(renaming ?? '', name)}
        onClear={() => unnameSpeaker(renaming ?? '')}
        onClose={() => setRenaming(undefined)}
      />

      <FollowUpDialog meetingId={id} visible={followUpOpen} onClose={() => setFollowUpOpen(false)} />

      <LanguagePicker
        title="Your language"
        hint="Gyan writes your summaries, your to-dos and its chat answers in this language."
        selected={languageCode}
        visible={picker === 'mine'}
        onPick={pickMyLanguage}
        onClose={() => setPicker(undefined)}
        helpId="translation"
      />
      <LanguagePicker
        title={`Translate this ${tab.toLowerCase()}`}
        hint="Pick a language. Gyan keeps the names, numbers and times exactly as they are."
        selected={tabTranslation?.language ?? ''}
        visible={picker === 'translate'}
        onPick={pickTranslation}
        onClose={() => setPicker(undefined)}
        busyCode={translateBusy}
        helpId="translation"
      />
      <LanguagePicker
        title="What language was spoken?"
        hint="Gyan listens to the recording again and writes it down in this language."
        selected={load.state === 'ready' ? (load.note.spoken_language ?? '') : ''}
        visible={picker === 'redo'}
        onPick={(code) => {
          setPicker(undefined);
          setRedoFailed(false);
          setRedoLanguage(baseCode(code));
        }}
        onClose={() => setPicker(undefined)}
        /* `transcript` was the id here and NO SUCH ENTRY HAS EVER EXISTED, so this picker has
           had no help button at all since it was built. HelpButton draws nothing for an id it
           does not know, which is why nobody noticed. */
        helpId="notePlayer"
      />
    </View>
  );
}

/**
 * One of the small round-ended buttons next to the tabs.
 *
 * `tone` is information, not decoration. Translate and Ask DO something to the note, so they are
 * outlined in brand blue. Language only shows what you are set to and lets you change it, so it is
 * quiet: three identical buttons would say these are three of the same thing, and they are not.
 */
function Pill({
  label,
  accessibilityLabel,
  onPress,
  enabled = true,
  tone = 'action',
  testID,
}: {
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
  enabled?: boolean;
  tone?: 'action' | 'quiet';
  testID?: string;
}) {
  const quiet = tone === 'quiet';
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !enabled }}
      disabled={!enabled}
      onPress={onPress}
      style={{
        minHeight: MinTouchTarget,
        justifyContent: 'center',
        paddingHorizontal: Spacing.three,
        borderRadius: Radius.pill,
        borderWidth: 1,
        borderColor: !enabled || quiet ? Colors.glassBorder : Colors.brand,
        backgroundColor: quiet ? 'transparent' : Colors.glass,
        opacity: enabled ? 1 : 0.5,
      }}>
      <Body color={quiet ? 'textSecondary' : 'link'} weight={quiet ? 'regular' : 'semibold'}>
        {label}
      </Body>
    </Pressable>
  );
}

function TranscriptTab({
  note,
  lines,
  passages,
  onStart,
  starting,
  startError,
  highlightId,
  onLineLayout,
  onSeekMs,
  highlights,
  onToggleHighlight,
  highlightBusy,
  highlightError,
  translation,
  translationLanguage,
  translationBar,
  redo,
  speakerNames,
  onRenameSpeaker,
}: {
  note: NoteDetail;
  lines: TranscriptLine[];
  passages: Passage[];
  /** The real names somebody has given the speakers on this note. */
  speakerNames: SpeakerNames;
  /** Opens the panel that names one speaker. Left out when nothing can be renamed. */
  onRenameSpeaker?: (label: string) => void;
  onStart: () => void;
  starting: boolean;
  startError: boolean;
  /** The line a passage number pointed at. It gets a blue border and a brighter fill. */
  highlightId?: string;
  onLineLayout?: (lineId: string, y: number) => void;
  /**
   * Play the recording from a line. Undefined when there is nothing to play, and then a line
   * is not a control at all -- a button that does nothing is worse than no button.
   */
  onSeekMs?: (ms: number) => void;
  /** Everything already marked on this note, so each line knows whether its star is on. */
  highlights?: Highlight[];
  /** The star. Marks the whole line, or takes the mark off again. */
  onToggleHighlight?: (lineId: string, text: string) => void;
  highlightBusy?: string;
  highlightError?: string;
  /** The translated lines, when a translation is on screen instead of the spoken words. */
  translation?: TranscriptTranslation;
  translationLanguage?: string;
  /** Goes above the lines: the "Translated by AI" label and the Show original button. */
  translationBar?: React.ReactNode;
  /**
   * Transcribe again. Undefined when there is nothing to do it to: a pasted-text note has no
   * recording, and a note still being worked on would have its own job pulled out from under it.
   */
  redo?: {
    open: () => void;
    /** The language chosen and waiting to be confirmed. Undefined means nothing is pending. */
    language?: string;
    confirm: () => void;
    cancel: () => void;
    busy: boolean;
    failed: boolean;
  };
}) {
  const hasWords = lines.length > 0 || passages.length > 0;
  // A note that failed while writing its summary still has its words. Keep showing them, and
  // point to the Summary tab, where the Retry summary button is.
  const failedWithTranscript = note.status === 'Failed' && hasWords;

  if (note.status === 'Failed' && !failedWithTranscript) {
    return (
      <GlassPanel style={{ borderColor: Colors.dangerBorder }}>
        <Heading level={3}>This note did not work</Heading>
        <Body color="danger" accessibilityRole="alert">
          {note.error_message ?? 'Something went wrong while making the transcript.'}
        </Body>
        <Body small color="textSecondary">
          This note did not use up one of your meetings.
        </Body>
        {startError ? (
          <Body small color="danger" accessibilityRole="alert">
            We could not start it again. Check your internet and try again.
          </Body>
        ) : null}
        <Button label="Retry" variant="secondary" loading={starting} onPress={onStart} />
      </GlassPanel>
    );
  }

  if (note.status !== 'Ready' && !failedWithTranscript) {
    const text =
      note.status === 'Uploading'
        ? 'Your file is still on its way.'
        : note.status === 'Getting the recording'
          ? 'Your call has ended. Gyan is collecting the recording, then it writes down the talking.'
          : note.status === 'Queued'
            ? 'Your note is waiting for its turn.'
            : note.status === 'Summarizing'
              ? 'The words are being read for the summary.'
              : 'Gyan is turning the talking into text. This usually takes a minute or two.';
    return (
      <GlassPanel accessibilityLabel={`Transcript is not ready. Status: ${note.status}`}>
        <Heading level={3}>No transcript yet</Heading>
        <Body color="textSecondary">{text} This page updates by itself.</Body>
        {note.status === 'Queued' ? (
          <>
            {startError ? (
              <Body small color="danger" accessibilityRole="alert">
                We could not start it. Check your internet and try again.
              </Body>
            ) : null}
            <Button label="Start now" variant="secondary" loading={starting} onPress={onStart} />
          </>
        ) : null}
      </GlassPanel>
    );
  }

  if (!hasWords) {
    return (
      <GlassPanel>
        <Heading level={3}>{note.source === 'text' ? 'No words' : 'No transcript'}</Heading>
        <Body color="textSecondary">
          {note.source === 'text' ? 'This note has no words in it.' : 'This note has no transcript lines.'}
        </Body>
      </GlassPanel>
    );
  }

  // Which lines are already marked, and the id of each mark, so a star knows its own state
  // without walking the list once per line.
  const marked = new Map<string, string>();
  for (const h of highlights ?? []) marked.set(h.segmentId, h.id);

  // A translated line keeps its own speaker and its own time. Only the words change, and they
  // line up by position: the first translated line belongs to the first spoken line.
  const language = translation ? (translationLanguage ?? 'en') : 'en';
  const wordsFor = (index: number, original: string) => translation?.lines[index] ?? original;

  /**
   * Everybody who speaks on this note, in the order they first speak.
   *
   * The naming control is HERE and not on each line, which was the first thing tried. A line is
   * already one big button that plays the recording from that moment, and a control inside a
   * control "is announced as one thing and reached as neither" -- the comment four hundred lines
   * below this one, written when the star was added in prompt 20 and still true. A row at the top
   * is also simply better: everybody is named from one place instead of hunting for the line
   * where somebody first spoke.
   */
  const speakers: string[] = [];
  for (const line of lines) {
    const label = line.speaker_label;
    if (label && !speakers.includes(label)) speakers.push(label);
  }

  return (
    <View style={{ gap: Spacing.three }}>
      {translationBar}

      {onRenameSpeaker && speakers.length > 0 ? (
        <View style={{ gap: Spacing.two }} testID="transcript-speakers">
          <Body
            small
            color="textSecondary"
            weight="medium"
            style={{ letterSpacing: 1, textTransform: 'uppercase' }}>
            Who is speaking
          </Body>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two }}>
            {speakers.map((label) => {
              const named = speakerNames[label];
              return (
                <Pressable
                  key={label}
                  testID={`speaker-rename-${label}`}
                  accessibilityRole="button"
                  accessibilityLabel={
                    named ? `${label} is ${named}. Change the name.` : `Give ${label} a real name`
                  }
                  onPress={() => onRenameSpeaker(label)}
                  style={({ pressed }) => ({
                    minHeight: MinTouchTarget,
                    justifyContent: 'center',
                    paddingHorizontal: Spacing.three,
                    borderRadius: Radius.pill,
                    borderWidth: 1,
                    // A named speaker is outlined in brand blue, so it is obvious at a glance
                    // which ones are still waiting for a name.
                    borderColor: named ? Colors.brand : Colors.glassBorder,
                    backgroundColor: pressed ? Colors.backgroundSelected : 'transparent',
                  })}>
                  <Body small color={named ? 'link' : 'textSecondary'} weight={named ? 'semibold' : 'regular'}>
                    {named ? `${named} (${label})` : `Name ${label}`}
                  </Body>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}
      {failedWithTranscript ? (
        <GlassPanel style={{ borderColor: Colors.dangerBorder }}>
          <Body color="danger" accessibilityRole="alert">
            {note.error_message ?? 'Something went wrong while writing the summary.'}
          </Body>
          <Body small color="textSecondary">
            Your transcript is safe and is below. Open the Summary tab to try the summary again.
          </Body>
        </GlassPanel>
      ) : null}
      {note.spoken_language ? (
        <Body small color="textSecondary">
          {/* A name, not a code. Nobody should have to know that `ml` is Malayalam. */}
          Spoken language: {languageName(note.spoken_language)}
        </Body>
      ) : null}
      <View>
        {passages.map((p, i) => (
          <TranscriptLine
            key={p.id}
            id={p.id}
            speaker={`Paragraph ${i + 1}`}
            lit={p.id === highlightId}
            last={i === passages.length - 1}
            onLineLayout={onLineLayout}
            language={language}
            words={wordsFor(i, p.text)}
            spoken={`Paragraph ${i + 1}. ${wordsFor(i, p.text)}`}
            /* A pasted note has no times, so there is nothing to play and no `onSeek` -- but it
               can still be marked. Its paragraph ids are `p1`, `p2`, which is why
               `highlights.segment_id` is text rather than a reference to a transcript row. */
            onHighlight={onToggleHighlight ? () => onToggleHighlight(p.id, p.text) : undefined}
            highlighted={marked.has(p.id)}
            highlightBusy={isHighlightBusy(highlightBusy, p.id, marked)}
          />
        ))}
        {lines.map((l, i) => (
          <TranscriptLine
            key={l.id}
            id={l.id}
            speaker={speakerName(l.speaker_label, speakerNames)}
            time={formatTime(l.start_ms)}
            lit={l.id === highlightId}
            last={i === lines.length - 1}
            onLineLayout={onLineLayout}
            language={language}
            words={wordsFor(i, l.text)}
            spoken={`${speakerName(l.speaker_label, speakerNames)}, ${formatTime(l.start_ms)}. ${wordsFor(i, l.text)}`}
            onSeek={onSeekMs ? () => onSeekMs(l.start_ms) : undefined}
            /* THE STAR MARKS WHAT WAS SAID, NEVER A TRANSLATION OF IT. `l.text` and not
               `wordsFor(i, ...)`: a highlight is a quote from the transcript, the database
               checks it against the spoken line, and a translated quote would both fail that
               check and put words into somebody's mouth in a language they were not speaking. */
            onHighlight={onToggleHighlight ? () => onToggleHighlight(l.id, l.text) : undefined}
            highlighted={marked.has(l.id)}
            highlightBusy={isHighlightBusy(highlightBusy, l.id, marked)}
          />
        ))}
      </View>

      {highlightError ? (
        <Body small color="danger" accessibilityRole="alert">
          {highlightError}
        </Body>
      ) : null}

      {redo ? (
        <View style={{ gap: Spacing.two }}>
          <Body small color="textSecondary">
            Wrong language? Gyan works out what was spoken by itself, and it cannot always tell.
          </Body>
          <View style={{ flexDirection: 'row', gap: Spacing.two, flexWrap: 'wrap' }}>
            <Button
              testID="transcript-redo"
              label="Transcribe again as…"
              variant="secondary"
              onPress={redo.open}
            />
          </View>
          {redo.language ? (
            <GlassPanel accessibilityLabel={`Transcribe this again in ${languageName(redo.language)}?`}>
              <Heading level={3}>Transcribe this again in {languageName(redo.language)}?</Heading>
              <Body color="textSecondary">
                This listens to the recording again, so it costs money. The transcript, the summary
                and the action items you have now will be replaced, and any translations of this
                note will be thrown away. Your chat questions are kept.
              </Body>
              <View style={{ flexDirection: 'row', gap: Spacing.two, flexWrap: 'wrap' }}>
                <Button
                  testID="transcript-redo-confirm"
                  label={`Yes, listen again in ${languageName(redo.language)}`}
                  variant="secondary"
                  loading={redo.busy}
                  onPress={redo.confirm}
                />
                <Button label="Cancel" variant="secondary" onPress={redo.cancel} />
              </View>
            </GlassPanel>
          ) : null}
          {redo.failed ? (
            <Body small color="danger" accessibilityRole="alert">
              We could not start that. Check your internet and try again.
            </Body>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/**
 * One line of a transcript: who spoke, when, and what they said.
 *
 * Every line used to be its own glass card, so a three minute conversation was forty
 * identical boxes. A transcript is a script, so it is set like one now: a hairline between
 * lines, and the speaker's name small, spaced and in capitals above the words. That last
 * detail is in `docs/design/sleek/brief.txt` and had never been built.
 *
 * THE CAPITALS ARE `textTransform`, never a changed string. `getByText('Speaker 1')` and the
 * line a screen reader reads out both get the real words.
 */
function TranscriptLine({
  id,
  speaker,
  time,
  words,
  spoken,
  language,
  lit,
  last,
  onLineLayout,
  onSeek,
  onHighlight,
  highlighted,
  highlightBusy,
}: {
  id: string;
  speaker: string;
  time?: string;
  words: string;
  /** What a screen reader reads, in the order somebody would say it. */
  spoken: string;
  language: string;
  lit: boolean;
  last: boolean;
  onLineLayout?: (lineId: string, y: number) => void;
  /** Plays the recording from this line. Undefined when there is no recording. */
  onSeek?: () => void;
  /** Marks this line, or takes the mark off. Undefined on a note that cannot be marked. */
  onHighlight?: () => void;
  highlighted?: boolean;
  highlightBusy?: boolean;
}) {
  // A line with a recording behind it is a button; one without is text. The whole line is the
  // target rather than the little time on it, because on a phone a timestamp is about eight
  // points tall and nobody is hitting that.
  const Line = onSeek ? Pressable : View;
  return (
    <View
      onLayout={(e) => onLineLayout?.(id, e.nativeEvent.layout.y)}
      /* `transcript-line-<id>` sits on the OUTER view, because on the web that is how dragging
         across words works out which line it is in -- react-native-web renders testID as
         data-testid and src/lib/text-selection.web.ts walks up to the nearest one. It is on
         every line, with or without a recording, so selecting works on a note nobody can play. */
      testID={`transcript-line-${id}`}
      style={{
        flexDirection: 'row',
        overflow: 'hidden',
        borderRadius: lit ? Radius.panel : 0,
        backgroundColor: lit ? Colors.backgroundSelected : 'transparent',
        marginVertical: lit ? Spacing.two : 0,
        ...(lit || last ? {} : { borderBottomWidth: 1, borderBottomColor: Colors.glassBorder }),
      }}>
      {/* The blue edge marks the line a passage number pointed at, and nothing else does. */}
      <View style={{ width: 3, backgroundColor: lit ? Colors.brand : 'transparent' }} />
      {/* The words are the button that plays from here; the star is NOT inside it, because a
          control inside a control is announced as one thing and reached as neither. */}
      <Line
        {...(onSeek ? { accessibilityRole: 'button' as const, onPress: onSeek } : {})}
        accessibilityLabel={`${spoken}${lit ? '. Highlighted' : ''}${onSeek ? '. Play from here' : ''}`}
        style={{ flex: 1, gap: Spacing.one, paddingVertical: Spacing.three, paddingLeft: Spacing.two }}>
        <View style={{ flexDirection: 'row', gap: Spacing.three, alignItems: 'baseline' }}>
          <Body
            small
            color="textSecondary"
            weight="medium"
            style={{ letterSpacing: 1, textTransform: 'uppercase' }}>
            {speaker}
          </Body>
          {time ? (
            <Body small color="textSecondary">
              {time}
            </Body>
          ) : null}
        </View>
        <ScriptText language={language}>{words}</ScriptText>
      </Line>
      {onHighlight ? (
        <View style={{ justifyContent: 'center' }}>
          <HighlightStar
            testID={`transcript-star-${id}`}
            on={!!highlighted}
            busy={highlightBusy}
            onPress={onHighlight}
          />
        </View>
      ) : null}
    </View>
  );
}
