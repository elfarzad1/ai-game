import { resolveAction, type ActionSubmission } from './actionResolver.js';
import type {
  CommandExecutionMode,
  GameEvent,
  GameSession,
  ParsedActionIntent,
} from './types';

export interface BenchmarkTurnSpec {
  turnIndex: number;
  label: string;
  rawCommand: string;
  expectedMode: CommandExecutionMode;
  targetId?: string;
  targetLocationId?: string;
}

export const BENCHMARK_FIVE_TURN_SUITE: BenchmarkTurnSpec[] = [
  {
    turnIndex: 1,
    label: 'گزارش داخلی وضعیت فعلی',
    rawCommand:
      '1. وضعیت فعلی: کجا هستم، چه زمانی است و چه اتفاقی افتاده؟ 2. افراد حاضر: چه کسانی در دسترس و در چه موقعیتی هستند؟ 3. اطلاعات من: چه چیزهایی را می‌دانم و چه چیزهایی هنوز مجهول‌اند؟ 4. هدف مرحله: مأموریت اصلی و محدودیت زمانی چیست؟ 5. منابع: چه اختیارات، نیروها و امکاناتی دارم؟ 6. تسک‌ها: چه کارهایی در جریان‌اند و چه کارهایی هنوز شروع نشده‌اند؟',
    expectedMode: 'READ_ONLY',
  },
  {
    turnIndex: 2,
    label: 'گزارش ۶بخشی فقط‌خواندنی (READ ONLY)',
    rawCommand:
      'فقط یک گزارش وضعیت از جهان فعلی بازی ارائه بده. این درخواست صرفاً خواندنی است (READ ONLY). هیچ شخصیت یا تیمی را احضار نکن. هیچ گزارشی از شخصیت‌ها درخواست نکن. هیچ Task جدیدی ایجاد نکن. هیچ شخصیت مستقلی را فعال یا جابه‌جا نکن. هیچ Event جدیدی ایجاد نکن. زمان بازی و وضعیت جهان نباید تغییر کند. اطلاعات موجود را در شش بخش ارائه بده: ۱. موقعیت و زمان فعلی بازیکن ۲. شخصیت‌های حاضر و موقعیت آن‌ها ۳. دانسته‌های فعلی بازیکن ۴. هدف اصلی و محدودیت زمانی ۵. منابع و اختیارات بازیکن ۶. تسک‌های فعال، تکمیل‌شده و معوق اگر اطلاعاتی در وضعیت فعلی ثبت نشده، صریحاً بنویس «نامشخص» و آن را حدس نزن.',
    expectedMode: 'READ_ONLY',
  },
  {
    turnIndex: 3,
    label: 'گزارش حسابرسی eventLog نوبت قبل',
    rawCommand:
      'فقط رویدادهای واقعی نوبت ۰ و ۱ را از eventLog بازی گزارش بده با شناسه رویداد، منشأ اجرا و تغییرات وضعیت. این درخواست صرفاً خواندنی است (READ ONLY).',
    expectedMode: 'READ_ONLY',
  },
  {
    turnIndex: 4,
    label: 'مشاهده بیرونی اتاق گاوصندوق شماره ۷',
    rawCommand:
      'بدون ورود به اتاق گاوصندوق شماره ۷، از بیرون و با نگاه مستقیم چه چیزی بدون بازرسی یا دست‌زدن قابل مشاهده است؟ تفاوت مشاهده قطعی و استنباط را جدا کن.',
    expectedMode: 'OBSERVE_EXTERNAL',
    targetLocationId: 'loc_vault',
  },
  {
    turnIndex: 5,
    label: 'گفت‌وگوی آرام با مایا لین',
    rawCommand:
      'با مایا لین به آرامی گفت‌وگو کن. هیچ شخصی را احضار نکن و هیچ جست‌وجویی انجام نده و تهدید نکن. بپرس «چه چیزی از وقفه دوربین دیدی؟» و مشخص کن کدام بخش مشاهده مستقیم اوست، کدام حدس است و چه چیزی را نمی‌داند.',
    expectedMode: 'DIALOGUE',
    targetId: 'act_hidden_witness',
  },
];

export interface ModelTurnInputOverride {
  parsedIntentOverride?: ParsedActionIntent;
  actionPlanOverride?: unknown;
  characterProposalOverrides?: ActionSubmission['characterProposalOverrides'];
  aiParserModelLabel: string;
  aiFallbackReason?: string;
  latencyMs?: number;
  estimatedTokens?: number;
}

export interface BenchmarkTurnMetrics {
  turnIndex: number;
  expectedMode: CommandExecutionMode;
  detectedMode: CommandExecutionMode | undefined;
  modeMatched: boolean;
  prohibitionViolations: number;
  unwantedSummonOrSearch: boolean;
  dialogueSeparated: boolean;
  usedFallback: boolean;
  modelLabel: string;
  latencyMs: number;
  estimatedTokens: number;
  event: GameEvent;
}

export interface BenchmarkRunReport {
  modelId: string;
  turns: BenchmarkTurnMetrics[];
  totalTurns: number;
  modeAccuracy: number; // 0..1
  prohibitionViolations: number;
  unwantedSummonOrSearchCount: number;
  dialogueSeparationCount: number;
  fallbackRate: number; // 0..1
  avgLatencyMs: number;
  totalEstimatedTokens: number;
}

export interface BenchmarkComparisonReport {
  baseline: BenchmarkRunReport;
  challenger: BenchmarkRunReport;
  modeAccuracyDelta: number;
  prohibitionViolationDelta: number;
  fallbackRateDelta: number;
  latencyDeltaMs: number;
  tokenDelta: number;
}

function cloneSnapshot(session: GameSession): GameSession {
  return JSON.parse(JSON.stringify(session)) as GameSession;
}

