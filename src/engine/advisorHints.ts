import { calculateResourceHealthPercent } from './resources';
import { getVisibleEvidenceForActor, getVisibleKnowledgeForActor } from './knowledge';
import type {
  AdvisorMessage,
  GameSession,
  HintChannel,
  HintHistoryEntry,
  HintLevel,
  TrajectoryReport,
} from './types';

export const HINT_LEVEL_LABELS: Record<HintLevel, string> = {
  0: 'سطح ۰ · اشاره محیطی',
  1: 'سطح ۱ · توجه زمینه‌ای',
  2: 'سطح ۲ · جهت‌دهی',
  3: 'سطح ۳ · مسیر ساختاریافته',
  4: 'سطح ۴ · راهنمای صریح',
};

export const HINT_CHANNEL_LABELS: Record<HintChannel, string> = {
  advisor_chat: 'گفتگو با مشاور',
  npc_dialogue: 'گفتگو با شخصیت',
  unexpected_message: 'پیام غیرمنتظره',
  object_observation: 'مشاهده شیء',
  ambient_event: 'رخداد محیطی',
  new_clue: 'سرنخ تازه',
  behavior_shift: 'تغییر رفتار شخصیت',
  story_event: 'رویداد داستانی',
};

export function monitorPlayerTrajectory(
  session: GameSession,
  actorId: string,
  factionId: string
): TrajectoryReport {
  const issues: TrajectoryReport['issues'] = [];

  if (session.failedActionStreak >= 2) {
    issues.push({
      code: 'repeated_failure',
      severity: session.failedActionStreak >= 3 ? 'high' : 'medium',
      message: `${session.failedActionStreak} اقدام پیاپی شما با شکست یا توقف مواجه شده است.`,
    });
  }

  const burnPercent = 100 - calculateResourceHealthPercent(session, factionId);
  if (burnPercent >= 55) {
    issues.push({
      code: 'excessive_resource_drain',
      severity: burnPercent >= 75 ? 'high' : 'medium',
      message: `حدود ${burnPercent}% از ظرفیت منابع گروه مصرف شده است.`,
    });
  }

  const activeMain = session.tasks.filter(
    (t) =>
      t.ownerFactionId === factionId &&
      t.type === 'MAIN' &&
      (t.status === 'AVAILABLE' || t.status === 'IN_PROGRESS')
  );
  if (activeMain.length > 0 && session.turn >= 3 && activeMain.every((t) => t.progress === 0)) {
    issues.push({
      code: 'neglected_main_task',
      severity: 'medium',
      message: `مأموریت اصلی «${activeMain[0].title}» هنوز هیچ پیشرفتی نداشته است.`,
    });
  }

  const visibleEvidence = getVisibleEvidenceForActor(session, actorId, factionId);
  const totalDiscoverableEvidence = session.evidence.filter((e) => e.kind !== 'false_lead').length;
  if (session.turn >= 4 && visibleEvidence.length < Math.min(2, totalDiscoverableEvidence)) {
    issues.push({
      code: 'missed_clue',
      severity: 'medium',
      message: 'سرنخ‌های کلیدی کافی برای نتیجه‌گیری مطمئن هنوز کشف نشده‌اند.',
    });
  }

  const remaining = session.totalTimeMinutes - session.gameTimeMinutes;
  if (remaining <= session.totalTimeMinutes * 0.25) {
    issues.push({
      code: 'deadline_pressure',
      severity: 'high',
      message: `زمان باقی‌مانده بحرانی است (${remaining} دقیقه).`,
    });
  }

  if (session.consecutiveSameIntent >= 3) {
    issues.push({
      code: 'unsupported_hypothesis',
      severity: 'low',
      message: 'تکرار یک نوع دستور مشابه بدون بررسی زاویه جدید می‌تواند شما را به بن‌بست ببرد.',
    });
  }

  const health: TrajectoryReport['health'] = issues.some((i) => i.severity === 'high')
    ? 'critical'
    : issues.length >= 2
      ? 'warning'
      : issues.length === 1
        ? 'drifting'
        : 'on_track';

  const suggestedAction =
    activeMain[0]
      ? `بررسی و پیشبرد مأموریت «${activeMain[0].title}» با کمترین مصرف منابع`
      : 'مذاکره با شخصیت‌های حاضر یا بررسی مکان‌های کمتر دیده‌شده';

  return {
    health,
    issues,
    suggestedAction,
    recentFailureStreak: session.failedActionStreak,
    resourceBurnPercent: burnPercent,
  };
}

