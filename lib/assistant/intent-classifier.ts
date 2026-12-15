import { detectDecisionType, type DecisionType } from "./recommendation-engine";

export type AssistantIntent =
  | "greeting"
  | "farewell"
  | "gratitude"
  | "help"
  | "direct_metric"
  | "decision_recommendation"
  | "repository_summary"
  | "analytical_explanation"
  | "follow_up"
  | "complex_reasoning"
  | "unsupported";

export type DirectMetricKey =
  | "health_score"
  | "coverage"
  | "stars"
  | "forks"
  | "watchers"
  | "language"
  | "license"
  | "created_at"
  | "commits"
  | "contributors_count"
  | "top_contributors"
  | "bus_factor"
  | "issue_response"
  | "issue_resolution"
  | "pr_merge"
  | "releases_count"
  | "latest_release"
  | "release_cadence"
  | "available_metrics"
  | "missing_metrics"
  | "zero_score_meaning";

export interface ClassificationResult {
  intent: AssistantIntent;
  normalizedText: string;
  questionText: string;
  metricKey?: DirectMetricKey;
  decisionType?: DecisionType;
  classificationMs: number;
}

const GREETING_RE = /^(h+i+|h+e+y+|h+e+l+o+|yo+|sup|good\s+(morning|afternoon|evening|day))$/i;
const LEADING_GREETING_RE =
  /^(?:h+i+|h+e+y+|h+e+l+o+|yo+|good\s+(?:morning|afternoon|evening|day))[\s,!.:;-]+(.+)$/i;
const FAREWELL_RE = /^(bye+|goodbye|see\s+ya|see\s+you|take\s+care|cya|later)$/i;
const GRATITUDE_RE =
  /^(thanks|thank\s+you|thx|ty|tysm|many\s+thanks|appreciate\s+it|cheers)$/i;
const HELP_RE =
  /^(help|who\s+are\s+you|what\s+can\s+you\s+do|what\s+do\s+you\s+do|capabilities|how\s+to\s+use)$/i;
const FOLLOW_UP_RE =
  /^(why\??|how\s+so\??|more\s+details?|tell\s+me\s+more|explain\s+more|elaborate|and\??|what\s+else\??)$/i;
const UNSUPPORTED_RE =
  /\b(api\s*key|password|secret|env\s*var|environment\s*variable|token|hack|exploit|weather|recipe)\b/i;

export function normalizeQuestionText(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[!?.]+$/g, "")
    .trim()
    .toLowerCase();
}

function detectDirectMetric(q: string): DirectMetricKey | undefined {
  if (/\b(zero\s+score|score\s+of\s+0|score\s+0|0\/100|mean\s+when.*zero|zero\s+mean)\b/.test(q)) {
    return "zero_score_meaning";
  }
  if (/\b(missing\s+(data|metric|metrics|signal|signals)|unavailable\s+(data|metric|metrics)|what\s+data\s+is\s+missing)\b/.test(q)) {
    return "missing_metrics";
  }
  if (/\b(available\s+(metric|metrics|signal|signals)|which\s+metrics\s+are\s+available)\b/.test(q)) {
    return "available_metrics";
  }
  if (/\b(metric\s+coverage|coverage\s+percent|how\s+much\s+coverage)\b/.test(q)) {
    return "coverage";
  }
  if (/\b(why|improve|better|low|affect|affects|affecting|compare|vs|versus)\b/.test(q)) {
    // Analytical explanations or comparisons are handled by analytical_explanation / model
    return undefined;
  }
  if (/\b(health\s+score|overall\s+score|what\s+is\s+the\s+score|score)\b/.test(q) && !/\bissue\b|\bcontributor\b|\brelease\b/.test(q)) {
    return "health_score";
  }
  if (/\b(how\s+many\s+stars|star\s+count|stars)\b/.test(q)) return "stars";
  if (/\b(how\s+many\s+forks|fork\s+count|forks)\b/.test(q)) return "forks";
  if (/\b(watchers|subscribers)\b/.test(q)) return "watchers";
  if (/\b(primary\s+language|programming\s+language|what\s+language|written\s+in)\b/.test(q)) {
    return "language";
  }
  if (/\blicense\b/.test(q)) return "license";
  if (/\b(created|creation\s+date|how\s+old|when\s+was\s+it\s+created)\b/.test(q)) {
    return "created_at";
  }
  if (/\b(commit\s+count|how\s+many\s+commits|commits\s+in\s+12|weekly\s+commits)\b/.test(q)) {
    return "commits";
  }
  if (/\b(bus\s+factor|concentration|maintains\s+most|who\s+maintains)\b/.test(q)) {
    return "bus_factor";
  }
  if (/\b(top\s+contributors|most\s+contributions|leading\s+contributors)\b/.test(q)) {
    return "top_contributors";
  }
  if (/\b(how\s+many\s+contributors|contributor\s+count|contributors)\b/.test(q)) {
    return "contributors_count";
  }
  if (/\b(issue\s+resolution|closing\s+time|time\s+to\s+close|closed\s+issues)\b/.test(q)) {
    return "issue_resolution";
  }
  if (/\b(issues?\s+answered|first\s+response|issue\s+response|how\s+quickly\s+are\s+issues)\b/.test(q)) {
    return "issue_response";
  }
  if (/\b(pull\s+requests?|pr\s+merge|merge\s+time|merge\s+rate|prs?\s+take)\b/.test(q)) {
    return "pr_merge";
  }
  if (/\b(latest\s+release|newest\s+release|last\s+release|current\s+version)\b/.test(q)) {
    return "latest_release";
  }
  if (/\b(release\s+cadence|release\s+interval|how\s+often.*release)\b/.test(q)) {
    return "release_cadence";
  }
  if (/\b(how\s+many\s+releases|release\s+count|releases\s+in\s+12)\b/.test(q)) {
    return "releases_count";
  }
  return undefined;
}

