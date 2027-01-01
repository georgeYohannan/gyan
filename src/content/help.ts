/**
 * ALL help text lives in this one file. Change the words here. No other file needs to change.
 *
 * Each entry has:
 *  - id: a short name the screen uses to find its help
 *  - title: the heading of the help panel
 *  - sentences: 2 to 4 short, plain sentences
 *  - lists: optional short lists under the sentences (for example, what each status means)
 *  - images: one or more screenshots (use fake data only) with a short description for screen readers
 *  - builderOnly: true shows a "For builders only" label
 */
import type { ImageSource } from 'expo-image';

export type HelpImage = { source: ImageSource | number; alt: string };

export type HelpList = { heading: string; items: string[] };

export type HelpEntry = {
  id: string;
  title: string;
  sentences: string[];
  lists?: HelpList[];
  images: HelpImage[];
  builderOnly?: boolean;
};

export const HELP: Record<string, HelpEntry> = {
  design: {
    id: 'design',
    title: 'The design page',
    builderOnly: true,
    sentences: [
      'This page shows every building block of the Gyan look in one place.',
      'Each block appears as normal, pressed, off, loading, and with an error.',
      'Use it to check that new screens match before you ship them.',
    ],
    images: [
      {
        // Metro needs require() for local images.
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/design-390.png'),
        alt: 'The builders-only Design page on a phone, headed Design. A Text panel shows a Schibsted Grotesk heading and IBM Plex Sans body text, then a Buttons panel shows the primary, secondary and record buttons in their normal, pressed, off and loading states.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/design-1280.png'),
        alt: 'The same Design page on a wide web window, with the navigation as a sidebar down the left and the panels laid out wider.',
      },
    ],
  },
  home: {
    id: 'home',
    title: 'Home',
    sentences: [
      'Home shows your 10 newest notes. Show more adds 20 more at a time.',
      'Tap New note to add a conversation. It is also in the bar along the bottom.',
      'Search looks inside the title, the summary and every word that was said.',
      'A note only stands out when it needs something from you.',
    ],
    lists: [
      {
        heading: 'Finding a note',
        items: [
          'Type in the search box. Gyan waits until you stop typing, then looks.',
          'Each result shows the words it found and says where it found them.',
          'If the words came from something somebody said, tapping the note opens it at that moment.',
          'See every matching line opens a list of the lines themselves, not the notes.',
          'Searching knows English word endings, so "meeting" also finds "meetings".',
          'In other languages it finds the word exactly as you type it. Japanese, Chinese and Korean are the weak spot: a whole phrase works, a single word inside one often does not.',
        ],
      },
      {
        heading: 'Narrowing the list',
        items: [
          'Filters lets you pick when, what state, where it came from, and whether anything is still to do.',
          'Filters work together, and with whatever you have searched for.',
          'The number of notes found is shown above the list.',
          'Each filter you have on appears as a pill you can tap to take off. Clear filters takes off all of them.',
          'Today and This month are counted where you are. The monthly meeting count is kept in UTC time, so around the 1st the two can differ by a few hours.',
        ],
      },
      {
        heading: 'What a colour on a note means',
        items: [
          'An orange edge down the left: this note still has something to do.',
          'A thin blue line underneath: Gyan is still working on it.',
          'A red card: it did not work. The message on it says why.',
          'No colour at all: it is finished and nothing is owed.',
        ],
      },
      {
        heading: 'Sharing or deleting one note',
        items: [
          'Tap the three dots on the right of a note.',
          'On a phone you can also swipe the note to the left.',
          'Share sends a recap email. There is no share link yet.',
          'Delete asks you first, names the note, and lists what will go.',
          'A note somebody else made cannot be deleted, and the menu says so.',
        ],
      },
      {
        heading: 'Deleting several notes at once',
        items: [
          'Tap Select, tap the notes you want, then tap Delete.',
          'One box asks you first, and lists what will go.',
          'Deleting also removes the recordings and files.',
          'It does not give you the meetings back this month.',
          'You can delete a note you made. If you own the account you can delete any of them. A note somebody else made cannot be ticked.',
        ],
      },
      {
        heading: 'What each status means',
        items: [
          'Uploading: your file is on its way.',
          'Queued: your note is waiting for its turn.',
          'Transcribing: Gyan is turning the talking into text.',
          'Summarizing: Gyan is reading the note and writing the summary and the to-do list. If it stays here a long time, a button appears to start it again.',
          'Ready: your note is done.',
          'Failed: something went wrong. A message tells you what.',
        ],
      },
      {
        heading: 'What the monthly limit means',
        items: [
          'Your plan lets you finish a set number of meetings each month.',
          'A meeting counts only when it is Ready.',
          'Pasted text never counts. Failed notes never count.',
          'Home says nothing about this until your last meeting of the month. The whole count is on the New note screen, and in Settings under Plan and usage.',
          'When you have used them all, uploads wait until the 1st of next month.',
        ],
      },
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/home-notes-390.png'),
        alt: 'Home on a phone, headed Your notes, with a glowing blue New note button under it, then a search box, then a row of pill buttons reading All, Needs you, Working and Ready with All outlined in blue because nothing is narrowed yet, and a Filters pill below them. Then a line saying 6 notes with Select on the right. The notes are grouped under Today, Yesterday and December. Today’s note gives the time, 6:52 pm, where the older ones give the date. Weekly team call has an orange edge down its left, a green Ready label, and says Still has something to do. Customer call: Northwind has a blue Transcribing label and a thin blue line underneath. Design review sits in a red card saying We could not read this audio file. Hiring catch-up says Recording underneath, which is where it came from. Every note has three dots on its right. A bar along the bottom holds Home, Search, New note, Ask and Settings.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/home-empty-390.png'),
        alt: 'Home on a phone with no notes yet, headed Your notes. A glowing blue New note button sits above one panel that says No notes yet and asks you to add your first conversation by uploading a file or pasting some text.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/home-notes-1280.png'),
        alt: 'The same Home screen on a wide web window. The navigation is a sidebar down the left, under the Gyan name, holding Home, Search, New note, Ask and Settings, and the New note button is the width of its words rather than the whole page.',
      },
    ],
  },
  search: {
    id: 'search',
    title: 'Search',
    sentences: [
      'Search looks through every note you can see, in one of two ways.',
      'Words finds the lines that hold the words you type.',
      'Meaning finds the parts of your notes that are about what you type, even in different words.',
      'Tapping any result opens that note at that moment.',
    ],
    lists: [
      {
        heading: 'Which one to use',
        items: [
          'Words, when you remember something that was said. It finds that phrase and nothing else.',
          'Meaning, when you remember what a conversation was about but not how anybody put it.',
          'Searching for "cost" by meaning reaches a meeting that only ever said "pricing".',
          'Meaning also finds exact words, so a name or a number is never missed.',
          'Each result shows the note, the date, the moment, and the words themselves.',
        ],
      },
      {
        heading: 'Narrowing it down',
        items: [
          'Filters works on both: when it happened, what state the note is in, where it came from, and whether it still has something to do.',
          'Each filter you turn on gets a chip. Tap the chip to take that one off.',
          'Clear filters puts everything back, including the words in the box.',
          'The web address keeps your search, your filters and which of the two you were using, so a link opens the same thing.',
        ],
      },
      {
        heading: 'What it cannot do',
        items: [
          'Searching by meaning only reaches notes Gyan has read through and indexed.',
          'A note made in the last few minutes may not be ready yet. Words still finds it straight away.',
          'A note still being transcribed has no words to find at all, either way.',
          'You only ever see parts of your own account\u2019s notes.',
        ],
      },
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/search-390.png'),
        alt: 'The Search screen on a phone, headed Search, with Words and Meaning as two tabs and Words underlined in blue. Sign up is typed in the box, then the same row of pill buttons Home has — All, Needs you, Working, Ready, with All outlined — then Filters and a blue Clear filters link, and a line says 2 lines in 1 note. Each result is a flat row with a hairline under it: the note title on the left, the date on the right, the speaker name in small spaced capitals, the line they said with the searched words picked out in blue, and a pill holding the moment it was said.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/search-meaning-390.png'),
        alt: 'The same screen on a phone with Meaning underlined instead, and the question what did we agree about cost typed in the box, above the same row of pills — All, Needs you, Working, Ready — with Filters and Clear filters under them. A line says 1 passage in 1 note, and the result is from Weekly team call on Nov 18, reading Speaker 2: It still feels slow on my phone when I tap Sign up \u2014 a passage holding none of the words that were typed.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/search-1280.png'),
        alt: 'The same Search screen on a wide web window, with the sidebar down the left and the results laid out wider.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/search-meaning-1280.png'),
        alt: 'Searching by meaning on a wide web window, with the row of pills — All, Needs you, Working, Ready — then Filters and a Clear filters link under the box, and the matching passage below them.',
      },
    ],
  },
  ask: {
    id: 'ask',
    title: 'Asking across all your notes',
    sentences: [
      'Ask one question and Gyan answers it from several of your notes at once.',
      'It reads only what was said in them. It never makes anything up and never looks anything up elsewhere.',
      'Every answer names the notes it used, and the small numbers take you to the exact line.',
      'To ask about one note on its own, open it and choose Chat.',
    ],
    lists: [
      {
        heading: 'What you can ask',
        items: [
          'What did I promise to do?',
          'What is still open across my notes?',
          'What has been decided about pricing?',
          'Anything else in your own words, like "What did Priya say about the launch?".',
          'The first time you open Ask, 3 questions are offered. Tap one to try it.',
        ],
      },
      {
        heading: 'How Gyan chooses what to read',
        items: [
          'It finds the parts of your notes that are about your question, and the parts that hold its words, and uses both.',
          'So asking about "cost" does reach a meeting that only ever said "pricing".',
          'It reads passages from wherever they are, rather than whole notes, so one answer can draw on more of your notes at once.',
          'A note Gyan has not read through yet is found by its words only, which still works.',
          'A note needs its words first, so a note still being written is not read at all.',
        ],
      },
      {
        heading: 'What the little numbers mean',
        items: [
          'A small number in an answer is the part of a note that answer came from.',
          'Tap it. That note opens, on the Transcript tab, with the line outlined in blue.',
          'The number says which note it goes to, so a screen reader reads "Go to Weekly team call at 1:05".',
          'On a recording it points at a spoken line. On a pasted note it points at a paragraph.',
        ],
      },
      {
        heading: 'If it says it could not find something',
        items: [
          'Gyan says "I could not find that in your notes" when no note has the answer.',
          'That is on purpose. It would rather say nothing than make something up.',
          'Try asking about it another way, or name the person or project you have in mind.',
          'A note needs its words before it can be asked about, so a note still being written is not read.',
        ],
      },
      {
        heading: 'Questions, and where this chat is kept',
        items: [
          'Asking here uses the same daily questions as the chat inside a note. There is one allowance, not two.',
          'When only a few are left, it quietly tells you how many. They come back the next day.',
          'If an answer goes wrong, Retry does not use up another question.',
          'This conversation is saved and separate from every note chat, and only you can see it.',
        ],
      },
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/ask-390.png'),
        alt: 'The Ask screen on a phone, headed Ask with the line One question, answered from your notes. The conversation fills the screen with nothing boxed around it. Your question sits in a grey bubble on the right reading "What did I promise to do?", and under it, as plain page text across the full width, Gyan answers that in Weekly team call you promised to ship the sign up screen on Friday, with a small round number 2, and that in Pricing chat you agreed to send the new numbers, with a small round number 5. A hairline runs across the screen above a question box reading Ask across your notes with a Send button beside it on the same line, above the navigation bar with Ask underlined in blue.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/ask-empty-390.png'),
        alt: 'A new Ask screen on a phone. It says Ask one question and Gyan reads your notes to answer it, that it answers only from what was said in them, and that every answer says which note it came from. Three questions are offered as buttons above the question box: What did I promise to do?, What is still open across my notes?, and What has been decided about pricing?',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/ask-1280.png'),
        alt: 'The same Ask conversation on a wide web window, with the navigation as a sidebar down the left and Ask marked with a blue line. The answer fits on two lines, each ending with its small round number before the full stop.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/ask-empty-1280.png'),
        alt: 'A new Ask screen on a wide web window, with the same three suggested questions sitting as pills above the question box.',
      },
    ],
  },
  newNote: {
    id: 'newNote',
    title: 'New note',
    sentences: [
      'Pick how you want to add your conversation.',
      'Record, Upload, Paste text and Record meeting all work now. Meeting link works once it has been switched on for your account.',
      'Record meeting only works in Chrome or Edge on a computer. It is not shown on a phone.',
      'Your files are private. Only people on your account can see them.',
    ],
    lists: [
      {
        heading: 'Files that work',
        items: [
          'Audio: MP3, M4A, WAV.',
          'Video: MP4, MOV. Gyan takes the sound out of the video first, so the file is much smaller.',
          'Text: TXT or MD files.',
        ],
      },
      {
        heading: 'How big can a file be?',
        items: [
          'Up to 50 MB.',
          'On the web, videos are shrunk to just the sound before they upload.',
          'On phones, a video bigger than 50 MB is too big for now.',
        ],
      },
      {
        heading: 'The five ways in',
        items: [
          'Record: the people in the room with you, on this phone or computer.',
          'Record meeting: a call open in another tab of this browser. No bot joins it.',
          'Upload: a file you already have.',
          'Paste text: a transcript or your own notes. Never counts toward your monthly limit.',
          'Meeting link: sends a bot into a Zoom, Meet or Teams call.',
        ],
      },
      {
        heading: 'If an upload fails',
        items: ['You will see a message and a Retry button. Tap Retry to try again.'],
      },
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/new-note-390.png'),
        alt: 'The New note screen on a phone. Under the title, a heading asks How do you want to add it? with a line under it, then 5 choices, all of them ready to tap. Record comes first and says it records the people in the room with you, on this device. Record meeting says it records a call in this browser and that no bot joins. Then Upload, Paste text and Meeting link. Below them: a quiet line saying Meeting bot: not included on this plan, then Meetings used this month, 2 of 5, a meter of five blocks with two filled, the second one burnt orange, and the words Free plan.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/new-note-1280.png'),
        alt: 'The same New note screen on a wide web window, with the navigation as a sidebar on the left, the same 5 choices with Record first, a line saying Meeting bot: not included on this plan, and the same meter.',
      },
    ],
  },
  record: {
    id: 'record',
    title: 'Record',
    sentences: [
      'Gyan records the people in the room with you, using this phone or computer\u2019s own microphone.',
      'Tell everyone in the room before you start. Some US states need everyone to agree, not just you.',
      'On a phone it keeps recording when you lock the screen or switch apps.',
      'The recording is kept on your phone until Gyan has it, so a bad connection cannot lose it.',
    ],
    lists: [
      {
        heading: 'How to record',
        items: [
          'Tap New note, then Record.',
          'The first time, read the four lines and tick the box. Gyan only asks once.',
          'Give the note a title if you want one. You can change it later.',
          'Tap Record. Tell the room, and put the phone where it can hear everybody.',
          'Pause and Resume if you need a break. A pause does not count towards your length limit.',
          'Tap Stop recording when you are done.',
        ],
      },
      {
        heading: 'How long can a recording be?',
        items: [
          'As long as your plan allows for one note. The Free plan allows 60 minutes, and the Record screen says your own number before you start.',
          'Gyan warns you five minutes before the limit, then stops and writes up what it has.',
          'A recording that reaches the limit is not a failure. You keep everything up to that point.',
        ],
      },
      {
        heading: 'Locking the screen',
        items: [
          'On a phone, recording carries on when the screen locks or you open another app.',
          'Android shows a notice saying Recording audio, with a stop button. You cannot swipe it away while Gyan is recording, which is on purpose.',
          'iPhone shows an orange dot at the top of the screen while the microphone is on.',
          'In a browser, keep the tab open. Closing it stops the recording.',
        ],
      },
      {
        heading: 'If something interrupts it',
        items: [
          'A phone call stops the recording. Everything up to that point is safe and is written up.',
          'If the connection drops while it is sending, Gyan keeps trying by itself.',
          'If you close Gyan before it finishes sending, open Home and press Finish it. On a phone the whole recording is still there, so nothing is lost.',
        ],
      },
      {
        heading: 'Speaker names',
        items: [
          'Everybody arrives as Speaker 1, Speaker 2, and so on.',
          'One microphone hears the whole room as one sound, so Gyan has to tell voices apart by ear.',
          'Two people usually come out right. Three or more, or people talking over each other, often do not.',
          'A meeting bot is better at this, because it hears each person separately.',
        ],
      },
      {
        heading: 'Where it works',
        items: [
          'The Gyan app on a phone. This is what it is for.',
          'Chrome, Edge and Firefox on a computer.',
          'Not Safari. Safari cannot make a recording Gyan can use.',
        ],
      },
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/record-390.png'),
        alt: 'The Record screen on a phone, before anything is recorded. A back link reading New note and a round question-mark button sit at the top. Under the heading Record, one line says Tell everyone in the room that you are recording, before you start. Below it an empty box labelled Title (optional), then a large burnt-orange circle in the middle of the screen with the word Record across it and a soft blue glow around its edge, and under that one quiet line: Your plan allows up to 60 minutes in one note. Nothing else is on the screen.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/record-consent-390.png'),
        alt: 'The confirmation Gyan asks for once, before a first recording, on a phone. Under a heading reading Before Gyan records the room are four paragraphs: that Gyan records everyone the microphone can hear and not only you; that some places require everyone\u2019s permission and Gyan does not know which law applies where you are sitting; that the recording and its transcript are kept on your Gyan account where teammates can read them and you can delete the note; and that I have the right to record this conversation, and I will tell the people in the room. Under them an empty tick box labelled I understand all four, and I confirm the last one, then a quiet line saying DRAFT wording: a lawyer has not checked these words yet, and under that, Tick the box above to start recording. There is no Record button anywhere on the screen.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/record-recording-390.png'),
        alt: 'The Record screen on a phone while it is recording. The heading and the reminder are gone, and a glass panel sits about a third of the way down the screen. In the middle of it, a small burnt-orange dot beside a large white 0:04, then a row labelled You and the room with sixteen small blocks of which seven are lit bright blue, and the word Heard in green at the right. Under it a quiet line reads Saved so far: 0:00 of 0:04. At the bottom of the panel, a burnt-orange Stop recording button and a quiet Pause button side by side. At the very bottom of the screen, outside the panel, two lines of plain text for anybody in the room to read: Gyan is recording this conversation. Anyone in the room can ask you to stop, and Stop recording ends it straight away.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/record-sending-390.png'),
        alt: 'The Record screen on a phone after Stop, while it sends. A glass panel says The recording is on your phone. Gyan is sending it now, with a thin progress bar under it that is about a fifth filled in brand blue.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/record-1280.png'),
        alt: 'The same Record screen on a wide web window, with the navigation as a sidebar on the left showing Home, Search, New note, Ask and Settings, and the account email and Log out at the bottom. The content sits in a column: the heading Record, the line telling you to tell everyone in the room, the Title box, a large burnt-orange Record circle with a soft blue glow around it, sitting at the left of the column rather than stretching across the window, and under it the quiet line saying the plan allows up to 60 minutes in one note.',
      },
    ],
  },
  recordMeeting: {
    id: 'recordMeeting',
    title: 'Record meeting',
    sentences: [
      'Gyan records a call that is open in another tab of this browser.',
      'Nothing joins the call. Nobody else sees a notetaker, so telling them is up to you.',
      'The browser asks which tab to share. You have to turn its sound on as well as the picture.',
      'Gyan checks it can hear both you and the call before the timer starts.',
    ],
    lists: [
      {
        heading: 'What the browser asks you',
        items: [
          'Open the meeting in another tab of this browser first.',
          'Press Start recording. The browser asks what to share.',
          'Choose Chrome Tab, then the meeting\u2019s tab.',
          'Turn on "Also share tab audio" at the bottom. Without it Gyan gets no sound at all.',
          'Press Share.',
        ],
      },
      {
        heading: 'Where it works',
        items: [
          'Chrome, Edge and other Chromium browsers on a computer.',
          'Not Safari and not Firefox. They will not give Gyan a tab\u2019s sound.',
          'Not on a phone. A phone browser cannot capture another app\u2019s sound. Use Record for the people in the room with you.',
        ],
      },
      {
        heading: 'If Gyan cannot hear something',
        items: [
          'No sound from the tab: you probably left the audio box unticked. Start again and turn it on.',
          'Still nothing from the tab: check the call is not muted, and that you shared the meeting\u2019s tab and not this one.',
          'Nothing from you: say something, and check your microphone is not muted.',
        ],
      },
      {
        heading: 'If your tab closes',
        items: [
          'Your browser asks first. Chrome says "Changes you made may not be saved." Those are Chrome\u2019s words for every website and it cannot be changed, so ignore them here.',
          'Nothing is lost. Gyan sends the recording in small pieces while you are still in the call.',
          'Open Home and press Finish it on the recording at the top.',
          'Only the last few seconds are missing.',
        ],
      },
      {
        heading: 'Speaker names',
        items: [
          'Everybody arrives as Speaker 1, Speaker 2, and so on.',
          'This records everybody as one sound, so Gyan has to tell voices apart by ear.',
          'Two people usually come out right. Three or more, or people talking over each other, often do not.',
          'A meeting bot is better at this, because it hears each person separately.',
        ],
      },
      {
        heading: 'What it costs you',
        items: [
          'One recording counts as 1 meeting, the same as uploading a file.',
          'It does not use any meeting bot hours.',
          'Your plan limits how long one note can be. Gyan warns you, then stops and writes up what it has.',
        ],
      },
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/record-meeting-consent-390.png'),
        alt: 'The Record meeting screen on a phone, before anything is recorded. Under the title, a heading reads Before Gyan records, with four short paragraphs: nobody else in this call will see a notetaker, telling them is your job, some places require everyone\u2019s permission, and I have the right to record this meeting. Below them an empty tick box reads I understand all four, and I confirm the last one, and a quiet line says DRAFT wording: a lawyer has not checked these words yet. There is no Start button yet.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/record-meeting-consent-1280.png'),
        alt: 'The same confirmation on a wide web window, with the navigation as a sidebar on the left and the four paragraphs set in a single column.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/record-meeting-steps-390.png'),
        alt: 'The same screen on a phone after the box is ticked. A new heading reads What the browser will ask, with a quiet line saying Gyan cannot choose the tab for you, then five numbered steps ending with Press Share. Below them a Title box and an orange Start recording button.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/record-meeting-steps-1280.png'),
        alt: 'The same numbered steps on a wide web window, with the orange Start recording button at the width of its own words rather than across the page.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/record-meeting-listening-390.png'),
        alt: 'The Record meeting screen on a phone while Gyan listens, in a glass panel headed Listening. Two rows of sixteen small blocks are labelled You and The meeting. One block of the You row is lit blue, the rest are grey, and neither row is marked Heard yet. Under them a line reads Say something, and make sure the call is not muted. Gyan starts the timer once it can hear you both. There is no timer and no Stop button, because nothing is being recorded.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/record-meeting-silent-390.png'),
        alt: 'The same panel on a phone when the meeting tab is silent, now headed Not recording yet. The You meter has one block lit blue and is marked Heard in green; The meeting meter is entirely grey with no Heard beside it. A red line reads Gyan can hear you, but nothing from the meeting tab. Check the call is not muted, and that you shared the meeting\u2019s tab and not this one. Under it a blue Check again button and a glass Stop sharing button. There is no timer, because nothing is being recorded.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/record-meeting-recording-390.png'),
        alt: 'A recording in progress on a phone. A small burnt orange dot sits beside 0:05, set large in the heading typeface. Below it two meters: You, with six of its sixteen blocks lit blue and the word Heard in green at the right, and The meeting, unlit at this instant but also marked Heard because sound has arrived from it. Then two quiet lines, Saved so far: 0:05 of 0:05, and If this tab closes, Gyan keeps every piece it has already saved, finish the note from Home. Under them an orange Stop recording button with a glass Tell the meeting button beneath it, and a line saying Tell the meeting copies one sentence you can paste into the meeting chat.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/record-meeting-recording-1280.png'),
        alt: 'The same recording on a wide web window, with the navigation as a sidebar on the left. The You meter is lit blue across eight of its sixteen blocks and The meeting meter is unlit at this instant, but both are marked Heard in green, because sound has arrived from each of them. The same two quiet lines sit under the meters, and the Stop recording and Tell the meeting buttons sit side by side at the width of their own words rather than stretched across the page.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/record-meeting-unfinished-390.png'),
        alt: 'Home on a phone after a tab closed mid-recording. Above the list of notes, a glass panel with a burnt orange line down its left edge shows the note\u2019s title, the words This recording stopped before you pressed Stop, how much of it Gyan has, and a Finish it button.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/record-meeting-unsupported-390.png'),
        alt: 'The New note screen in a browser that cannot record a call. The Record meeting card is dimmed with the label Needs Chrome or Edge, while Upload, Paste text and Meeting link are unchanged.',
      },
    ],
  },
  meetingLink: {
    id: 'meetingLink',
    title: 'Meeting link',
    sentences: [
      'Paste the link to a call and Gyan sends a notetaker to it. It joins Google Meet, Microsoft Teams, Zoom, Webex and GoTo Meeting calls.',
      'Everybody in the call can see it by name, and on most platforms it says in the meeting chat that it is recording.',
      'Somebody already in the call usually has to let it in. Until they do, nothing is recorded.',
      'When the call ends, Gyan writes the transcript and the summary just as it does for an upload.',
    ],
    lists: [
      {
        heading: 'Tested or Beta',
        items: [
          'Every platform shows one of these two words next to its name when you paste a link.',
          'Tested: Gyan has joined a real call on that platform and the notes arrived.',
          'Beta: nobody has tested it against a real call yet. It may not work.',
          'All five platforms are Tested. A real meeting was held on each one, with a notetaker sent to it and a note coming back.',
          'A platform only becomes Tested after a real meeting on it has worked.',
        ],
      },
      {
        heading: 'What the status on the note means',
        items: [
          'Joining: Gyan is asking to be let into the call.',
          'In waiting room: it is waiting for somebody to admit it. This is the one that needs you.',
          'In the call: it is inside the meeting but has not started recording. On every platform but Zoom there is nothing to do. On Zoom this is where the host is asked to allow recording, and the note says so.',
          'Recording: it is recording the call. Stop recording makes it leave now.',
          'Getting the recording: the call has ended and Gyan is collecting the audio. About a minute.',
          'Transcribing, then Summarizing: Gyan is writing the note.',
          'Ready: the note is finished. Failed: something went wrong, and the note says what, and what you can do instead.',
        ],
      },
      {
        heading: 'Letting the bot in, platform by platform',
        items: [
          'Google Meet: somebody signed in to the host\u2019s Google Workspace has to admit it, so often only the host or a co-host sees the request. Livestreams and breakout rooms cannot be recorded.',
          'Microsoft Teams: somebody has to admit it from the lobby. If the organiser has blocked outside people, Gyan cannot join at all. Town halls and live events cannot be recorded.',
          'Zoom: a link is enough to get in, but the host has to approve the request to record, and gets about 60 seconds to answer. Zoom records differently from the others.',
          'Webex: somebody has to let it in, and nothing more is needed to record. A meeting with a PIN or a password cannot be joined, and nor can a Webex webinar.',
          'GoTo Meeting: it joins and records straight away, with no permission needed. A meeting with a password cannot be joined, and nor can a GoTo webinar.',
        ],
      },
      {
        heading: 'GoTo Meeting is different about the notice',
        items: [
          'GoTo does not let a notetaker write in the meeting chat at all.',
          'So on GoTo, Gyan cannot say out loud that it is recording. Its name in the list of people is the only notice the others get.',
          'That is why GoTo asks you to confirm different words, and why one of them is that telling the other people is your job.',
          'Nothing is recorded in secret: the notetaker is still visibly in the call under its own name.',
        ],
      },
      {
        heading: 'If it did not work',
        items: [
          'Every failure says what happened and offers three other ways to get a note of the meeting: upload a recording, paste a transcript, or record the next one yourself.',
          'Nobody let Gyan in: somebody in the call has to admit it. Ask the host to watch for the request next time.',
          'That link did not work: paste the whole invitation link, not just part of it.',
          'That meeting needs a password: Gyan cannot type one into a meeting yet.',
          'Gyan does not send a notetaker to that kind of call: it is not a platform Gyan supports. The message names the ones it does.',
          'Out of hours: your plan includes a number of bot hours a month. Settings, then Plan and usage, shows how many are left.',
        ],
      },
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/meeting-link-390.png'),
        alt: 'The Meeting link screen on a phone, headed Meeting link over the line Gyan joins the call, records it, and writes the notes afterwards. Under a heading Which call, a box labelled Paste the link to the call holds a Google Meet address, and below it: Gyan joins your Google Meet call as gyan Notetaker (Sam Carter), with a green Tested badge, then quieter lines about somebody having to let Gyan in and the bot saying in the chat that it is recording. Under a heading Before Gyan joins are the three things being confirmed, a ticked green box beside I confirm all three, a wide blue Send the bot button, and a quiet line saying DRAFT wording, a lawyer has not checked these words yet.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/meeting-link-1280.png'),
        alt: 'The same Meeting link screen on a wide web window, with the navigation as a sidebar on the left. The same groups in the same order, and the Send the bot button is only as wide as its words rather than stretching across the page.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/meeting-link-webex-390.png'),
        alt: 'The same screen on a phone with a Webex address pasted in. It says Gyan joins your Webex call as gyan Notetaker (Sam Carter), with a green Tested badge on the line below. Under that, somebody already in the call has to let Gyan in and Webex needs no permission to record once it is in. Then a short list headed Worth knowing about Webex: a meeting that needs a PIN or a password cannot be joined, Webex webinars cannot be joined, and speaker names can come back missing if the host is on a free Webex plan with captions turned off. Under the heading Before Gyan joins are the three things being confirmed, a ticked box, and the Send the bot button.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/meeting-link-webex-1280.png'),
        alt: 'The same Webex view on a wide web window. The green Tested badge sits on the same line as the sentence naming the platform rather than below it, and the three Worth knowing about Webex lines read across in one column.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/meeting-link-goto-390.png'),
        alt: 'The same screen on a phone with a GoTo Meeting address pasted in, showing the different confirmation that platform asks for. Under Worth knowing about GoTo Meeting is a line saying Gyan cannot write in the GoTo chat, so its name in the participant list is the only notice the other people get. Under the heading Before Gyan joins are four lines instead of three: this kind of call will not let Gyan write in the meeting chat so it cannot say out loud that it is recording; everybody will still see it in the list of people in the call, by name, and nothing is recorded in secret; telling them is your job, say it out loud before you start, because nothing else will; and I have the right to record this meeting, and I will tell the other people. The ticked box beside them says I understand all four, and I confirm the last one.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/meeting-link-unsupported-390.png'),
        alt: 'The same screen on a phone with a Slack huddle address pasted in. The box has a blue outline and under it, in red, Gyan could not read that as a meeting link, then in grey: Gyan can join a Google Meet, Microsoft Teams, Zoom, Webex or GoTo Meeting call, paste the whole link from the invitation, not just part of it. The Send the bot button is dimmed. At the bottom of the screen a panel headed You can still get a note of this meeting offers Upload a recording and Paste a transcript.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-bot-waiting-390.png'),
        alt: 'A note on a phone while its bot waits to be let in. The large title says Untitled note, with a blue In waiting room label under it. Below is a panel with a burnt orange line down its left edge, headed Let gyan Notetaker (Sam Carter) in, explaining that somebody already in the call has to let Gyan in and that in Google Meet that has to be somebody signed in to the host\u2019s Google Workspace. A quiet Stop recording button sits under it.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-bot-waiting-1280.png'),
        alt: 'The same waiting note on a wide web window, with the navigation as a sidebar on the left and the same orange-edged panel asking you to let the bot in.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-bot-in-call-390.png'),
        alt: 'A note on a phone at the next stage, on a Zoom call. The title says Untitled note with a blue In the call label under it. A panel with a burnt orange line down its left edge is headed gyan Notetaker (Sam Carter) is in the call and says Zoom now asks you to allow recording, look for the prompt in Zoom and press Allow, it only waits about a minute. A quiet Stop recording button sits under it. On every other platform this panel says it is about to start recording and has no orange edge, because there is nothing to do.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-bot-in-call-1280.png'),
        alt: 'The same note on a wide web window, with the navigation as a sidebar on the left and the same orange-edged panel saying the notetaker is in the call and Zoom is asking you to allow recording.',
      },
    ],
  },
  botFailed: {
    id: 'botFailed',
    title: 'When a notetaker did not work',
    sentences: [
      'A meeting bot can fail for reasons that have nothing to do with you: nobody let it in, the link had expired, or the host blocks outside apps.',
      'The note says what happened in plain words, and a note that failed never uses up one of your meetings.',
      'Under that it offers three other ways to get a note of the same meeting, because the meeting has already happened.',
    ],
    lists: [
      {
        heading: 'The three ways on',
        items: [
          'Upload a recording: if the call was recorded on the platform or on your own computer, Gyan can work from that file.',
          'Paste a transcript: many platforms can give you the words of the call. Paste them in and Gyan writes the summary and the to-dos.',
          'Record the call yourself: record the next one straight from this browser. No bot joins, so you have to tell the other people. This one needs Chrome or Edge on a computer, so it is not offered on a phone.',
        ],
      },
      {
        heading: 'What each failure means',
        items: [
          'Nobody let Gyan into the meeting: the commonest one. Somebody already in the call has to admit it, and on some platforms only the host sees the request.',
          'That meeting does not allow a notetaker: the host\u2019s settings block outside apps, or block recording. Only they can change it.',
          'That link did not work: the link was wrong, was only part of a link, or the meeting was cancelled.',
          'That meeting needs a password or a PIN: Gyan cannot type one into a meeting yet.',
          'The meeting ended before Gyan could record anything: there is nothing to try again.',
          'This one is ours to put right, not yours: something at our end. There is nothing for you to change, and it is worth trying again.',
        ],
      },
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-bot-failed-390.png'),
        alt: 'A failed bot note on a phone. The title says Untitled note with a red Failed label under it, then the Summary, Transcript and Chat tabs. A panel with a red edge is headed This note did not work and says, in red, Nobody let Gyan into the meeting, so there was nothing to record, somebody already in the call has to admit it from the waiting room, then quietly that this note did not use up one of your meetings. Under it a second panel headed You can still get a note of this meeting says the meeting has happened but there is more than one way to write it up, suggests asking whoever is hosting to let the notetaker in as soon as it asks, and offers three cards: Upload a recording, Paste a transcript, and Record the call yourself.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-bot-failed-1280.png'),
        alt: 'The same failed note on a wide web window, with the navigation as a sidebar on the left. The red panel saying what went wrong sits above the panel offering the three other ways to get a note.',
      },
    ],
  },
  note: {
    id: 'note',
    title: 'Your note',
    sentences: [
      'This page shows one note. It has four tabs: Summary, Transcript, Mind map and Chat.',
      'The Summary tab has a short summary of the meeting and a to-do list you can tick off.',
      'The Transcript tab shows what people said, line by line, with who spoke and when.',
      'If the note has a recording, a player sits at the bottom of the screen.',
    ],
    lists: [
      {
        heading: 'What the Summary tab shows',
        items: [
          'A few sentences at the top saying what the meeting was about.',
          'Key points: the things worth remembering.',
          'Decisions: what people agreed to do or chose.',
          'Open questions: things nobody answered yet.',
          'Action items: the to-do list, with a name and a date when somebody said one.',
          'A part is left out when the meeting had nothing to put in it.',
        ],
      },
      {
        heading: 'What is behind More',
        items: [
          'Which template wrote this note, and a way to write it up as another kind of meeting.',
          'Draft a follow-up email from this note. Nothing is sent until you press Send.',
          'Your language: the language Gyan writes your summaries, to-dos and chat answers in.',
          'Translate this summary or transcript into another language.',
          'Share a link: a view-only page for this one note, for somebody with no Gyan account.',
          'Export: this note as a PDF, a Word document or Markdown.',
          'Send a recap by email to people on your account.',
          'A line that cannot be used yet says why, rather than just going grey.',
        ],
      },
      {
        heading: 'Listening to the note again',
        items: [
          'A note with a recording has a player along the bottom of the screen.',
          'It stays there whichever tab you are on, so you can always stop it.',
          'On the Transcript tab, the line being spoken is marked and the page follows it.',
          'Tap any transcript line to jump the audio to that moment.',
          'Press the ? on the Transcript tab for the player and the stars in full.',
        ],
      },
      {
        heading: 'Highlights',
        items: [
          'Tap the star on any transcript line to mark it.',
          'Everything you mark appears in one list at the top of this note.',
          'You can write a note on each one, to say why it matters.',
          'Everybody on your account sees them, like the summary and the to-dos.',
        ],
      },
      {
        heading: 'Ticking action items',
        items: [
          'Tap an action item to tick it off. Tap it again to untick it.',
          'The count above the list shows how many are done.',
          'Only you and your team can see your notes, so only they see your ticks.',
          'Gyan writes the name and the date only when somebody said them out loud.',
        ],
      },
      {
        heading: 'What Regenerate does',
        items: [
          'Regenerate asks the AI to write the summary again.',
          'Gyan asks you first, because each new summary costs money.',
          'The summary and the to-do list are replaced, and your ticks are cleared.',
          'Your transcript is never changed by Regenerate.',
          'Copy puts the summary and the to-do list on your clipboard, to paste anywhere.',
        ],
      },
      {
        heading: 'What each status means',
        items: [
          'Uploading: your file is on its way.',
          'Queued: your note is waiting for its turn.',
          'Transcribing: Gyan is turning the talking into text. This page updates by itself.',
          'Summarizing: Gyan is reading the note and writing the summary and the to-do list. If it stays here a long time, a button appears to start it again.',
          'Ready: your note is done and the transcript is here.',
          'Failed: something went wrong. A message tells you what.',
        ],
      },
      {
        heading: 'Notes you pasted or uploaded as text',
        items: [
          'These have no recording, so nobody spoke them and there are no speakers or times.',
          'The Transcript tab shows their words as Paragraph 1, Paragraph 2, and so on.',
          'You can still ask questions about them, and the little numbers point at a paragraph.',
        ],
      },
      {
        heading: 'What the speaker labels mean',
        items: [
          'Speaker 1, Speaker 2, and so on are different voices that Gyan heard.',
          'Gyan does not know real names. It only tells voices apart.',
          'The time is how far into the recording the line starts.',
        ],
      },
      {
        heading: 'Why a speaker can be wrong',
        items: [
          'Gyan guesses who is talking from the sound of each voice.',
          'It can mix up two people who sound alike, or people who talk at the same time.',
          'Noise, an echo, a far-away microphone, or a very short sentence also cause mistakes.',
          'The words are usually right even when the speaker is wrong.',
        ],
      },
      {
        heading: 'If the transcript is in the wrong language',
        items: [
          'Gyan works out what language was spoken by itself. It cannot always tell.',
          'When it guesses wrong the words look like nonsense, because Gyan wrote the sounds down in the wrong language.',
          'Tap Transcribe again as\u2026 under the transcript and pick the right language.',
          'This listens to the recording again, so it costs money and asks you first.',
          'The summary and the to-dos are written again from the new words. Your chat questions are kept.',
        ],
      },
      {
        heading: 'If your note says Failed',
        items: [
          'Read the message on the note. It says what went wrong.',
          'A Failed note does not use up one of your meetings.',
          'If the summary went wrong, your transcript is still there. Tap Retry summary on the Summary tab.',
          'If the transcript went wrong, tap Retry on the Transcript tab.',
          'If the message says the file could not be read, upload a different file.',
        ],
      },
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-summary-390.png'),
        alt: 'The Summary tab of a note on a phone. A back link reading Home sits top left, with a More button and a round question-mark button top right. The title Weekly team call is set large with a green Ready label under it, then four tabs on one line — Summary, Transcript, Mind map and Chat — with Summary underlined in blue. The summary opens with one large paragraph, then Key points, Decisions and Open questions as headings with a hairline under each, then Action items with 1 of 3 done, a thin orange meter, and three to-dos with tick boxes. One is ticked and crossed out. Copy and Regenerate sit at the bottom.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-summary-1280.png'),
        alt: 'The same Summary tab on a wide web window, with the sidebar down the left and the Copy and Regenerate buttons under the action items.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-summary-empty-390.png'),
        alt: 'A note on a phone with a blue Summarizing label under its large title. One panel says No summary yet, that Gyan is reading the note and writing the summary, and that the page updates by itself.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-summary-empty-1280.png'),
        alt: 'The same waiting note on a wide web window.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-transcript-390.png'),
        alt: 'The Transcript tab of a note on a phone. Under the tabs is a small heading, WHO IS SPEAKING, with a pill for each speaker reading "Name Speaker 1" and "Name Speaker 2" because neither has been given a real name yet. Then a quiet line saying Spoken language: English, and each line of the conversation: the speaker in small spaced capitals with the time beside it, the words underneath, and a hairline between one line and the next.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-transcript-1280.png'),
        alt: 'The same Transcript tab on a wide web window, with the sidebar down the left and the lines laid out wider.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-failed-390.png'),
        alt: 'A Failed note on a phone. A red Failed label sits under the large title, and a red-edged panel says This note did not work, that Gyan could not write a summary, that the note did not use up one of your meetings, that the transcript is still on the Transcript tab, and offers a Retry summary button.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-failed-1280.png'),
        alt: 'The same Failed note on a wide web window, with the sidebar down the left and the same message and Retry summary button.',
      },
    ],
  },
  /**
   * The Transcript tab's own entry: the player and the stars, which both live there.
   *
   * It also took over the `transcript` id the "What language was spoken?" picker had been
   * pointing at since it was built -- there has never been an entry by that name, and
   * HelpButton draws nothing for an id it does not know, so that picker had no help button at
   * all and nothing said so.
   */
  notePlayer: {
    id: 'notePlayer',
    title: 'Listening to a note',
    sentences: [
      'If a note has a recording, a player sits along the bottom of the screen.',
      'As it plays, the line being spoken is marked and the page follows it down.',
      'Tap any line to jump the audio to that moment.',
      'The recording never leaves your account. It is not on a share link.',
    ],
    lists: [
      {
        heading: 'The buttons, left to right',
        items: [
          'Back 15 seconds.',
          'Play, which becomes Pause.',
          'Forward 15 seconds.',
          'The time so far, and how long the whole recording is.',
          'The speed. Press it to go 1, 1.25, 1.5, 2, then 0.75 and back to 1.',
          'The thin line above them is how far through you are. Tap or drag it to move.',
        ],
      },
      {
        heading: 'Following the talking',
        items: [
          'The line being spoken has a blue edge, and the page scrolls to keep it in view.',
          'Scroll somewhere yourself and Gyan stops following, so it does not drag you back.',
          'A Follow the audio button then appears above the player to turn it back on.',
          'Tapping a line turns following back on too, because you have just said where you want to be.',
        ],
      },
      {
        heading: 'Marking a line as you listen',
        items: [
          'Every line has a star. Tap it to mark the line, and again to unmark it.',
          'On a computer you can drag across a few words and mark just those.',
          'On a phone you cannot: an app is never told what you have selected, so the star is the way.',
          'Everything you mark is listed at the top of the note, on the Summary tab.',
        ],
      },
      {
        heading: 'Notes with nothing to play',
        items: [
          'A note you pasted or uploaded as text has no recording, so it has no player.',
          'A note still being transcribed has no player yet. It appears when the note is done.',
          'A note made from a video plays the sound only. There is no picture.',
        ],
      },
      {
        heading: 'If it stops',
        items: [
          'Gyan gets a short-lived address to play the recording, and renews it as you listen.',
          'If one ever runs out, the player says so and asks you to press play again.',
          'Nothing is lost. Your place is kept and the recording is untouched.',
        ],
      },
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-player-390.png'),
        alt: 'The Transcript tab on a phone. A row headed WHO IS SPEAKING sits under the tabs, with a pill for naming each speaker. Below it are three lines, each with the speaker in small capitals, the moment, the words, and a star on the right; the third star is filled blue because that line is highlighted. A player bar is docked along the bottom above the navigation, holding a back fifteen seconds button, a round blue play button, a forward fifteen seconds button, "0:00 / 2:00", and a speed button reading 1 times.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-player-1280.png'),
        alt: 'The same Transcript tab on a wide web window, with the sidebar down the left. The player bar sits at the foot of the note\u2019s own column rather than stretching the width of the window, and the stars line up on the right of each transcript line.',
      },
    ],
  },
  noteHighlights: {
    id: 'noteHighlights',
    title: 'Highlights',
    sentences: [
      'A highlight is a line of the transcript you have marked as worth keeping.',
      'Tap the star on any line to mark it. Tap it again to take the mark off.',
      'Everything you mark appears in one list at the top of the note.',
      'You can write a note on each one, to say why it matters.',
    ],
    lists: [
      {
        heading: 'What you can do with one',
        items: [
          'Tap the words to go to that line in the transcript and play from there.',
          'Add a note, to say why you marked it or what to do about it.',
          'Remove it. Only you, or the account owner, can remove one you made.',
        ],
      },
      {
        heading: 'Who sees them',
        items: [
          'Everybody on your account, the same as the summary and the to-dos.',
          'They go into an export of the note.',
          'They are shown on a share link, including one that hides the transcript, because a highlight is a quote from it.',
          'Your chat questions are the one thing nobody else on your account can see. Highlights are not like that.',
        ],
      },
      {
        heading: 'Marking part of a line',
        items: [
          'On a computer, drag across a few words and a Highlight button appears above the player.',
          'On a phone this is not possible. An app is never told what you have selected, so the star marks the whole line.',
          'A selection across two lines is not offered, because a highlight belongs to one moment.',
        ],
      },
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-highlights-390.png'),
        alt: 'A note on a phone, led by its highlights. The heading reads "1 highlight" with a round help button beside it, then a line saying highlights are shown on a share link even when the transcript is hidden, then the marked words with a blue bar down their left, the note written on them, the moment 1:05, and the words Change the note and Remove. The summary follows underneath and the player bar is docked at the bottom.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-highlights-1280.png'),
        alt: 'The same note on a wide web window. The highlights sit above the summary in the same column, with the sidebar down the left.',
      },
    ],
  },
  noteTemplate: {
    id: 'noteTemplate',
    title: 'Meeting templates',
    sentences: [
      'A template decides what headings your summary has.',
      'A sales call is written up differently from a daily standup.',
      'Six come with Gyan, and the account owner can add more.',
      'You can write a note up again under a different template at any time.',
    ],
    lists: [
      {
        heading: 'The six that come with Gyan',
        items: [
          'General meeting: key points, decisions, open questions. The everyday one.',
          'Sales call: what the customer wants, objections and concerns, decisions, next steps.',
          'Interview: what was asked, how they answered, strengths, concerns, next steps.',
          'Daily standup: what was finished, what is being worked on, what is in the way.',
          'One-on-one: how things are going, worries and blockers, decisions, next steps.',
          'Project kickoff: what we are building, in and out of scope, decisions, risks, next steps.',
        ],
      },
      {
        heading: 'Choosing one',
        items: [
          'Every way of adding a note has a line saying which template it will use, with a Change link.',
          'Settings, then Profile, sets the one you start on. It is yours, not the whole workspace\u2019s.',
          'On a note, tap More and then the line that says how it was written.',
        ],
      },
      {
        heading: 'Writing a note up again',
        items: [
          'It costs the same as writing the summary again.',
          'It does not use up another meeting from your month.',
          'Your ticks on the to-dos are cleared, because the to-dos are written again too.',
          'The transcript and the recording are never touched.',
        ],
      },
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-template-390.png'),
        alt: 'The template list on a phone, slid up over a note called Weekly team call. The panel is headed "Write it up as" and says the same recording can be written up a different way, for the cost of writing the summary again. Six templates are listed, each with its name, one line about it, and its own sections underneath: General meeting shows "Key points, Decisions, Open questions" and is outlined in blue with a green tick beside it, because that is the one this note used. Sales call shows "What the customer wants, Objections and concerns, Decisions, Next steps". Below it are Interview, Daily standup, One-on-one and Project kickoff, each with its own sections. A Close button sits at the bottom.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-template-1280.png'),
        alt: 'The same template list on a wide window, where it comes in from the right side instead of up from the bottom. The note is still readable behind it on the left.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-template-sales-390.png'),
        alt: 'The same note written up as a sales call. The headings are different from the usual ones: "What the customer wants" with two lines under it, "Objections and concerns" with two more, "Decisions" with one, and "Next steps" with one. The overview above them talks about what the customer asked for and what they objected to. The action items below are unchanged, with one of three ticked off.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-template-sales-1280.png'),
        alt: 'The same sales call summary on a wide window, with the navigation down the left side.',
      },
    ],
  },

  noteSpeakers: {
    id: 'noteSpeakers',
    title: 'Real speaker names',
    sentences: [
      'Gyan hears who is speaking but not what they are called, so it writes "Speaker 1".',
      'The row at the top of the Transcript tab gives each one a real name.',
      'The name then shows on the transcript, in the summary and on the to-dos.',
      'Everybody on your account sees the names you set.',
    ],
    lists: [
      {
        heading: 'Where the name shows',
        items: [
          'The transcript, on every line that person spoke.',
          'The summary and the to-dos, including ones written before you set the name.',
          'An exported file, and a share link you send to somebody with no Gyan account.',
          'The mind map, when you tap a topic to see the lines behind it.',
        ],
      },
      {
        heading: 'Where it does not show yet',
        items: [
          'Search results across all your notes.',
          'A chat answer.',
          'Both still say "Speaker 1". That is work still to do, not something you have done wrong.',
        ],
      },
      {
        heading: 'Names Gyan offers you',
        items: [
          'Names you have used before on this account, so the second meeting with the same team is one tap.',
          'The people invited to the meeting, when the note came from your own calendar.',
          'Gyan stores nothing from your calendar. Those names are read at the moment you open the box and then forgotten.',
          'So the only names kept are the ones you type. A note from an upload offers just those, which is normal.',
        ],
      },
      {
        heading: 'Good to know',
        items: [
          'The transcript itself is never changed. The name is drawn over the label.',
          'So "Use Speaker 1 again" puts it straight back, and nothing is lost.',
          'A share link shows the names, because they are your own words about your own meeting.',
        ],
      },
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-speakers-390.png'),
        alt: 'The Transcript tab on a phone. Under the tabs is a small heading, "WHO IS SPEAKING", with two pills beside each other: "Priya (Speaker 1)", written in blue and outlined in blue because that speaker has been named, and "Name Speaker 2" in grey because that one has not. The transcript below shows three lines; the two Priya spoke are headed PRIYA and the other is headed SPEAKER 2. The player sits docked along the bottom.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-speakers-1280.png'),
        alt: 'The same naming row and transcript on a wide window, with the navigation down the left side.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-speakers-naming-390.png'),
        alt: 'The box that names one speaker, slid up from the bottom of a phone. It is headed "Who is Speaker 1?" with a question-mark help button beside it, and says the name will show on the transcript, in the summary and on the to-dos, and that everyone on the account will see it. Below is an empty box labelled "Their name", then a small heading "NAMES YOU USE" with one pill under it reading "Sam" \u2014 a name already used on this account. A blue "Save the name" button sits at the bottom.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-speakers-naming-1280.png'),
        alt: 'The same naming box on a wide window, where it comes in from the right side.',
      },
    ],
  },

  noteFollowUp: {
    id: 'noteFollowUp',
    title: 'Follow-up emails',
    sentences: [
      'Gyan can write the email you send after a meeting, from the note.',
      'You pick a tone, read it over, change anything, and then send it.',
      'Nothing is ever sent until you press Send and then confirm.',
      'It can only go to people on your own account.',
    ],
    lists: [
      {
        heading: 'The three tones',
        items: [
          'Formal: full sentences, "Dear" and "Kind regards".',
          'Friendly: warm and plain, the way a colleague writes.',
          'Brief: as short as it can be and still be clear.',
        ],
      },
      {
        heading: 'Before it sends',
        items: [
          'You tick who it goes to. Their address is shown beside their name.',
          'Press Send and Gyan asks again, naming every address.',
          'It comes from gyan@gyantechai.com, with your name on it.',
          'Every one, sent or failed, is written down with your other emails.',
        ],
      },
      {
        heading: 'Other things you can do',
        items: [
          'Change the tone and write it again. It warns you first if you have edited it.',
          'Translate it. It is labelled "Translated by AI" and you can go back to the original.',
          'Copy it instead, and paste it into your own email program.',
          'Close it and come back. Your changes are still there.',
        ],
      },
      {
        heading: 'What it will not do',
        items: [
          'It will not invent a fact, a date, a price or a promise.',
          'It will not say who agreed to something unless the note says so.',
          'Read it before you send it anyway. It is your email, with your name on it.',
        ],
      },
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-follow-up-390.png'),
        alt: 'The follow-up email box on a phone, headed "Follow-up email" and saying Gyan writes it from the note and to read it over before sending. Below is "How should it sound?" with three choices \u2014 Formal, Friendly and Brief \u2014 each with one line explaining it, and Friendly outlined in blue as the chosen one. Then a "Write it again" button, a Subject box reading "Sign up screen: where we got to", and a larger box holding the email itself: a greeting, what was agreed as two bullet points, and a short to-do list naming Priya. A "Translate this email" link sits under it, then a Send button which is greyed out because nobody has been ticked yet, then "Copy it instead" and Close.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-follow-up-1280.png'),
        alt: 'The same follow-up box on a wide window, where it comes in from the right side with the note still readable on the left.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-follow-up-confirm-1280.png'),
        alt: 'The step that asks before anything is sent, on a wide window. A panel over the bottom of the follow-up box is headed "Send this email now?" and lists the one address it would go to, test.a@example.com, saying that person reads English. Underneath it says the email goes from gyan@gyantechai.com with your name on it. A blue "Send it" button sits below, with a quiet "Not yet" link under that. The note itself is still readable on the left, with its summary and action items.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-follow-up-confirm-390.png'),
        alt: 'The same step that asks before sending, on a phone, where it sits over the bottom of the follow-up box.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/follow-up-email-390.png'),
        alt: 'The email as it arrives, on a phone. It is the words that were in the box and nothing else: a greeting, a line of thanks, two bullet points about what was agreed, a short to-do list, and a closing line inviting corrections. Below a thin line is the one thing Gyan adds \u2014 a quiet footer saying "Test Person A sent this from their meeting notes in gyan", with a link reading "Open the note".',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/follow-up-email-1280.png'),
        alt: 'The same email at the width of a computer mail program. The words are laid out wider; nothing else about it changes.',
      },
    ],
  },

  settingsTemplates: {
    id: 'settingsTemplates',
    title: 'Meeting templates',
    sentences: [
      'This page lists the templates your notes can be written up with.',
      'Six come with Gyan and cannot be changed.',
      'Only the account owner can add or turn off a template.',
      'Anybody on the account can use any of them on a note.',
    ],
    lists: [
      {
        heading: 'Adding your own',
        items: [
          'Describe the sections you want, in your own words.',
          'Gyan turns that into a list of headings. Nothing is saved yet.',
          'Change any heading you do not like. These are the words that will appear on every note.',
          'Give it a name and save it.',
        ],
      },
      {
        heading: 'Turning one off',
        items: [
          'Nobody can choose it for a new note afterwards.',
          'Notes already written that way keep their headings. Nothing is deleted.',
          'You can turn it back on at any time.',
        ],
      },
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/settings-templates-390.png'),
        alt: 'The Meeting templates page on a phone. Under the title is a line saying a template decides what headings a summary has, that Gyan comes with six, and that you can add your own. A section headed "Comes with Gyan" lists all six by name \u2014 General meeting, Sales call, Interview, Daily standup, One-on-one and Project kickoff \u2014 each with its own sections written out underneath in grey. Below them a panel headed "Add your own" explains that you describe the sections you want and Gyan turns that into a list you can change before saving, with an empty box to type into and an example underneath.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/settings-templates-1280.png'),
        alt: 'The same page on a wide window, with the navigation down the left side.',
      },
    ],
  },

  noteShare: {
    id: 'noteShare',
    title: 'Sharing a note by link',
    sentences: [
      'A share link shows one note to anybody holding it, with no Gyan account needed.',
      'They can only read it. Nothing on that page can be changed.',
      'You choose how long it works and whether the transcript is on it.',
      'You can turn it off at any time, and it stops working at once.',
    ],
    lists: [
      {
        heading: 'What is on a shared page',
        items: [
          'The title, the date, the summary, the action items and the highlights.',
          'The transcript, only if you ticked Include the transcript.',
          'Nothing else. There is no way from that page to any of your other notes.',
        ],
      },
      {
        heading: 'What is never on it',
        items: [
          'The recording. A share link never carries the audio.',
          'The mind map and the chat.',
          'Anybody\u2019s name or email address.',
          'Anything you have highlighted IS on it, even when the transcript is hidden, because a highlight quotes the transcript.',
        ],
      },
      {
        heading: 'Turning one off',
        items: [
          'Open More, Share a link, and press Turn it off beside the link.',
          'It stops working straight away, for everybody holding it.',
          'An expired link stops working the same way, on the date you chose.',
          'A link that has stopped working says why, so whoever has it can ask you for a new one.',
        ],
      },
      {
        heading: 'Switching sharing off for everybody',
        items: [
          'The account owner can switch link sharing off in Settings, Data and privacy.',
          'That stops every link anybody has already made, at once.',
          'Nobody on the account can make a new one until it is switched back on.',
          'Switching it back on brings back the links that were never turned off individually.',
        ],
      },
      {
        heading: 'What is written down',
        items: [
          'Making a link, opening one, and turning one off all appear in Settings, Security.',
          'It never says WHO opened a link. Gyan keeps nothing about them, not an address and not a country.',
          'Opening is written down once an hour per link, so one reloaded page cannot fill the record.',
        ],
      },
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-share-390.png'),
        alt: 'The Share a link panel over a note on a phone. It says anybody with the link can read it with no Gyan account, that the recording is never shared and that there is no way to any other note; then four length pills with 7 days chosen, an unticked Include the transcript box, a line saying anything highlighted is shown even when the transcript is hidden, and a blue Make the link button. Underneath, a link already made reads "Works until Jan 15, 2027 - no transcript", "Opened 2 times", with Copy and Turn it off.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-share-1280.png'),
        alt: 'The same Share a link panel on a wide web window, where it comes in from the right instead of up from the bottom.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-shared-page-390.png'),
        alt: 'What somebody with no Gyan account sees on a phone: the gyan mark and name, a line saying this is one note somebody chose to show you, then the title, the date, the highlights, the summary under whichever headings the template gave it, the action items drawn as rings rather than tick boxes because nothing here can be changed, and the transcript. Any speaker the owner has named shows by their name here too, in the summary and in the transcript alike. There is no navigation anywhere on the page and no player.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-shared-page-1280.png'),
        alt: 'The same shared page on a wide web window. Still no navigation, no sidebar and no player: there is nothing on it but this one note.',
      },
    ],
  },
  noteExport: {
    id: 'noteExport',
    title: 'Exporting a note',
    sentences: [
      'An export turns one note into a file you can keep, send or print.',
      'Three kinds: PDF, Word and Markdown.',
      'The summary, the action items and your highlights are always in it.',
      'The file is made on this device. Nothing is uploaded to make one.',
    ],
    lists: [
      {
        heading: 'Which one to choose',
        items: [
          'PDF, for sending, printing or filing. It looks the same everywhere.',
          'Word, for editing in Word, Pages or Google Docs.',
          'Markdown, plain text with headings, for a wiki or a notes app.',
        ],
      },
      {
        heading: 'The PDF works differently on a computer',
        items: [
          'On a phone you get a PDF file and the usual Share sheet.',
          'On a computer the note opens in a new tab and your browser\u2019s Print box appears.',
          'Choose Save as PDF as the destination. The line telling you so is not on the saved page.',
          'That is deliberate: only a real print engine draws Hindi, Arabic, Japanese and Chinese correctly.',
          'Word and Markdown download as ordinary files, and are correct in every language.',
        ],
      },
      {
        heading: 'What is in the file',
        items: [
          'The title and the date.',
          'The highlights, with any note you wrote on each.',
          'The summary: the overview, key points, decisions and open questions.',
          'The action items, with who and when where somebody said them.',
          'The transcript, unless you untick Include the transcript.',
        ],
      },
      {
        heading: 'Translations are not exported',
        items: [
          'An export has the note\u2019s own words: the summary as Gyan wrote it, and the transcript as people spoke it.',
          'A translation always comes with a Translated by AI label and a Show original beside it.',
          'A file has nowhere to put that toggle, so a translation is left out rather than sent without its label.',
        ],
      },
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-export-390.png'),
        alt: 'The Export this note panel over a note on a phone. It says the summary, the action items and anything highlighted are always included, and that a translation is a separate copy and is not exported. A ticked Include the transcript box, then a blue PDF button, a Word button and a Markdown button, each with a line underneath saying what it is for; the PDF one adds that it opens the browser\u2019s print box. At the bottom: "Nothing is uploaded. The file is made on this device."',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-export-1280.png'),
        alt: 'The same Export panel on a wide web window, where it comes in from the right instead of up from the bottom.',
      },
    ],
  },
  noteMindMap: {
    id: 'noteMindMap',
    title: 'The mind map',
    sentences: [
      'The Mind map tab shows what a note was about, as topics you can open up.',
      'Gyan draws one when you ask for it, so nothing is spent on notes you never map.',
      'Tap any topic to read the words behind it, and to jump to that moment in the transcript.',
    ],
    lists: [
      {
        heading: 'Drawing one',
        items: [
          'Open the Mind map tab and press Draw the map.',
          'It takes a few seconds. You can leave the page; the map will be there when you come back.',
          'The map is saved, so opening the tab again is instant and costs nothing.',
          'A note needs its words first. Until it has them the tab says there is nothing to map.',
        ],
      },
      {
        heading: 'Finding your way around it',
        items: [
          'The main topic is on the left. Its branches run to the right.',
          'Top to bottom is the order things came up in the meeting.',
          'A small circle on a topic means it has more inside. The number in it is how many.',
          'Tap the circle to open a topic up, and tap it again to fold it away.',
          'Drag the map to move it. Use the minus and plus buttons to zoom, or Reset to fit it back on screen.',
          'A map opens showing the main topic and its branches. The detail is one tap away.',
        ],
      },
      {
        heading: 'Getting from a topic to what was said',
        items: [
          'Tap a topic. A panel shows when it first came up and the lines that were said about it.',
          'Press Open in the transcript to go there, with that line outlined in blue.',
          'It is the same jump the small numbers in a chat answer make.',
          'If no line starts at that exact moment, the panel says so and shows what was said next.',
        ],
      },
      {
        heading: 'Drawing it again',
        items: [
          'Draw it again reads the note once more and replaces the map.',
          'It costs money, so Gyan asks first.',
          'Your note, its summary, its to-dos and its chat are not touched.',
          'Worth doing if you have had the note transcribed again in a different language.',
        ],
      },
      {
        heading: 'Languages',
        items: [
          'The map is written in the language you read Gyan in, not translated into it.',
          'That is why there is no Translate for this tab.',
          'Change your language in More, then Your language, and draw the map again.',
          'Someone else on your account reading another language gets their own map in theirs.',
        ],
      },
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-mind-map-390.png'),
        alt: 'The Mind map tab of a note on a phone. The tabs read Summary, Transcript, Mind map and Chat, with Mind map underlined in blue. Inside a bordered panel, a box reading Weekly team call sits on the left, joined by thin right-angled lines to two boxes on the right: Sign up screen, which has a small circle with a 2 in it, and Testing this week. A pill along the bottom of the panel reads minus, 83%, plus, Reset.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-mind-map-topic-390.png'),
        alt: 'The same map on a phone after tapping the topic Testing this week, which is now outlined in light blue. A panel has slid up from the bottom headed Testing this week, saying First came up at 1:05, then Speaker 1 at 1:05 saying Priya will send the test plan on Friday, then we ship, above a blue Open in the transcript button.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-mind-map-empty-390.png'),
        alt: 'The Mind map tab of a note that has never been mapped, on a phone. It is headed No mind map yet and explains that a mind map groups the note into topics you can open up, that it takes you from any topic to the words that were said, and that Gyan draws one when you ask for it. A blue Draw the map button sits underneath.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-mind-map-1280.png'),
        alt: 'The same mind map on a wide web window, with the navigation as a sidebar down the left and the map laid out wider inside its panel.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-mind-map-topic-1280.png'),
        alt: 'The same map on a wide web window after tapping a topic. The panel of words behind it comes in from the right-hand side instead of up from the bottom.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-mind-map-empty-1280.png'),
        alt: 'A note with no mind map yet on a wide web window, with the same No mind map yet panel and Draw the map button.',
      },
    ],
  },

  noteChat: {
    id: 'noteChat',
    title: 'Asking about your note',
    sentences: [
      'Open the Chat tab to ask anything about this note.',
      'Gyan only reads this one note. It never makes things up, and it never looks anything up elsewhere.',
      'Every answer shows small numbers. Tap one to jump to the place the answer came from.',
      'To ask a question of all your notes at once, use Ask in the navigation instead.',
    ],
    lists: [
      {
        heading: 'What you can ask',
        items: [
          'What were the decisions?',
          'What did I promise to do?',
          'What is still open?',
          'Anything else in your own words, like "What did Priya say about Friday?".',
          'The first time you open the chat, 3 questions are offered. Tap one to try it.',
        ],
      },
      {
        heading: 'What the little numbers mean',
        items: [
          'A small number in an answer is the part of the note that answer came from.',
          'Tap it. The Transcript tab opens and that part is outlined in blue.',
          'On a recording it points at a spoken line. On a pasted note it points at a paragraph.',
          'Tap a different number to move the blue outline there.',
          'Switching tab by hand clears the outline.',
        ],
      },
      {
        heading: 'If it says it could not find something',
        items: [
          'Gyan says "I could not find that in your notes" when the answer is not in this note.',
          'That is on purpose. It would rather say nothing than make something up.',
          'It then suggests a question that this note can answer.',
          'A note needs its words before you can ask about it. Until then the Chat tab says so.',
        ],
      },
      {
        heading: 'How many questions you get a day',
        items: [
          'Your plan says how many questions you can ask each day.',
          'When only a few are left, the chat quietly tells you how many.',
          'When they run out, you get a new set the next day.',
          'If an answer goes wrong, Retry does not use up another question.',
        ],
      },
      {
        heading: 'Where your chat is kept',
        items: [
          'Your questions and answers are saved, so they are still there after you close the app.',
          'Only you can see your chat. Even people on your team cannot read it.',
          'Each note has its own separate chat, and Ask has its own again.',
          'Questions here and questions in Ask come out of the same daily allowance.',
        ],
      },
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-chat-390.png'),
        alt: 'The Chat tab of a note on a phone. The tabs read Summary, Transcript, Mind map and Chat, with Chat underlined in blue, and a More button sits at the top of the screen beside the round question mark. Your question sits in a grey bubble on the right reading "What were the decisions?", and under it, as plain page text with no box around it, Gyan answers that the sign up screen ships on Friday, with a small round number 3 at the end. A question box reading Ask about this note and a Send button share one line along the bottom.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-chat-empty-390.png'),
        alt: 'A new Chat tab on a phone. It says Gyan answers only from what was said in this note and shows you where each answer came from. Three questions are offered as buttons above the question box: What were the decisions?, What did I promise to do?, and What is still open?',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-chat-cited-390.png'),
        alt: 'The Transcript tab on a phone after tapping a number in an answer. The line at 1 minute 5 seconds, where Priya says she will send the test plan on Friday, sits in a raised card with a blue edge down its left.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-chat-1280.png'),
        alt: 'The same Chat tab on a wide web window, filling the page under the tabs, with the navigation as a sidebar down the left.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-chat-empty-1280.png'),
        alt: 'A new Chat tab on a wide web window, with the same three suggested questions above the question box.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-chat-cited-1280.png'),
        alt: 'The Transcript tab on a wide web window, with the line at 1 minute 5 seconds in a raised card with a blue edge, and the Summary, Transcript and Chat tabs above it.',
      },
    ],
  },
  translation: {
    id: 'translation',
    title: 'Languages and translating',
    sentences: [
      'More on a note, or Profile in Settings, is where you choose the language Gyan writes in. Your summaries, your to-dos and the chat answers all use it.',
      'Tap Translate to turn the note you are reading into any other language, without changing your own setting.',
      'Translated words always say "Translated by AI", because a person did not write them.',
      'Tap Show original at any time to put the first words back.',
    ],
    lists: [
      {
        heading: 'What gets translated',
        items: [
          'The summary, the key points, the decisions and the open questions',
          'Your to-do list, with its ticks left alone',
          'The transcript, line by line',
          'Names, numbers, dates and times are left exactly as they were',
        ],
      },
      {
        heading: 'Good to know',
        items: [
          'You can also change your language from the Language button on any note.',
          'A language you have asked for before opens straight away and costs nothing.',
          'A very long recording cannot be translated in one go yet. Its summary still can.',
          'Arabic reads from right to left on the page, the way it is written.',
          'The speaker names and the times never change, so you can still follow who said what.',
        ],
      },
    ],
    images: [
      {
        // Metro needs require() for local images.
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/language-picker-390.png'),
        alt: 'The list of languages open on a phone, headed Translate this summary, with each language shown in its own letters above its English name, and a Close button along the bottom.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-translated-390.png'),
        alt: 'A summary in Spanish on a phone. A panel above it says Translated by AI, Spanish, names, numbers and times are unchanged, and offers Show original. THE HEADINGS ARE SPANISH TOO \u2014 Puntos clave, Decisiones and Preguntas abiertas \u2014 with the words under each of them in Spanish. Before prompt 21 the headings stayed in English, which this alt text used to describe; a heading is part of the summary and is translated with it now. The action items below keep their own English heading, because they are a part of the screen rather than a part of the summary.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-original-390.png'),
        alt: 'The same note on a phone after tapping Show original, with the English words back.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/language-picker-1280.png'),
        alt: 'The list of languages open on a wide window, as a panel on the right.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-translated-1280.png'),
        alt: 'A summary in Spanish on a wide window, with the words Translated by AI above it and its headings in Spanish as well.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/note-original-1280.png'),
        alt: 'The same note on a wide window after tapping Show original, with the English words back.',
      },
    ],
  },

  recapEmail: {
    id: 'recapEmail',
    title: 'Sending a recap by email',
    sentences: [
      'A recap is an email with a note\u2019s summary and action items in it.',
      'Tap Send recap on a note to send one. It shows you exactly who will get it, and asks before anything goes.',
      'Gyan only emails people who are on your account. You can never type in an address.',
      'The account owner picks who gets recaps, and whether they go out on their own.',
    ],
    lists: [
      {
        heading: 'What is in the email',
        items: [
          'The note\u2019s title and the date',
          'The overview, the key points and the decisions',
          'The action items, with who they are for and when they are due',
          'A button that opens the note in Gyan',
        ],
      },
      {
        heading: 'Good to know',
        items: [
          'Everybody gets the recap in the language they have chosen, and translated words say "Translated by AI".',
          'Every email has a Turn off recaps link at the bottom.',
          'A note only ever sends itself once, so writing a new summary does not email everybody again.',
          'Only the account owner can change who gets recaps. Everybody else can see the setting.',
          'Every email Gyan sends is written down, so you can always check what went where.',
        ],
      },
    ],
    images: [
      {
        // Metro needs require() for local images.
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/recap-dialog-390.png'),
        alt: 'The Send recap box slid up over a note on a phone, listing two made-up addresses with a tick box each — one marked you, one marked on your team, in Hindi — with Send recap and Change recap settings along the bottom.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/recap-email-390.png'),
        alt: 'A recap email on a phone, with the note title, the key points, the action items and a blue button.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/recap-settings-390.png'),
        alt: 'The Recap emails page on a phone, with switches for who gets a recap and when it is sent.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/recap-dialog-1280.png'),
        alt: 'The Send recap box on a wide window, as a panel on the right.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/recap-email-1280.png'),
        alt: 'The same recap email on a wide window.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/recap-settings-1280.png'),
        alt: 'The Recap emails page on a wide window, with the same switches laid out wider.',
      },
    ],
  },

  settings: {
    id: 'settings',
    title: 'Settings',
    sentences: [
      'Settings is where you change things about you and about your account.',
      'Each row says what it is set to now, so you can often check something without opening it.',
      'The rows are in two groups: your account, and how Gyan works on your behalf.',
      'Tap a row to open it. The ? button on every page explains that page.',
    ],
    lists: [
      {
        heading: 'Your account',
        items: [
          'Profile: your name, your email, the language Gyan writes in, the template new notes start on, and your password.',
          'Plan and usage: which plan you are on, and how much of it you have used.',
          'Team: the people who share this account, and inviting more of them.',
        ],
      },
      {
        heading: 'How Gyan works',
        items: [
          'Meeting templates: what headings a summary has. Six come with Gyan; the owner can add more.',
          'Recaps: who gets a recap email, and when.',
          'Security: two-factor sign in, when you are signed out, and what has happened on the account.',
          'Data and privacy: how long notes are kept, downloading a copy, deleting a note, or deleting your account.',
        ],
      },
      {
        heading: 'Signing out',
        items: [
          'Log out is in the Your account group, in blue, above the email you are signed in as.',
        ],
      },
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/settings-390.png'),
        alt: 'The Settings list on a phone, in two named groups. Your account holds Profile, Plan and usage, Team and Log out, which says Signed in as test.a@example.com underneath it; How Gyan works holds Integrations, Meeting templates, Recaps, Security and Data and privacy, with a hairline between rows. Each row says what it is set to right now, and the Meeting templates row says what headings a summary has, that six come with Gyan, and that you can add your own. Log out is the one row with no arrow and the one written in blue, because it does something rather than opening a screen.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/settings-1280.png'),
        alt: 'The same Settings list on a wide web window, with the navigation as a sidebar down the left. The sidebar ends in a footer holding the signed-in email address and a second Log out.',
      },
    ],
  },
  settingsProfile: {
    id: 'settingsProfile',
    title: 'Your profile',
    sentences: [
      'This page is about you, not about your account. Only you can change it.',
      'Your name is what your team sees next to the notes you make.',
      'The language you pick here is the one Gyan writes your summaries, your to-dos and its chat answers in.',
      'New notes says which kind of meeting Gyan assumes when you add one.',
    ],
    lists: [
      {
        heading: 'Good to know',
        items: [
          'You can also change the language from any note, without coming here.',
          'The template is yours, not the whole account\u2019s. A teammate can start on a different one.',
          'Changing it does not change any note you have already made.',
          'Your email is how you sign in, so it cannot be changed here. Ask us if you need to.',
          'You can change your password here. Type the new one twice, and you stay signed in.',
          'A password needs at least 8 characters.',
        ],
      },
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/settings-profile-390.png'),
        alt: 'The Profile page on a phone. A panel headed Your name holds one box with no label above it, then a panel for the email address. Below it a panel headed New notes reads "General meeting", with a line underneath saying it is the kind of meeting Gyan assumes when you add a note and that you can change it on any note, and a Change button beside it. Then the language Gyan writes in, and the password, whose three boxes each keep their own label because they look alike.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/settings-profile-1280.png'),
        alt: 'The same Profile page on a wide web window, with the New notes panel between the email and the language.',
      },
    ],
  },
  settingsPlan: {
    id: 'settingsPlan',
    title: 'Plan and usage',
    sentences: [
      'This shows which plan your account is on, and how much of it has been used.',
      'The bar is the meetings you have used this month. It starts again on the 1st.',
      'Every number here comes from your plan, so it changes by itself when your plan does.',
    ],
    lists: [
      {
        heading: 'Two different counts',
        items: [
          'Meetings are counted for the whole account. Everybody on it shares them.',
          'Meeting bot hours are counted for the whole account too, and start again on the 1st.',
          'Chat questions are counted for you alone, and start again every day.',
          'Pasted text never counts as a meeting, and still works when you are at the limit.',
          'A note that failed does not count either.',
        ],
      },
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/settings-plan-390.png'),
        alt: 'Plan and usage on a phone. One panel says Meetings used this month, 2 of 5, with a meter of five blocks and two filled, and the line 3 left. They start again on the 1st. Below it: Meeting bot hours this month, not included on this plan; Chat questions today 4 of 20; what the Free plan includes; and a greyed-out Upgrade — coming soon.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/settings-plan-1280.png'),
        alt: 'The same Plan and usage page on a wide web window.',
      },
    ],
  },
  settingsTeam: {
    id: 'settingsTeam',
    title: 'Your team',
    sentences: [
      'A team is the people who share one account. They can all read the same notes.',
      'The account owner invites people by email. Everybody else can see the team but not change it.',
      'A seat is taken by somebody on the account, and by an invite that is still waiting.',
      'When the seats are full, free one up by removing somebody or taking an invite back.',
    ],
    lists: [
      {
        heading: 'Inviting somebody',
        items: [
          'Type their email address and tap Send invite.',
          'They get an email with a link. The link only works for that address.',
          'The link stops working after 14 days. Send a new one if it runs out.',
          'Until they join, their invite is holding a seat. Take it back to free the seat.',
        ],
      },
      {
        heading: 'Removing somebody',
        items: [
          'The notes they made stay here, with the account.',
          'Their own chats go with them, because only they could ever read those.',
          'They keep their Gyan login, with a workspace of their own.',
          'You can invite them back at any time.',
        ],
      },
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/settings-team-390.png'),
        alt: 'The Team page on a phone. A panel reads 3 of 5 seats with a meter of five blocks under it, three filled and the third of them burnt orange. Below, a panel headed Invite somebody has a box reading name@company.com with no label above it and a Send invite button, then a panel of invites waiting to be accepted, then the list of made up people on the account with their roles.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/settings-team-1280.png'),
        alt: 'The same Team page on a wide web window.',
      },
    ],
  },
  // ---------------------------------------------------------------------------------------
  // Prompt 22: posting into a channel, the action item hub, and reminders.
  // ---------------------------------------------------------------------------------------

  channels: {
    id: 'channels',
    title: 'Slack and Teams',
    sentences: [
      'Gyan can put a note\u2019s summary and to-dos into one Slack or Microsoft Teams channel.',
      'The account owner connects the channel once, in Settings, then Integrations.',
      'Nothing is ever posted until somebody presses Post, unless the owner turns automatic posting on.',
      'You always see exactly what will be posted before it goes.',
    ],
    lists: [
      {
        heading: 'Connecting Slack, step by step',
        items: [
          'Open Settings, then Integrations, and scroll down to Post summaries to a channel.',
          'Press Connect Slack. Gyan sends you to Slack\u2019s own screen.',
          'Sign in to the workspace you want, if Slack asks you to.',
          'Slack shows you the one permission it is being asked for, and a box to choose a channel. Pick the channel you want notes posted into.',
          'Press Allow. You come back to Gyan and the channel is named on the page. That is the whole thing.',
          'The permission is write-only. Gyan cannot read a message, list your channels, or see who is in one.',
          'The post appears under gyan\u2019s own name.',
        ],
      },
      {
        heading: 'If Slack asks your administrator first',
        items: [
          'Many workspaces only let an administrator approve a new app. Slack says your request has been sent, and you come back to Gyan with nothing connected.',
          'That is not an error, and pressing Connect Slack again will not move it along.',
          'Somebody who administers your Slack workspace has to approve the request. Once they have, press Connect Slack again and pick your channel.',
        ],
      },
      {
        heading: 'Connecting Microsoft Teams, step by step',
        items: [
          'Teams takes four steps where Slack takes one, because Microsoft switched off the simple way of doing this in May 2026.',
          'In Teams, open Workflows from the apps down the left.',
          'Search for "Send webhook alerts to a channel" and choose it.',
          'Pick the team and the channel you want notes posted into, then press Save.',
          'Teams gives you a long web address. Copy all of it.',
          'Back in Gyan, paste it into "Paste the address from Teams", give the channel a name you will recognise, and press Save.',
          'In Teams the post shows under Microsoft\u2019s own Workflows name rather than gyan\u2019s. That is Microsoft\u2019s rule, not a setting.',
        ],
      },
      {
        heading: 'Checking you copied the whole Teams address',
        items: [
          'It is long, it starts with https:// and it has powerplatform.com in the middle of it.',
          'There is a question mark near the end with a great deal after it. All of that is part of the address.',
          'If what you pasted stops at the question mark, it is cut short and will not work. Copy it again.',
          'Some workspaces give an address on logic.azure.com instead, because Microsoft never moved them. Gyan takes either one.',
        ],
      },
      {
        heading: 'Who can connect a channel',
        items: [
          'Only the account owner. Everybody else sees the channel and the line "Only the account owner can change this."',
          'One channel for each service: one Slack channel and one Teams channel for the whole account.',
          'Disconnecting stops Gyan posting, and leaves the workflow in Teams and the app in Slack. Remove those there if you want them gone.',
        ],
      },
      {
        heading: 'What a post contains',
        items: [
          'The title, the date, how long the meeting was, the overview, the to-dos and a link to the note.',
          'Never the recording, and never the transcript.',
          'If your workspace keeps what was said out of email, a post carries only the title, the date and the link. The preview shows you that shorter version.',
        ],
      },
      {
        heading: 'Posting by itself',
        items: [
          'The account owner can turn on "Post automatically when a note is ready".',
          'Then every finished note goes to that channel with nobody pressing anything.',
          'It starts off, and connecting again never turns it back on.',
        ],
      },
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/integrations-channels-390.png'),
        alt: 'The lower part of the Integrations page on a phone, under a heading reading "Post summaries to a channel". A Slack panel shows the channel "#general" above the line "Where notes are posted", then a switch reading "Post automatically when a note is ready" showing Off, then a Disconnect button. Below it a Microsoft Teams panel, not connected, explaining that Teams takes a few more steps because Microsoft switched off the simple way in May 2026, with a blue "How do I get the address?" link and two boxes to paste the address and name the channel.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/integrations-channels-1280.png'),
        alt: 'The same two panels on a wide web window, with the sidebar down the left.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/channel-post-390.png'),
        alt: 'A panel sliding up over a note on a phone, headed "Post to a channel". Inside it a bordered box begins with the quiet line "This is what will be posted" and then shows the real message: the title "Weekly team check-in", the line "Sun 15 Nov \u00b7 48 min", a paragraph of the overview, a heading reading Action items with two bulleted to-dos each followed by the person it is for in grey, and a blue "Open in gyan" line. Under the box a wide blue button reads "Post to #general", with a quiet Cancel link below it.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/channel-post-1280.png'),
        alt: 'The same panel on a wide web window, where it comes in from the right instead of up from the bottom, with the note behind it.',
      },
    ],
  },

  actionItems: {
    id: 'actionItems',
    title: 'Action items',
    sentences: [
      'Every to-do from every note, in one list.',
      'A to-do appears here when somebody agrees to something in a meeting.',
      'Tick one off, or change who it is for and when it is due.',
      'Open it from the card at the top of Home.',
    ],
    lists: [
      {
        heading: 'Narrowing the list',
        items: [
          'Open: everything still to do. Mine: only the ones pointed at you.',
          'Due soon: the ones with a date coming up. Overdue: the ones that have gone past.',
          'Done: the ones already ticked.',
          'What you picked is kept in the web address, so a refresh or a saved link opens the same list.',
        ],
      },
      {
        heading: 'Who a to-do is for',
        items: [
          'Gyan writes down the name somebody SAID in the meeting, like "Priya". That name never changes.',
          'You can also pick a real person from your account, and that is who gets reminded.',
          'A to-do with nobody picked is reminded to whoever made the note.',
          'You can only pick somebody who is on your account, because a reminder has to reach a real address.',
        ],
      },
      {
        heading: 'One thing worth knowing',
        items: [
          'If you write a note up again under another template, Gyan keeps the owner and the date you typed.',
          'It can only do that for a to-do whose words came back the same.',
          'If the AI words one differently the second time, it is a new to-do, and your owner and date are not carried over.',
        ],
      },
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/action-items-390.png'),
        alt: 'A phone screen headed "Action items" with a Home link above it. Under the title a wrapped row of pills reading Open, Mine, Due soon, Overdue and Done, with Open lit. Then a count line, then a list of to-dos: each has a tick box on the left, the to-do in white, and a quieter second line with the person it is for, when it is due, and the meeting it came from. An overdue one has an orange bar down its left edge and its date is in red.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/action-items-1280.png'),
        alt: 'The same list on a wide web window, with the sidebar down the left and the pills all on one line.',
      },
    ],
  },

  settingsReminders: {
    id: 'settingsReminders',
    title: 'Reminders',
    sentences: [
      'Gyan can email you about to-dos that are due soon or overdue.',
      'It can also send one email a week listing everything still open.',
      'These are yours alone. Nobody else on your workspace is affected by what you choose here.',
      'Both start switched off.',
    ],
    lists: [
      {
        heading: 'What you can set',
        items: [
          'Remind me about to-dos due soon: an email the morning something is due, and again if it goes past.',
          'Weekly summary: every Monday morning, everything still waiting.',
          'What hour they arrive, and which time zone that hour is read in.',
        ],
      },
      {
        heading: 'Which to-dos you are told about',
        items: [
          'The ones pointed at you.',
          'And the ones on notes you made that nobody has been picked for.',
          'If your workspace keeps what was said out of email, a reminder says how many things are waiting and does not list them.',
        ],
      },
      {
        heading: 'Stopping them',
        items: [
          'Every reminder has a link at the bottom that turns them off.',
          'That link needs no sign in, so it works wherever you read your email.',
          'It only ever turns them off. Turning them back on is this screen.',
        ],
      },
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/reminders-390.png'),
        alt: 'A phone screen headed "Reminders" with a Settings link above it. A line says these are yours and nobody else is affected. A panel reports that gyan is not sending any reminders. Below it two switches, both off, for to-dos due soon and a weekly summary. Then a row of hour pills reading 6 am, 8 am, midday and 5 pm with 8 am lit, and a wrapped row of place names for the time zone.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/reminders-1280.png'),
        alt: 'The same settings on a wide web window, with the sidebar down the left.',
      },
    ],
  },

  settingsIntegrations: {
    id: 'settingsIntegrations',
    title: 'Integrations',
    sentences: [
      'Connect Google Calendar or Outlook and Gyan can send a notetaker to meetings in your calendar. Further down the same page you can connect a Slack or Microsoft Teams channel, which has its own help.',
      'Gyan can only read your calendar. It can never change, move or delete anything in it.',
      'Nothing about a meeting is saved. Gyan reads the title, the time and who is invited each time you open the list, and keeps only which meetings you turned on.',
      'By default nothing is recorded until you turn that meeting on yourself.',
    ],
    lists: [
      {
        heading: 'Connecting your calendar, step by step',
        items: [
          'Open Settings, then Integrations.',
          'Press Connect Google Calendar or Connect Outlook.',
          'Google or Microsoft asks you to sign in, then shows exactly what Gyan is asking for. It is read-only: there is nothing in the request that could change your calendar.',
          'Say yes. You come back to Gyan with the calendar named on the page.',
          'Open Upcoming meetings. Your next four weeks are listed, and every one of them is switched off.',
          'Turn on the meeting you want a notetaker at. Nothing is recorded until you do.',
        ],
      },
      {
        heading: 'If the Connect buttons are grey',
        items: [
          'The page says "Meeting bot is switched off for this account." Nothing you can press will change that, and nothing is broken.',
          'Sending a notetaker into a meeting records everybody in it, so it is switched on for an account deliberately rather than by whoever finds the page first.',
          'If you are not the account owner, ask them. If you are, ask Gyan to turn it on for your account.',
          'Everything else on this page still works while it is off, including Slack and Microsoft Teams.',
        ],
      },
      {
        heading: 'Who can do what',
        items: [
          'A calendar belongs to the person who connected it. Anybody on the account can connect their own.',
          'Nobody can see or use anybody else\u2019s calendar, and that includes the account owner.',
          'A Slack or Teams channel is the other way round: only the account owner can connect one, and the whole account shares it.',
        ],
      },
      {
        heading: 'When Gyan joins by itself',
        items: [
          'Only meetings I turn on: nothing is recorded until you say so. This is the safest setting and the one you start with.',
          'Meetings I organise: Gyan joins any meeting with a video link that you set up. Meetings other people invite you to are left alone.',
          'Every meeting with a video link: Gyan joins them all, including ones other people set up.',
          'The last two ask you to confirm a notice first, once. They record meetings you have not looked at one by one, so it is worth reading.',
        ],
      },
      {
        heading: 'Meetings to leave alone',
        items: [
          'Skip words: any meeting whose title contains one of your words is never joined. Capital letters make no difference.',
          'Skip meetings with no outside guests: leaves alone the meetings where everybody invited has the same email ending as you.',
          'Both of these only ever stop Gyan recording. Neither can make it record something.',
          'Turning one meeting off in Upcoming meetings beats everything here.',
        ],
      },
      {
        heading: 'Disconnect',
        items: [
          'Removes Gyan\u2019s access to your calendar and deletes which meetings you had turned on.',
          'Any notetaker already booked for a future meeting is cancelled.',
          'Notes you have already made are kept.',
        ],
      },
      {
        heading: 'If Google says your calendar has disconnected',
        items: [
          'Google ends the connection after seven days while Gyan is still in testing with Google. Connecting again gives you another week.',
          'This stops as soon as Gyan is published to production. It does not wait for Google to finish the review.',
          'Outlook does not do this. An Outlook connection lasts until you disconnect it or change your password.',
        ],
      },
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/integrations-390.png'),
        alt: 'The Integrations page on a phone before anything is connected, with Connect Google Calendar and Connect Outlook buttons.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/integrations-1280.png'),
        alt: 'The same Integrations page on a wide web window.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/integrations-connected-390.png'),
        alt: 'The Integrations page with a Google Calendar account connected, showing the three auto-join rules, the skip words box and a Disconnect button.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/integrations-connected-1280.png'),
        alt: 'The same connected Integrations page on a wide web window.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/integrations-consent-390.png'),
        alt: 'The notice Gyan asks you to confirm before it joins meetings by itself, with five lines and a tick box.',
      },
    ],
  },

  upcoming: {
    id: 'upcoming',
    title: 'Upcoming meetings',
    sentences: [
      'Every meeting in your calendar that a notetaker could join, for the next four weeks.',
      'Turn one on and Gyan joins it at the right time by itself. You do not have to be there.',
      'Everybody in the meeting sees the notetaker by name, and it says in the chat that it is recording.',
      'Turning a meeting off here always wins, even when one of your rules would have joined it.',
    ],
    lists: [
      {
        heading: 'What each meeting shows',
        items: [
          'When it is, which is how most people find the one they are looking for.',
          'What it is called, and whether you set it up.',
          'Which platform, and how many people are invited, including how many are from outside.',
          'One line saying whether Gyan will record it, and why.',
        ],
      },
      {
        heading: 'Why a meeting might not be listed',
        items: [
          'It has no video link. Gyan only lists meetings a notetaker could actually join.',
          'It is more than four weeks away.',
          'It has already started. Gyan leaves a meeting under way exactly as it is.',
          'It is not on your main calendar. Gyan reads one calendar, the main one on the account you connected.',
        ],
      },
      {
        heading: 'If the meeting moves or is cancelled',
        items: [
          'Move it and the notetaker moves with it. You do not have to do anything.',
          'Cancel it and the notetaker is cancelled too.',
          'If a notetaker is already in the call, open the note and press Stop recording.',
        ],
      },
      {
        heading: 'If a meeting says it is waiting',
        items: [
          'It means you turned it on and Gyan had no meeting bot hours left at that moment.',
          'Your choice is kept. Gyan books the notetaker when your calendar next changes and there is room.',
          'Press Try now to ask again straight away, after freeing up hours.',
          'Turn the switch off if you have changed your mind. That always wins.',
        ],
      },
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/upcoming-390.png'),
        alt: 'The Upcoming meetings list on a phone. Each meeting is a panel giving when it is, its title, the platform and who is in it, with On or Off and a switch on the right-hand end of the same line. Under each one a plain sentence says what will happen, such as Not recording: you have not turned this meeting on.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/upcoming-1280.png'),
        alt: 'The same Upcoming meetings list on a wide web window.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/upcoming-scheduled-390.png'),
        alt: 'One meeting with its Record switch on, an orange left edge, and a Cancel the notetaker button.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/upcoming-scheduled-1280.png'),
        alt: 'The same booked meeting on a wide web window.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/upcoming-empty-390.png'),
        alt: 'The Upcoming meetings screen with no meetings to show, explaining that Gyan only lists meetings with a video link.',
      },
    ],
  },

  settingsSecurity: {
    id: 'settingsSecurity',
    title: 'Security',
    sentences: [
      'This page makes your account harder to get into, and shows what has happened on it.',
      'Two-factor sign in asks for a 6-digit code from an app on your phone, as well as your password. A stolen password is then not enough on its own.',
      'Gyan signs you out if you walk away and do nothing for a while. Reading, typing and uploading all count as using it.',
      'The record at the bottom cannot be changed or deleted by anybody, including Gyan. Only the account owner can see it.',
    ],
    lists: [
      {
        heading: 'What the record keeps',
        items: [
          'Signing in.',
          'Opening, exporting, emailing and deleting a note.',
          'Changes to the team, and changes to these settings.',
          'It never keeps the words of a meeting. Only what happened, to which note, and when.',
        ],
      },
      {
        heading: 'If you lose the phone with your authenticator app',
        items: [
          'Email gyan@gyantechai.com from the address you sign in with. We will switch the code off so you can get back in.',
          'Keep the typed code somewhere safe when you set it up. With it you can add the app to a new phone yourself, with nobody\u2019s help.',
          'Do not ask to be removed from the team and invited again. That works, but you would lose your own chats.',
        ],
      },
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/settings-security-390.png'),
        alt: 'The Security page on a phone: two-factor sign in, the automatic sign out time, and the record of what has happened.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/settings-security-1280.png'),
        alt: 'The same Security page on a wide web window.',
      },
    ],
  },

  settingsData: {
    id: 'settingsData',
    title: 'Data and privacy',
    sentences: [
      'This page decides how long Gyan keeps your notes, what its emails may carry, and how to take a copy or delete something.',
      'You can download everything Gyan holds about you as one file, whenever you want.',
      'Deleting a note removes its recording, its transcript, its summary, its to-dos and its chat.',
      'Deleting your account removes everything you made, and lists the few records that stay and why.',
    ],
    lists: [
      {
        heading: 'How long notes are kept',
        items: [
          'For ever, or 30, 90 or 365 days. Only the account owner can change it.',
          'Notes older than the time you pick are deleted on their own, with their recordings.',
          'Keeping less is safer if anything ever goes wrong. Nothing comes back once it is gone.',
        ],
      },
      {
        heading: 'What recap emails carry',
        items: [
          'The whole summary, or a link only.',
          'An email sits in an inbox, gets forwarded and syncs to phones, so some workspaces would rather send only a link.',
          'With a link only, what was said never leaves Gyan.',
        ],
      },
      {
        heading: 'Downloading a copy of everything',
        items: [
          'One file holding every note on this workspace, with its transcript, summary and to-dos.',
          'Your own chats are in it. Nobody else\u2019s are, even on a shared account.',
          'The recordings are in it too. A recording too big to fit is listed with its own link instead.',
          'The download link works for one hour. Ask again any time for a fresh one.',
        ],
      },
      {
        heading: 'Before you delete a note',
        items: [
          'It does not give you the meeting back this month. It was already counted.',
          'Only the person who made a note, or the account owner, can delete it.',
          'A note somebody else made has no Delete button, and says why.',
          'The ten newest notes are listed, with how many you have in all. Show more brings twenty more.',
        ],
      },
      {
        heading: 'Before you delete your account',
        items: [
          'If other people are still on your account, remove them on the Team page first.',
          'You have to type DELETE, so it cannot happen by accident.',
          'A few records stay: what happened on the account, a line for each email sent, and what each AI call cost. The screen lists them with the reason. None holds a word anybody said.',
          'If you are on somebody else\u2019s team, the notes you made stay with them.',
        ],
      },
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/settings-data-390.png'),
        alt: 'Data and privacy on a phone: how long notes are kept, what recap emails carry, downloading a copy, then "12 notes, showing the 10 newest" above ten made up notes each with a Delete button, a Show more button, and a red Delete account panel.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/settings-data-1280.png'),
        alt: 'The same Data and privacy page on a wide web window.',
      },
    ],
  },
  accessCode: {
    id: 'accessCode',
    title: 'Access codes',
    sentences: [
      'Gyan is invite-only while we are testing it, so the sign-up screen asks for a code.',
      'Type the code we sent you into the box at the top, then fill in your email and password as usual. Capital letters do not matter, and you can leave the GYAN- off if you like.',
      'If the code does not work, check it against the message we sent you. We cannot tell you why a code failed, so the same message covers every reason.',
      'No code? Tap "No code? Join the waitlist" under the box and leave us your email.',
    ],
    lists: [
      {
        heading: 'If you are signing up with Google',
        items: [
          'Put the code in the box, then tap Continue with Google. You do not need to fill in Email or Password at all.',
          'Pick any Google account you like. The code is not tied to one particular address.',
          'If you tap Continue with Google without a code, you will be signed in and then asked for the code on a screen of its own. Typing it there does exactly the same thing.',
        ],
      },
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/signup-code-390.png'),
        alt: 'The Sign up screen on a phone with the access code box. The gyan mark and name lead the screen, then Create your account and Free to start. The panel below starts with a box labelled Access code showing GYAN-XXXXXXXXXX in a monospaced face, with the line Gyan is invite-only while we are testing under it and a blue link reading No code? Join the waitlist. The Email and Password boxes follow, then a glowing blue Sign up button.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/signup-code-1280.png'),
        alt: 'The same Sign up screen with the access code box on a wide web window. The column keeps its narrow width and sits in the middle of the page.',
      },
    ],
  },
  waitlist: {
    id: 'waitlist',
    title: 'The waitlist',
    sentences: [
      'Gyan is invite-only while we are testing it. If you do not have a code, leave your email here and we will send you one.',
      'Telling us what kind of meetings you have is optional, but it helps us decide who to invite next.',
      'We only use your email to send you a code. Nothing is created and you have no account yet.',
      'We cannot say how long it will take. We invite people as places open, so watch your inbox, and have a look in your spam folder.',
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/waitlist-390.png'),
        alt: 'The waitlist screen on a phone. The heading reads Gyan is invite-only while it is being tested, with the line Tell us a little and we will email you a code when a place opens. A panel holds an Email box, a taller box labelled Why would you like Gyan with a grey example question inside it, the line Optional but it helps us decide who to invite next, a glowing blue Join the waitlist button, and the quiet line Your email is only used to send you a code. Already have an account? Log in sits at the bottom.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/waitlist-1280.png'),
        alt: 'The same waitlist screen on a wide web window, the column centred rather than stretched across the page.',
      },
    ],
  },
  grantEnding: {
    id: 'grantEnding',
    title: 'When a free plan ends',
    sentences: [
      'Sometimes we put an account on a paid plan free of charge, for a set number of months. The panel at the top of Plan and usage says which plan, and the date it ends.',
      'We email you 7 days before it ends, and again on the morning it ends.',
      'Nothing is deleted when it ends. Every note you have made stays exactly where it is, and you can still read it, search it, export it and share it.',
      'Everybody on the account keeps their login too. Nobody is removed.',
    ],
    lists: [
      {
        heading: 'What does change',
        items: [
          'The account goes back to the Free plan, so you can make fewer new notes each month.',
          'You cannot add another person to the account until you are on a paid plan again. The people already on it stay.',
          'Nothing is charged to you, ever. There is no card on the account and nothing renews.',
        ],
      },
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/settings-plan-grant-390.png'),
        alt: 'Plan and usage on a phone, with a free plan that is nearly over. The first panel reads Pro, Free until Jan 2 2027, Given by Gyan not paid for, then 3 days left in soft red, then the lines When it ends this account goes back to the Free plan. Every note stays, and everybody on the account keeps their login. The meetings meter below it reads 2 of 50 because the granted plan is the one in force.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/settings-plan-grant-1280.png'),
        alt: 'The same Plan and usage screen on a wide web window, the panels in one centred column.',
      },
    ],
  },
  signUp: {
    id: 'signUp',
    title: 'Sign up',
    sentences: [
      'Type your email. We use it to log you in and to send you a link to confirm it.',
      'Pick a password with at least 12 characters. Only you should know it. Tap Show inside the box to read back what you have typed, and Gyan counts you down to a long enough one.',
      'Tap Sign up. We may email you a link. Open it, then come back and log in. Or tap Continue with Google under the panel and use the account you already have, with no password to pick and nothing to confirm.',
      'No email after a few minutes? Look in your spam folder, check the spelling of your email, then try again.',
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/signup-390.png'),
        alt: 'The Sign up screen on a phone. The Gyan mark and the name gyan lead the screen, large, with the line Records your conversations and writes them up under them. Create your account sits below in a smaller heading, then Free to start, then one panel holding an Email box, a Password box, the line At least 12 characters, and a glowing blue Sign up button. Under the panel a hairline rule with the word or in the middle separates it from a plain glass Continue with Google button. Already have an account? Log in sits below that.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/signup-1280.png'),
        alt: 'The same Sign up screen on a wide web window. The column keeps its narrow width and sits in the middle of the page rather than stretching across it.',
      },
    ],
  },
  logIn: {
    id: 'logIn',
    title: 'Log in',
    sentences: [
      'Type the email and password you signed up with. Tap Show inside the password box to read back what you have typed.',
      'Tap Log in, or Continue with Google under the panel if that is the account you made. Either way you land on your Home screen.',
      'Forgot your password? Tap the link above the Log in button. Gyan emails you a code to get back in.',
      'Did you never get the confirmation email? Check your spam folder. Then sign up again with the same email to get a new one.',
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/login-390.png'),
        alt: 'The Log in screen on a phone. The Gyan mark and the name gyan lead the screen, large, with the line Records your conversations and writes them up under them. Welcome back sits below in a smaller heading, then Log in to see your notes, then one panel holding an Email box, a Password box, a pale blue Forgot your password? link aligned to the right, and a glowing blue Log in button under it. Beneath the panel a hairline rule with the word or in the middle separates it from a plain glass Continue with Google button. New to Gyan? Sign up sits below that.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/login-1280.png'),
        alt: 'The same Log in screen on a wide web window. The column keeps its narrow width and sits in the middle of the page rather than stretching across it.',
      },
    ],
  },
  forgotPassword: {
    id: 'forgotPassword',
    title: 'Forgot your password',
    sentences: [
      'Type the email you signed up with and tap Send me a code.',
      'Gyan emails you a short code. Type it in, pick a new password, and type it twice.',
      'That signs you in straight away. The old password stops working.',
      'No email after a few minutes? Look in your spam folder, check the spelling, then tap Send another code under the button.',
    ],
    lists: [
      {
        heading: 'If it will not work',
        items: [
          // ONE HOUR IS A SETTING, NOT A FACT ABOUT THE CODE. It is Supabase's Email OTP
          // Expiration, 3600 seconds as read off the dashboard on 2026-12-15. If that is ever
          // changed, this line and the reset email are the two places a number is written
          // down; docs/testing/prompt-18.md lists both so they can be found again.
          'The code only works once, and only for an hour. Ask for a new one.',
          'Gyan never says whether an email has an account. That is on purpose, so nobody can use this screen to find out who uses Gyan.',
          'Too many tries in a row and Gyan asks you to wait a few minutes.',
        ],
      },
    ],
    images: [
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/forgot-password-390.png'),
        alt: 'The Forgot your password screen on a phone. The Gyan mark and the name gyan lead the screen, large, with the line Records your conversations and writes them up under them. Forgot your password? sits below in a smaller heading, then Type your email and Gyan will send you a code, then one panel holding an Email box and a glowing blue Send me a code button. Remembered it? Log in sits below.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/forgot-password-code-390.png'),
        alt: 'The same screen on a phone after the code has been sent, now headed Check your email, with Type the code, then pick a new password under it. The panel opens with a green line saying that if that address has a Gyan account a code is on its way, then a box for the code from the email, a New password box with At least 12 characters under it, a New password again box, a glowing blue Set my new password button, and Send another code as a line of pale blue words centred beneath it. Wrong email? Use a different one sits below the panel.',
      },
      {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        source: require('../../docs/help/images/forgot-password-1280.png'),
        alt: 'The same Forgot your password screen on a wide web window. The column keeps its narrow width and sits in the middle of the page rather than stretching across it.',
      },
    ],
  },
};

export function getHelp(id: string): HelpEntry | undefined {
  return HELP[id];
}
