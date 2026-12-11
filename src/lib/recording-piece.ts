/**
 * What one piece of a recording is, on the two kinds of machine Gyan records on.
 *
 * WHY THIS IS ITS OWN FILE. Both halves of the piece store (`recording-store.ts` and
 * `.web.ts`) and the queue that sends them (`recording-upload.ts`) need these two names, and
 * putting them in the queue would mean the stores import the queue and the queue imports the
 * stores. Two types and no code is the cheapest way to break that circle.
 *
 * WHY TWO TYPES AND NOT ONE. They are different questions, and collapsing them hides a real
 * difference between a browser and a phone:
 *
 *   - A browser's recorder hands over a `Blob` of bytes already in memory, and that same Blob is
 *     both what gets written down and what gets uploaded.
 *   - A phone's recorder hands over nothing until it stops, and then one whole file. The pieces
 *     are read out of that file as raw bytes (`Uint8Array`), written to small files of their own,
 *     and uploaded by their path. Bytes go IN; a path comes OUT.
 *
 * So `Piece` is what a recorder produces and `Sendable` is what `uploadFile` accepts, and on a
 * phone they are genuinely not the same thing.
 */

/** What a recorder hands over for one piece, to be written down before it is uploaded. */
export type Piece = Blob | Uint8Array;

/** What `src/lib/upload.ts` can send. A browser sends bytes; a phone sends a file path. */
export type Sendable = Blob | { uri: string };