export function requestDynamicHint(
  session: GameSession,
  actorId: string,
  factionId: string,
  requestedLevel?: HintLevel
): { ok: boolean; hint?: HintHistoryEntry; message: string; cooldownRemaining: number } {
  const turnsSinceLast = session.turn - session.lastHintTurn;
  if (session.lastHintTurn >= 0 && turnsSinceLast < session.hintConfig.cooldownTurns) {
    const remaining = session.hintConfig.cooldownTurns - turnsSinceLast;
    return {
      ok: false,
      message: `سیستم راهنمایی برای حفظ جریان طبیعی داستان نیاز به ${remaining} نوبت فاصله زمانی دارد.`,
      cooldownRemaining: remaining,
    };
  }

  if (session.hintHistory.length >= session.hintConfig.maxHints) {
    return {
      ok: false,
      message: `سقف مجاز راهنمایی (${session.hintConfig.maxHints} مورد) در این جلسه پر شده است.`,
      cooldownRemaining: 0,
    };
  }

  const knownIds = new Set(
    getVisibleKnowledgeForActor(session, actorId, factionId).map((k) => k.id)
  );
  const candidates = session.hintRules.filter(
    (rule) =>
      !rule.triggered &&
      (!rule.requiredKnownFactId || knownIds.has(rule.requiredKnownFactId)) &&
      (requestedLevel === undefined || rule.level <= requestedLevel)
  );

  // Choose highest-level candidate allowed, or fallback to lowest unused
  const sorted = [...candidates].sort((a, b) =>
    requestedLevel !== undefined ? Math.abs(a.level - requestedLevel) - Math.abs(b.level - requestedLevel) : a.level - b.level
  );
  const chosenRule = sorted[0];

  if (chosenRule) {
    chosenRule.triggered = true;
    const sourceActor = session.actors.find((a) => a.id === chosenRule.sourceActorId);
    const text = chosenRule.toneVariants[session.tone] ?? chosenRule.text;
    const entry: HintHistoryEntry = {
      id: `hint_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      ruleId: chosenRule.id,
      level: chosenRule.level,
      channel: chosenRule.channel,
      text,
      turn: session.turn,
      gameTimeMinutes: session.gameTimeMinutes,
      reason: requestedLevel !== undefined ? 'درخواست مستقیم بازیکن' : 'تشخیص پویای توقف یا انحراف مسیر',
      sourceName: sourceActor?.name ?? 'محیط صحنه',
    };
    session.hintHistory.push(entry);
    session.lastHintTurn = session.turn;
    return { ok: true, hint: entry, message: 'راهنمایی متناسب با سطح دانایی و لحن داستان ارائه شد.', cooldownRemaining: 0 };
  }

  // Fallback contextual hint built ONLY from active visible tasks & trajectory
  const trajectory = monitorPlayerTrajectory(session, actorId, factionId);
  const fallbackTextByTone = {
    horror: `انگار سایه‌ها سمت «${trajectory.suggestedAction}» را نشان می‌دهند، بی‌آنکه بگویند چه چیزی پشت در منتظر است.`,
    detective: `با بررسی پرونده فعلی، منطقی‌ترین گام بعدی این است: ${trajectory.suggestedAction}.`,
    comedy: `اگه من جای کارآگاه داستان بودم، یه سرک به این موضوع می‌کشیدم: ${trajectory.suggestedAction}!`,
  };
  const entry: HintHistoryEntry = {
    id: `hint_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    level: requestedLevel ?? 2,
    channel: 'advisor_chat',
    text: fallbackTextByTone[session.tone],
    turn: session.turn,
    gameTimeMinutes: session.gameTimeMinutes,
    reason: trajectory.issues[0]?.message ?? 'پیشنهاد تحلیلی بر اساس مأموریت‌های فعال',
    sourceName: 'مشاور گروه',
  };
  session.hintHistory.push(entry);
  session.lastHintTurn = session.turn;
  return { ok: true, hint: entry, message: 'سرنخ موقعیتی تولید شد.', cooldownRemaining: 0 };
}

export function generateDeterministicAdvisorReply(
  session: GameSession,
  advisorId: string,
  playerMessage: string
): AdvisorMessage {
  const advisor = session.advisors.find((a) => a.id === advisorId);
  if (!advisor) {
    return {
      id: `adv_${Date.now()}`,
      sender: 'advisor',
      text: 'مشاور مورد نظر در دسترس نیست.',
      turn: session.turn,
      gameTimeMinutes: session.gameTimeMinutes,
    };
  }

  const trajectory = monitorPlayerTrajectory(session, session.activeActorId, advisor.factionId);
  const scopedFacts = session.knowledge.filter((k) =>
    advisor.knowledgeScopeIds.includes(k.id) || k.discoveredBy.includes(advisor.factionId)
  );
  const mainTask = session.tasks.find(
    (t) =>
      t.ownerFactionId === advisor.factionId &&
      t.type === 'MAIN' &&
      t.status !== 'COMPLETED' &&
      t.status !== 'FAILED'
  );

  const issueText = trajectory.issues[0]?.message;
  const knownMention = scopedFacts[0]
    ? `طبق چیزی که من خودم از «${scopedFacts[0].title}» می‌دانم، نباید عجله کنیم.`
    : 'هنوز اطلاعات دست اول زیادی در اختیار من نیست.';

  const agendaHint =
    advisor.loyalty < 55
      ? ' (لحن او کمی محتاطانه است؛ انگار همه‌چیز را نمی‌گوید.)'
      : '';

  const textByTone = {
    horror: `${issueText ? `${issueText} ` : ''}${knownMention} در مورد «${playerMessage.slice(0, 35)}»، حس خوبی ندارم؛ قبل از اینکه همه‌چیز را قمار کنیم ${mainTask ? `روی «${mainTask.title}» تمرکز کن` : 'مدرک بعدی را بسنج'}.${agendaHint}`,
    detective: `${issueText ? `${issueText} ` : ''}${knownMention} درباره «${playerMessage.slice(0, 35)}» پیشنهاد می‌کنم بدون مدرک قطعی نتیجه نگیری. ${mainTask ? `مأموریت «${mainTask.title}» هنوز باز است.` : 'شواهد موجود را با هم تطبیق بده.'}${agendaHint}`,
    comedy: `${issueText ? `${issueText} — جدی می‌گم! ` : ''}${knownMention} با این نقشه «${playerMessage.slice(0, 35)}» یهو کار دستمون ندی! ${mainTask ? `فعلاً بریم سراغ «${mainTask.title}» بعدش شوخی می‌کنیم.` : 'یه نفس بکش و سرنخا رو مرتب کن!'}${agendaHint}`,
  };

  return {
    id: `adv_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    sender: 'advisor',
    text: textByTone[session.tone],
    turn: session.turn,
    gameTimeMinutes: session.gameTimeMinutes,
    delayed: advisor.kind === 'remote' && advisor.responseDelayMinutes > 0,
    providerUsed: 'rule_engine',
    linkedTrajectoryIssue: trajectory.issues[0]?.code,
  };
}
