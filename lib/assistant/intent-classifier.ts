import { isIssueDiscoveryQuestion } from "./issue-intelligence";
import { detectDecisionType, type DecisionType } from "./recommendation-engine";

export type AssistantIntent =
  | "greeting"
  | "farewell"
  | "gratitude"
  | "help"
  | "direct_metric"
  | "repository_summary"
  | "decision_recommendation"
  | "analytical_explanation"
  | "follow_up"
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
  | "issue_resolution"
  | "issue_response"
  | "pr_merge"
  | "latest_release"
  | "releases_count"
  | "release_cadence"
  | "available_metrics"
  | "missing_metrics"
  | "zero_score_meaning";

export type IssueSolverIntent =
  | "explain_bug"
  | "simplify_explanation"
  | "explain_root_cause"
  | "show_reproduction"
  | "generate_fix"
  | "find_relevant_files"
  | "explain_existing_code"
  | "guide_implementation"
  | "generate_tests"
  | "how_to_run_tests"
  | "review_solution"
  | "prepare_pr";

export interface ClassificationResult {
  intent: AssistantIntent;
  metricKey?: DirectMetricKey;
  decisionType?: DecisionType;
  solverIntent?: IssueSolverIntent;
  hasFormattingConstraint: boolean;
  questionText: string;
  normalizedText: string;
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
  /^(why|why\s+not|how\s+so|more\s+details?|tell\s+me\s+more|explain\s+more|explain\s+further|elaborate|and|what\s+else|what\s+do\s+you\s+mean|is\s+that\s+concerning|give\s+me\s+an\s+example|what\s+should\s+i\s+do\s+next|how\s+can\s+i\s+improve\s+(it|this)|what\s+about\s+beginners|give\s+me\s+a\s+final\s+verdict|explain\s+in\s+simpler\s+terms|make\s+it\s+shorter|summarize\s+in\s+two\s+sentences|which\s+one\s+would\s+you\s+choose|are\s+you\s+sure)$/i;

const FORMATTING_CONSTRAINT_RE =
  /\b(in\s+(exactly\s+)?(one|two|three|1|2|3)\s+sentences?|in\s+\d+\s+words?|exactly\s+(one|two|three|\d+)|give\s+me\s+(three|3)\s+|just\s+say\s+yes\s+or\s+no|answer\s+in\s+(one|two|three)\s+sentences?|explain\s+in\s+detail|make\s+it\s+shorter|simpler\s+terms)\b/i;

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
  // Never route analytical, interpretive, comparison, or formatting-constrained questions to direct metrics
  if (
    /\b(why|improve|better|low|affect|affects|affecting|compare|vs|versus|risk|weakness\w*|mistake\w*|recommend|should|would|could|explain|summarize|sentence\w*|word\w*|concerning|beginner\w*)\b/.test(
      q,
    )
  ) {
    return undefined;
  }
  if (
    /\b(what\s+is\s+the\s+health\s+score|health\s+score|overall\s+score|what\s+is\s+the\s+score)\b/.test(q) &&
    !/\bissue\b|\bcontributor\b|\brelease\b|\bhealthy\b/.test(q)
  ) {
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
  if (/\b(commit\s+count|how\s+many\s+commits|commits\s+in\s+(the\s+last\s+)?12|weekly\s+commits)\b/.test(q)) {
    return "commits";
  }
  if (/\b(bus\s+factor|concentration|maintains\s+most|who\s+maintains)\b/.test(q)) {
    return "bus_factor";
  }
  if (/\b(top\s+contributors|most\s+contributions|leading\s+contributors)\b/.test(q)) {
    return "top_contributors";
  }
  if (/\b(how\s+many\s+contributors|contributor\s+count|contributors\s+sampled)\b/.test(q)) {
    return "contributors_count";
  }
  if (/\b(issue\s+resolution|closing\s+time|time\s+to\s+close|closed\s+issues)\b/.test(q)) {
    return "issue_resolution";
  }
  if (/\b(issues?\s+answered|first\s+response|issue\s+response|how\s+quickly\s+are\s+issues)\b/.test(q)) {
    return "issue_response";
  }
  if (/\b(pr\s+merge|pull\s+request\s+merge|merge\s+time|prs?\s+merged)\b/.test(q)) {
    return "pr_merge";
  }
  if (/\b(latest\s+release|newest\s+release|last\s+release|recent\s+release)\b/.test(q)) {
    return "latest_release";
  }
  if (/\b(release\s+cadence|release\s+frequency|how\s+often.*release)\b/.test(q)) {
    return "release_cadence";
  }
  if (/\b(how\s+many\s+releases|release\s+count|releases\s+in\s+12)\b/.test(q)) {
    return "releases_count";
  }
  return undefined;
}

export function detectSolverIntent(q: string): IssueSolverIntent | undefined {
  if (
    /\b(fix\s+(this|it)|how\s+to\s+fix|fix\s+code|its\s+fix|write\s+(the\s+)?patch|generate\s+(a\s+)?fix|propose\s+(a\s+)?(\w+\s+)?fix|give\s+me\s+(the\s+)?(solution|final\s+code|fix)|give\s+code|can\s+you\s+solve|solve\s+(it|this)|tell\s+me\s+exactly\s+what\s+to\s+change|proposed\s+patch)\b/.test(
      q,
    )
  ) {
    return "generate_fix";
  }
  if (/\b(generate\s+(regression\s+)?tests?|write\s+a?\s*(regression\s+)?test|test\s+cases?)\b/.test(q)) {
    return "generate_tests";
  }
  if (/\b(how\s+do\s+i\s+run|how\s+to\s+run|run\s+the\s+tests?)\b/.test(q)) {
    return "how_to_run_tests";
  }
  if (/\b(which\s+files?|where\s+should\s+i\s+make\s+changes|find\s+relevant\s+files)\b/.test(q)) {
    return "find_relevant_files";
  }
  if (/\b(show\s+me\s+(the\s+)?(relevant\s+)?(existing\s+)?code|explain\s+existing\s+code)\b/.test(q)) {
    return "explain_existing_code";
  }
  if (/\b(what\s+is\s+causing|why\s+is\s+this\s+happening|root\s+cause)\b/.test(q)) {
    return "explain_root_cause";
  }
  if (/\b(simple\s+words|beginner|simpler\s+terms|like\s+i\s+am\s+a\s+beginner)\b/.test(q)) {
    return "simplify_explanation";
  }
  if (/\b(guide\s+me|step\s+by\s+step|suggest\s+approach|how\s+should\s+i\s+(start|approach))\b/.test(q)) {
    return "guide_implementation";
  }
  if (/\b(prepare\s+(a\s+)?(pull\s+request|pr)|submit\s+a\s+pr|include\s+in\s+my\s+pull\s+request)\b/.test(q)) {
    return "prepare_pr";
  }
  if (/\b(review\s+(my|the|this)\s+(solution|patch|fix))\b/.test(q)) {
    return "review_solution";
  }
  if (/\b(show\s+reproduction|reproduce)\b/.test(q)) {
    return "show_reproduction";
  }
  if (/\b(explain\s+(this\s+)?(issue|bug)|explain\s+the\s+(first|second|third|1st|2nd|3rd)\s+one)\b/.test(q)) {
    return "explain_bug";
  }
  return undefined;
}

export function classifyIntent(rawQuestion: string, hasHistory = false): ClassificationResult {
  const start = typeof performance !== "undefined" ? performance.now() : Date.now();
  const trimmed = rawQuestion.trim();
  const normalized = normalizeQuestionText(trimmed);

  const finish = (
    intent: AssistantIntent,
    questionText: string,
    hasFormattingConstraint: boolean,
    metricKey?: DirectMetricKey,
    decisionType?: DecisionType,
    solverIntent?: IssueSolverIntent,
  ): ClassificationResult => ({
    intent,
    metricKey,
    decisionType,
    solverIntent,
    hasFormattingConstraint,
    questionText,
    normalizedText: normalizeQuestionText(questionText),
    classificationMs: Math.max(
      0,
      (typeof performance !== "undefined" ? performance.now() : Date.now()) - start,
    ),
  });

  if (!normalized || GREETING_RE.test(normalized)) {
    return finish("greeting", trimmed, false);
  }
  if (FAREWELL_RE.test(normalized)) return finish("farewell", trimmed, false);
  if (GRATITUDE_RE.test(normalized)) return finish("gratitude", trimmed, false);
  if (HELP_RE.test(normalized)) return finish("help", trimmed, false);

  // Strip leading greeting if followed by an actual question (e.g. "Hi, why is the score low?")
  let effective = trimmed;
  const leadingMatch = LEADING_GREETING_RE.exec(trimmed);
  if (leadingMatch && leadingMatch[1].trim().length > 0) {
    effective = leadingMatch[1].trim();
  }
  const effectiveNorm = normalizeQuestionText(effective);
  const hasFormattingConstraint = FORMATTING_CONSTRAINT_RE.test(effectiveNorm);

  if (UNSUPPORTED_RE.test(effectiveNorm)) {
    return finish("unsupported", effective, hasFormattingConstraint);
  }

  const solverIntent = detectSolverIntent(effectiveNorm);

  if (FOLLOW_UP_RE.test(effectiveNorm) && hasHistory && !solverIntent) {
    return finish("follow_up", effective, hasFormattingConstraint);
  }

  if (solverIntent) {
    return finish("analytical_explanation", effective, hasFormattingConstraint, undefined, undefined, solverIntent);
  }

  if (isIssueDiscoveryQuestion(effectiveNorm)) {
    return finish("analytical_explanation", effective, hasFormattingConstraint);
  }

  const decisionType = detectDecisionType(effectiveNorm);
  // Explicit formatting/custom analytical requests (e.g. "In exactly two sentences, explain the biggest risk...")
  // must route as analytical_explanation so Gemini respects the user's exact format and does not emit a canned verdict card.
  if (decisionType && !hasFormattingConstraint && decisionType !== "contribution_risks" && decisionType !== "architecture") {
    return finish("decision_recommendation", effective, hasFormattingConstraint, undefined, decisionType);
  }

  if (!hasFormattingConstraint) {
    const metricKey = detectDirectMetric(effectiveNorm);
    if (metricKey) {
      return finish("direct_metric", effective, false, metricKey);
    }
  }

  if (
    !hasFormattingConstraint &&
    /\b(tell\s+me\s+about\s+(this|the)\s+repo|repository\s+overview|repo\s+summary)\b/.test(effectiveNorm)
  ) {
    return finish("repository_summary", effective, false);
  }

  return finish("analytical_explanation", effective, hasFormattingConstraint, undefined, decisionType);
}
