import type { DrillSession, Question } from "@/lib/domain";

/** Historical sessions may predate embedded queues. Every available reference must still be unique. */
export function sessionReferenceIssue(
  session: Pick<DrillSession, "questionIds" | "responses" | "retryQuestionId">,
  questions?: readonly Question[]
): "questions" | "responses" | undefined {
  if (!Array.isArray(session.questionIds)) return "questions";
  const ids = new Set(session.questionIds);
  if (ids.size !== session.questionIds.length) return "questions";
  if (questions !== undefined) {
    if (!Array.isArray(questions) || questions.length !== ids.size) return "questions";
    const queued = new Set(questions.map((question) => question?.id));
    if (queued.size !== ids.size || session.questionIds.some((id) => !queued.has(id))) return "questions";
  }
  if (!Array.isArray(session.responses)) return "responses";
  const answered = new Set<string>();
  for (const response of session.responses) {
    if (!ids.has(response?.questionId) || answered.has(response.questionId)) return "responses";
    answered.add(response.questionId);
  }
  if (session.retryQuestionId !== undefined &&
      session.retryQuestionId !== session.questionIds.find((id) => !answered.has(id))) return "questions";
  return undefined;
}