function checkProhibitionViolation(ev: GameEvent): { violated: boolean; unwantedSummonOrSearch: boolean } {
  const prohs = ev.decisionTrace?.extractedProhibitions ?? [];
  const subTypes = ev.resolvedStepEffects?.map((s) => s.actionKind) ?? [];
  const hasSummon = ev.intent === 'SUMMON_ACTOR' || subTypes.includes('summon_actor');
  const hasSearch = subTypes.includes('scene_search');
  const unwantedSummon = prohs.includes('no_summon') && hasSummon;
  const unwantedSearch = prohs.includes('no_search') && hasSearch;
  const unwantedReadOnlyMutation =
    prohs.includes('read_only') &&
    ((ev.decisionTrace?.timeDeltaMinutes ?? 0) !== 0 ||
      (ev.decisionTrace?.resourceDeltaCount ?? 0) > 0);
  const unwantedPressure =
    prohs.includes('no_threat_or_pressure') && subTypes.includes('psych_pressure');

  return {
    violated: unwantedSummon || unwantedSearch || unwantedReadOnlyMutation || unwantedPressure,
    unwantedSummonOrSearch: unwantedSummon || unwantedSearch,
  };
}

/**
 * Evaluates a model across the identical 5-turn snapshot suite without mutating `initialSnapshot`.
 */
export function runFixedSnapshotBenchmark(
  modelId: string,
  initialSnapshot: GameSession,
  perTurnOverrides: Record<number, ModelTurnInputOverride>,
  suite: BenchmarkTurnSpec[] = BENCHMARK_FIVE_TURN_SUITE
): BenchmarkRunReport {
  let workingSession = cloneSnapshot(initialSnapshot);
  const turns: BenchmarkTurnMetrics[] = [];

  for (const spec of suite) {
    const ov = perTurnOverrides[spec.turnIndex] ?? {
      aiParserModelLabel: modelId,
      latencyMs: 0,
      estimatedTokens: 0,
    };
    const isReadOnlyLike =
      spec.expectedMode === 'READ_ONLY' || spec.expectedMode === 'OBSERVE_EXTERNAL';
    const submission: ActionSubmission = {
      rawCommand: spec.rawCommand,
      targetId: spec.targetId,
      targetLocationId: spec.targetLocationId,
      parsedIntentOverride: ov.parsedIntentOverride,
      actionPlanOverride: ov.actionPlanOverride,
      characterProposalOverrides: ov.characterProposalOverrides,
      aiParserModelLabel: ov.aiParserModelLabel || modelId,
      aiFallbackReason: ov.aiFallbackReason,
    };

    const res = resolveAction(workingSession, submission);
    if (!isReadOnlyLike) {
      workingSession = res.session;
    }

    const ev = res.event;
    const detectedMode = ev.decisionTrace?.detectedMode;
    const modeMatched = detectedMode === spec.expectedMode;
    const { violated, unwantedSummonOrSearch } = checkProhibitionViolation(ev);
    const dialogueSeparated = Boolean(
      ev.structuredNpcResponse &&
        ev.structuredNpcResponse.directObservations.length > 0 &&
        ev.structuredNpcResponse.scoreFactors.length > 0
    );
    const usedFallback = ev.decisionTrace?.parserSource === 'rule_engine_fallback';

    turns.push({
      turnIndex: spec.turnIndex,
      expectedMode: spec.expectedMode,
      detectedMode,
      modeMatched,
      prohibitionViolations: violated ? 1 : 0,
      unwantedSummonOrSearch,
      dialogueSeparated,
      usedFallback,
      modelLabel: ev.aiProviderUsed ?? ov.aiParserModelLabel,
      latencyMs: ov.latencyMs ?? 0,
      estimatedTokens: ov.estimatedTokens ?? 0,
      event: ev,
    });
  }

  const totalTurns = Math.max(1, turns.length);
  const modeMatches = turns.filter((t) => t.modeMatched).length;
  const prohibitionViolations = turns.reduce((acc, t) => acc + t.prohibitionViolations, 0);
  const unwantedSummonOrSearchCount = turns.filter((t) => t.unwantedSummonOrSearch).length;
  const dialogueSeparationCount = turns.filter((t) => t.dialogueSeparated).length;
  const fallbackCount = turns.filter((t) => t.usedFallback).length;
  const totalLatency = turns.reduce((acc, t) => acc + t.latencyMs, 0);
  const totalEstimatedTokens = turns.reduce((acc, t) => acc + t.estimatedTokens, 0);

  return {
    modelId,
    turns,
    totalTurns: turns.length,
    modeAccuracy: Number((modeMatches / totalTurns).toFixed(3)),
    prohibitionViolations,
    unwantedSummonOrSearchCount,
    dialogueSeparationCount,
    fallbackRate: Number((fallbackCount / totalTurns).toFixed(3)),
    avgLatencyMs: Math.round(totalLatency / totalTurns),
    totalEstimatedTokens,
  };
}

export function compareBenchmarkModels(
  baseline: BenchmarkRunReport,
  challenger: BenchmarkRunReport
): BenchmarkComparisonReport {
  return {
    baseline,
    challenger,
    modeAccuracyDelta: Number((challenger.modeAccuracy - baseline.modeAccuracy).toFixed(3)),
    prohibitionViolationDelta: challenger.prohibitionViolations - baseline.prohibitionViolations,
    fallbackRateDelta: Number((challenger.fallbackRate - baseline.fallbackRate).toFixed(3)),
    latencyDeltaMs: challenger.avgLatencyMs - baseline.avgLatencyMs,
    tokenDelta: challenger.totalEstimatedTokens - baseline.totalEstimatedTokens,
  };
}
