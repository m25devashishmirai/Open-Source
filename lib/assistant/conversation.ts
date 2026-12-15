export interface ConversationTurn {
  role: "user" | "assistant";
  text: string;
}

export const MAX_USER_QUESTION_CHARS = 1000;
export const MAX_RECENT_TURNS = 6;
export const MAX_TURN_CHARS = 1200;
export const MAX_TOTAL_HISTORY_CHARS = 3600;
export const MAX_INCOMING_TURN_CHARS = 8000;

/**
 * Condenses an oversized conversation turn without cutting in the middle of a sentence
 * whenever sentence boundaries exist. Preserves the opening statement/verdict and
 * concluding verdict or key evidence.
 */
export function condenseTurnText(rawText: string, maxChars = MAX_TURN_CHARS): string {
  const cleaned = rawText.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
  if (cleaned.length <= maxChars) return cleaned;

  const sentences = cleaned
    .split(/(?<=[.!?])\s+(?=[A-Z0-9*`#])|\n{2,}/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length <= 1) {
    const slice = cleaned.slice(0, maxChars - 1);
    const lastSpace = slice.lastIndexOf(" ");
    return `${(lastSpace > maxChars * 0.6 ? slice.slice(0, lastSpace) : slice).trim()}…`;
  }

  const head: string[] = [];
  const tail = sentences[sentences.length - 1];
  const tailBudget = tail.length <= Math.floor(maxChars * 0.35) ? tail.length + 5 : 0;
  const headBudget = maxChars - tailBudget;

  let used = 0;
  for (let i = 0; i < sentences.length - (tailBudget > 0 ? 1 : 0); i++) {
    const candidate = sentences[i];
    const sep = head.length > 0 ? 1 : 0;
    if (used + sep + candidate.length <= headBudget) {
      head.push(candidate);
      used += sep + candidate.length;
    } else {
      break;
    }
  }

  if (head.length === 0) {
    return `${sentences[0].slice(0, maxChars - 1).trim()}…`;
  }

  if (tailBudget > 0 && !head.includes(tail)) {
    return `${head.join(" ")} … ${tail}`;
  }
  return head.join(" ");
}

/**
 * Normalizes and bounds recent conversation turns consistently across frontend and backend
 * so long assistant responses (e.g., 612+ chars) never break validation.
 */
export function normalizeConversationTurns(
  turns: ReadonlyArray<{ role: "user" | "assistant"; text: string }>,
  options?: {
    maxTurns?: number;
    maxTurnChars?: number;
    maxTotalChars?: number;
  },
): ConversationTurn[] {
  const maxTurns = options?.maxTurns ?? MAX_RECENT_TURNS;
  const maxTurnChars = options?.maxTurnChars ?? MAX_TURN_CHARS;
  const maxTotalChars = options?.maxTotalChars ?? MAX_TOTAL_HISTORY_CHARS;

  const recent = turns
    .filter((t) => (t.role === "user" || t.role === "assistant") && typeof t.text === "string")
    .map((t) => ({
      role: t.role,
      text: condenseTurnText(t.text, maxTurnChars),
    }))
    .filter((t) => t.text.length > 0)
    .slice(-maxTurns);

  // Enforce total history budget by trimming oldest turns first,
  // while always keeping at least the most recent turn.
  let total = recent.reduce((sum, t) => sum + t.text.length, 0);
  while (total > maxTotalChars && recent.length > 1) {
    const dropped = recent.shift();
    if (dropped) total -= dropped.text.length;
  }

  if (recent.length === 1 && recent[0].text.length > maxTotalChars) {
    recent[0] = {
      role: recent[0].role,
      text: condenseTurnText(recent[0].text, maxTotalChars),
    };
  }

  return recent;
}
