/** Legacy storage keys are opaque; response ownership is the session/question pair. */
export function responseIdentity(sessionId: string, questionId: string): string {
  return JSON.stringify([sessionId, questionId]);
}

export function storedResponseId(sessionId: string, questionId: string): string {
  return `response:${responseIdentity(sessionId, questionId)}`;
}
import type { StoredUserResponse } from "@/lib/storage/appStorageTypes";
import { compareAbsoluteTimestamps } from "@/lib/storage/storedTimestamps";


export function responsesByIdentity(responses: readonly StoredUserResponse[]): Map<string, StoredUserResponse> {
  const indexed = new Map<string, StoredUserResponse>();
  for (const response of responses) {
    const key = responseIdentity(response.sessionId, response.questionId);
    const current = indexed.get(key);
    const chronology = current === undefined ? 0 : compareAbsoluteTimestamps(response.submittedAt, current.submittedAt);
    if (current === undefined || chronology > 0 || (chronology === 0 && response.id < current.id)) indexed.set(key, response);
  }
  return indexed;
}