export function classifyIntent(rawInput: string, hasHistory = false): ClassificationResult {
  const start = typeof performance !== "undefined" ? performance.now() : Date.now();
  const trimmed = rawInput.trim();
  const normalized = normalizeQuestionText(trimmed);

  const finish = (
    intent: AssistantIntent,
    questionText = trimmed,
    metricKey?: DirectMetricKey,
    decisionType?: DecisionType,
  ): ClassificationResult => ({
    intent,
    normalizedText: normalizeQuestionText(questionText),
    questionText,
    metricKey,
    decisionType,
    classificationMs: Math.max(0, (typeof performance !== "undefined" ? performance.now() : Date.now()) - start),
  });

  if (!normalized) return finish("unsupported", trimmed);
  if (GREETING_RE.test(normalized)) return finish("greeting", trimmed);
  if (FAREWELL_RE.test(normalized)) return finish("farewell", trimmed);
  if (GRATITUDE_RE.test(normalized)) return finish("gratitude", trimmed);
  if (HELP_RE.test(normalized)) return finish("help", trimmed);

  // Strip leading greeting if followed by an actual question (e.g. "Hi, why is the score low?")
  let effective = trimmed;
  const leadingMatch = LEADING_GREETING_RE.exec(trimmed);
  if (leadingMatch && leadingMatch[1].trim().length > 0) {
    effective = leadingMatch[1].trim();
  }
  const effectiveNorm = normalizeQuestionText(effective);

  if (UNSUPPORTED_RE.test(effectiveNorm)) {
    return finish("unsupported", effective);
  }

  if (FOLLOW_UP_RE.test(effectiveNorm) && hasHistory) {
    return finish("follow_up", effective);
  }

  const decisionType = detectDecisionType(effectiveNorm);
  if (decisionType) {
    return finish("decision_recommendation", effective, undefined, decisionType);
  }

  const metricKey = detectDirectMetric(effectiveNorm);
  if (metricKey) {
    return finish("direct_metric", effective, metricKey);
  }

  if (/\b(summarize|summary|overview|tell\s+me\s+about\s+(this|the)\s+repo|how\s+is\s+(this|the)\s+repo\s+doing)\b/.test(effectiveNorm)) {
    return finish("repository_summary", effective);
  }

  if (/\b(why|affect|affects|improve|better|low|compare|score\s+breakdown|diagnos|bottleneck|risk)\b/.test(effectiveNorm)) {
    return finish("analytical_explanation", effective);
  }

  return finish("complex_reasoning", effective);
}
