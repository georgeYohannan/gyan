/**
 * Keeping the pieces of a recording on the person's own computer until they are uploaded.
 *
 * PHONES: not needed and not built. Recording a meeting from the browser only happens on a
 * computer (see browser-capture.ts), so there is nothing here to keep. Same shape as the web
 * version so the screen does not have to care.
 */

/* eslint-disable @typescript-eslint/no-unused-vars -- same shape as the web version */

export const canKeepParts = false;

export async function keepPart(_meetingId: string, _index: number, _part: Blob): Promise<void> {}

export async function forgetPart(_meetingId: string, _index: number): Promise<void> {}

export async function waitingParts(_meetingId: string): Promise<{ index: number; part: Blob }[]> {
  return [];
}

export async function forgetRecording(_meetingId: string): Promise<void> {}
