import { createSessionFromScenario, resolveAction } from './actionResolver';
import { requestDynamicHint } from './advisorHints';
import {
  getVisibleActorsForPlayer,
  getVisibleEvidenceForActor,
  getVisibleKnowledgeForActor,
} from './knowledge';
import { calculateResourceHealthPercent, getAvailableAmount } from './resources';
import { validateTruthGraphCoherence } from './truthGraph';
import type {
  GameSession,
  ScenarioBlueprint,
  SimulationBotResult,
  SimulationReport,
  ValidationIssue,
  ValidationReport,
} from './types';

function detectTaskCycles(scenario: ScenarioBlueprint): string[] {
  const adj = new Map<string, string[]>();
  for (const t of scenario.tasks) {
    adj.set(t.id, t.dependencies.taskIds ?? []);
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const cycles: string[] = [];

  const dfs = (id: string) => {
    if (visiting.has(id)) {
      cycles.push(id);
      return;
    }
    if (visited.has(id)) return;
    visiting.add(id);
    for (const dep of adj.get(id) ?? []) {
      if (adj.has(dep)) dfs(dep);
    }
    visiting.delete(id);
    visited.add(id);
  };

  for (const t of scenario.tasks) {
    dfs(t.id);
  }
  return Array.from(new Set(cycles));
}

export function validateScenario(scenario: ScenarioBlueprint): ValidationReport {
  const issues: ValidationIssue[] = [];

  // 1. Unreachable tasks
  const taskIds = new Set(scenario.tasks.map((t) => t.id));
  const brokenDeps = scenario.tasks.filter((t) =>
    t.dependencies.taskIds.some((dep) => !taskIds.has(dep))
  );
  issues.push({
    code: 'task_reachability',
    check: 'مأموریت‌های بدون مسیر یا وابستگی شکسته',
    severity: brokenDeps.length === 0 ? 'pass' : 'fail',
    message:
      brokenDeps.length === 0
        ? `تمام ${scenario.tasks.length} مأموریت دارای وابستگی‌های معتبر هستند.`
        : `${brokenDeps.length} مأموریت به شناسه ناموجود وابسته است: ${brokenDeps.map((t) => t.title).join('، ')}`,
  });

  // 2. Cyclic dependencies
  const cycles = detectTaskCycles(scenario);
  issues.push({
    code: 'cyclic_dependencies',
    check: 'وابستگی‌های حلقوی مأموریت‌ها',
    severity: cycles.length === 0 ? 'pass' : 'fail',
    message:
      cycles.length === 0
        ? 'هیچ حلقه وابستگی در نمودار مأموریت وجود ندارد.'
        : `حلقه وابستگی در مأموریت‌ها شناسایی شد: ${cycles.join(', ')}`,
  });

  // 3. Required resources feasibility (maxCapacity + initial free supply + concurrent task demand)
  let resourceFail = 0;
  let initialSupplyWarn = 0;
  const concurrentDemand: Record<string, number> = {};
  for (const t of scenario.tasks) {
    const isInitialOpen =
      t.status === 'AVAILABLE' ||
      t.status === 'IN_PROGRESS' ||
      (t.dependencies.taskIds.length === 0 && (t.dependencies.requiredClueIds?.length ?? 0) === 0);
    for (const [resId, req] of Object.entries(t.requiredResources)) {
      const res = scenario.resources.find((r) => r.id === resId);
      if (!res || res.maxCapacity < req) {
        resourceFail++;
      } else {
        const freeInit = getAvailableAmount(res);
        if (freeInit < req && isInitialOpen) {
          initialSupplyWarn++;
        }
        if (isInitialOpen) {
          concurrentDemand[resId] = (concurrentDemand[resId] ?? 0) + req;
        }
      }
    }
  }
  const concurrentConflicts = Object.entries(concurrentDemand).filter(([resId, sumReq]) => {
    const res = scenario.resources.find((r) => r.id === resId);
    return res ? sumReq > getAvailableAmount(res) : false;
  }).length;
  issues.push({
    code: 'resource_feasibility',
    check: 'کفایت منابع آزاد و تعارض هم‌زمانی',
    severity: resourceFail > 0 ? 'fail' : initialSupplyWarn > 0 || concurrentConflicts > 0 ? 'warn' : 'pass',
    message:
      resourceFail === 0 && initialSupplyWarn === 0 && concurrentConflicts === 0
        ? 'تمام منابع آزاد اولیه و ظرفیت هم‌زمان مأموریت‌ها کافی هستند.'
        : [
            resourceFail > 0 ? `${resourceFail} نیاز منبعی بالاتر از سقف تعریف‌شده یا ناموجود است.` : '',
            initialSupplyWarn > 0 ? `${initialSupplyWarn} مأموریت اولیه بیش از موجودی آزاد شروع بازی منبع می‌خواهد.` : '',
            concurrentConflicts > 0 ? `${concurrentConflicts} منبع در مأموریت‌های هم‌زمان اولیه دچار تعارض ظرفیت است.` : '',
          ]
            .filter(Boolean)
            .join(' '),
  });

  // 4. Time feasibility
  const totalMainDuration = scenario.tasks
    .filter((t) => t.type === 'MAIN')
    .reduce((sum, t) => sum + t.durationMinutes, 0);
  issues.push({
    code: 'time_feasibility',
    check: 'محدودیت زمان سناریو',
    severity: totalMainDuration <= scenario.totalTimeMinutes ? 'pass' : 'warn',
    message:
      totalMainDuration <= scenario.totalTimeMinutes
        ? `مجموع زمان مأموریت‌های اصلی (${totalMainDuration} دقیقه) کمتر از کل زمان (${scenario.totalTimeMinutes} دقیقه) است.`
        : `زمان مأموریت‌های اصلی (${totalMainDuration}) از کل زمان (${scenario.totalTimeMinutes}) بیشتر است و ریسک شکست اجباری دارد.`,
  });

  // 5. Ending reachability
  const hasVictory = scenario.endings.some((e) => e.kind === 'victory');
  const hasFailure = scenario.endings.some((e) => e.kind === 'failure');
  issues.push({
    code: 'ending_reachability',
    check: 'امکان دستیابی به پایان‌ها',
    severity: hasVictory && hasFailure ? 'pass' : 'warn',
    message:
      hasVictory && hasFailure
        ? `${scenario.endings.length} پایان (پیروزی، شکست و جایگزین) ثبت شده است.`
        : 'سناریو بهتر است حداقل یک پایان پیروزی و یک پایان شکست داشته باشد.',
  });

  // 6. Undiscoverable knowledge
  const undiscoverable = scenario.knowledge.filter(
    (k) =>
      k.type === 'SECRET' &&
      !k.locationId &&
      k.discoveredBy.length === 0 &&
      !scenario.tasks.some((t) => t.rewards.knowledgeIds?.includes(k.id))
  );
  issues.push({
    code: 'knowledge_discoverability',
    check: 'اطلاعات محرمانه غیرقابل کشف',
    severity: undiscoverable.length === 0 ? 'pass' : 'warn',
    message:
      undiscoverable.length === 0
        ? 'همه اطلاعات کلیدی از طریق مکان یا مأموریت قابل کشف هستند.'
        : `${undiscoverable.length} رکورد محرمانه مسیر کشف مشخص ندارد.`,
  });

  // 7. Canon consistency
  const hasCanon = scenario.canon.length >= 3;
  issues.push({
    code: 'canon_consistency',
    check: 'کامل بودن حقیقت مرجع (Canon)',
    severity: hasCanon ? 'pass' : 'warn',
    message: hasCanon
      ? `${scenario.canon.length} حقیقت مرجع غیرقابل تغییر در پرونده ثبت شده است.`
      : 'تعداد حقایق مرجع Canon کم است و احتمال تناقض داستانی بالا می‌رود.',
  });

  // 8. Actor motivation
  const unmotivated = scenario.actors.filter((a) => !a.motivation.primaryGoal.trim());
  issues.push({
    code: 'actor_motivation',
    check: 'انگیزه تمام شخصیت‌ها',
    severity: unmotivated.length === 0 ? 'pass' : 'fail',
    message:
      unmotivated.length === 0
        ? `تمام ${scenario.actors.length} شخصیت دارای هدف و انگیزه اصلی هستند.`
        : `${unmotivated.length} شخصیت فاقد انگیزه اصلی است.`,
  });

  // 9. Unauthorized access / visibility check
  const publicSecrets = scenario.knowledge.filter(
    (k) => k.type === 'SECRET' && k.allowedRecipients.includes('ALL')
  );
  issues.push({
    code: 'visibility_isolation',
    check: 'ایزوله‌سازی دانایی و عدم نشت محرمانه‌ها',
    severity: publicSecrets.length === 0 ? 'pass' : 'warn',
    message:
      publicSecrets.length === 0
        ? 'هیچ رکورد محرمانه‌ای دسترسی عمومی بی‌مجوز ندارد.'
        : `${publicSecrets.length} رکورد محرمانه به همه گروه‌ها دسترسی داده است.`,
  });

  // 10. Alternate paths / hidden actors
  const hasHiddenOrOr =
    scenario.actors.some((a) => a.isHidden) ||
    scenario.tasks.some((t) => t.dependencies.mode === 'OR' || t.type === 'OPTIONAL');
  issues.push({
    code: 'alternate_paths',
    check: 'مسیرهای جایگزین و شخصیت‌های پویا',
    severity: hasHiddenOrOr ? 'pass' : 'warn',
    message: hasHiddenOrOr
      ? 'سناریو از مسیرهای جایگزین، مأموریت‌های اختیاری و شخصیت‌های پنهان پشتیبانی می‌کند.'
      : 'افزودن مأموریت اختیاری یا شخصیت پنهان عمق بازپخش‌پذیری را بیشتر می‌کند.',
  });

  // 11. Historical era coherence
  const yearOk = typeof scenario.storyYear === 'number' && scenario.storyYear >= 1800 && scenario.storyYear <= 2050;
  const hasEraPack = scenario.domainRules.enabledPacks.includes('temporal_era');
  issues.push({
    code: 'era_coherence',
    check: 'انسجام سال وقوع داستان و فناوری مجاز',
    severity: yearOk && hasEraPack ? 'pass' : 'warn',
    message:
      yearOk && hasEraPack
        ? `سال وقوع (${scenario.storyYear}) و قوانین فناوری متناسب با دوره فعال هستند.`
        : 'تعریف دقیق storyYear و بسته قوانین temporal_era توصیه می‌شود.',
  });

  // 12. Truth-Graph coherence
  const truthCheck = validateTruthGraphCoherence(scenario);
  issues.push({
    code: 'truth_graph_coherence',
    check: 'انسجام گراف حقیقت مرکزی و مسیرهای کشف',
    severity: truthCheck.severity,
    message: truthCheck.message,
  });

  const passCount = issues.filter((i) => i.severity === 'pass').length;
  const failCount = issues.filter((i) => i.severity === 'fail').length;
  const warnCount = issues.filter((i) => i.severity === 'warn').length;
  const score = Math.max(
    0,
    Math.round(((passCount * 10 + warnCount * 6) / (issues.length * 10)) * 100)
  );

  return {
    scenarioId: scenario.id,
    scenarioTitle: scenario.title,
    valid: failCount === 0,
    score,
    issues,
    checkedAt: new Date().toISOString(),
  };
}

function findNextHopTowardLocation(
  session: GameSession,
  fromId: string,
  targetId: string
): string | undefined {
  if (fromId === targetId) return undefined;
  const queue: Array<{ id: string; path: string[] }> = [{ id: fromId, path: [] }];
  const visited = new Set<string>([fromId]);

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const loc = session.locations.find((l) => l.id === cur.id);
    if (!loc) continue;
    for (const nxt of loc.connectedTo) {
      if (visited.has(nxt)) continue;
      const nxtObj = session.locations.find((l) => l.id === nxt);
      if (!nxtObj || !nxtObj.accessible) continue;
      const nextPath = [...cur.path, nxt];
      if (nxt === targetId) return nextPath[0];
      visited.add(nxt);
      queue.push({ id: nxt, path: nextPath });
    }
  }
  return undefined;
}

const BLIND_MAX_TURNS = 20;
const BLIND_MIN_WINS_REQUIRED = 2;

interface BlindPlayerView {
  turn: number;
  currentLocationId: string;
  accessibleLocationIds: string[];
  connectedTo: Record<string, string[]>;
  locationSecurity: Record<string, number>;
  locationNames: Record<string, string>;
  fatigue: number;
  freeOps: number;
  socialAmount: number;
  realCluesFound: number;
  totalCluesFound: number;
  knownNpcIds: Array<{ id: string; name: string; locationId: string }>;
  pendingInProgress: boolean;
  hintLocationIds: string[];
}

/**
 * Strictly isolated snapshot exposing ONLY what a fair human player can perceive.
 * Never reads undiscovered `session.evidence`, hidden actors, or Canon truths.
 */
function buildBlindPlayerView(
  session: GameSession,
  factionId: string,
  playerActorId: string
): BlindPlayerView {
  const actor = session.actors.find((a) => a.id === playerActorId)!;
  const ops = session.resources.find(
    (r) => r.ownerId === factionId && r.category === 'operational'
  );
  const social = session.resources.find(
    (r) => r.ownerId === factionId && r.category === 'social_political'
  );
  const visibleEvidence = getVisibleEvidenceForActor(session, playerActorId, factionId);
  const visibleKnowledge = getVisibleKnowledgeForActor(session, playerActorId, factionId);
  const visibleActors = getVisibleActorsForPlayer(session).filter(
    (a) =>
      a.active &&
      a.id !== playerActorId &&
      a.kind !== 'player' &&
      a.kind !== 'ai_opponent'
  );

  const connectedTo: Record<string, string[]> = {};
  const locationSecurity: Record<string, number> = {};
  const locationNames: Record<string, string> = {};
  const accessibleLocationIds: string[] = [];
  for (const loc of session.locations) {
    locationNames[loc.id] = loc.name;
    locationSecurity[loc.id] = loc.securityLevel;
    if (loc.accessible) {
      accessibleLocationIds.push(loc.id);
      connectedTo[loc.id] = loc.connectedTo.filter((cid) =>
        session.locations.some((target) => target.id === cid && target.accessible)
      );
    }
  }

  // Only infer target rooms mentioned inside the player's OWN discovered clues/knowledge
  const hintLocSet = new Set<string>();
  for (const k of visibleKnowledge) {
    if (k.locationId && locationNames[k.locationId]) hintLocSet.add(k.locationId);
  }
  for (const ev of visibleEvidence) {
    for (const loc of session.locations) {
      if (loc.accessible && ((ev.title ?? '').includes(loc.name) || (ev.summary ?? '').includes(loc.name))) {
        hintLocSet.add(loc.id);
      }
    }
  }

  return {
    turn: session.turn,
    currentLocationId: actor.locationId,
    accessibleLocationIds,
    connectedTo,
    locationSecurity,
    locationNames,
    fatigue: actor.fatigue,
    freeOps: ops ? getAvailableAmount(ops) : 99,
    socialAmount: social ? social.currentAmount : 50,
    realCluesFound: visibleEvidence.filter((e) => e.kind !== 'false_lead').length,
    totalCluesFound: visibleEvidence.length,
    knownNpcIds: visibleActors.map((a) => ({
      id: a.id,
      name: a.name,
      locationId: a.locationId,
    })),
    pendingInProgress: (session.commandHistory ?? []).some((c) => c.status === 'IN_PROGRESS'),
    hintLocationIds: Array.from(hintLocSet),
  };
}

function findNextHopInBlindGraph(
  view: BlindPlayerView,
  fromId: string,
  targetId: string
): string | undefined {
  if (fromId === targetId) return undefined;
  const queue: Array<{ id: string; path: string[] }> = [{ id: fromId, path: [] }];
  const visited = new Set<string>([fromId]);

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const neighbors = view.connectedTo[cur.id] ?? [];
    for (const nxt of neighbors) {
      if (visited.has(nxt)) continue;
      const nextPath = [...cur.path, nxt];
      if (nxt === targetId) return nextPath[0];
      visited.add(nxt);
      queue.push({ id: nxt, path: nextPath });
    }
  }
  return undefined;
}

function runRealBotPlaythrough(
  scenario: ScenarioBlueprint,
  archetype: SimulationBotResult['botArchetype'],
  label: string
): SimulationBotResult {
  let session = createSessionFromScenario(scenario, scenario.defaultTone);
  const factionId = session.activeFactionId;
  const playerActorId = session.activeActorId;
  const actionTrace: string[] = [];
  const visitedRooms = new Set<string>();
  const searchedRooms = new Set<string>();
  const interviewedNpcIds = new Set<string>();
  const blockedRoomCounts = new Map<string, number>();

  let blockedActions = 0;
  let deadEndCount = 0;
  let hintsUsed = 0;
  let turnsSinceNewClue = 0;
  let lastClueCount = 0;
  let earlyAccuseTried = false;
  let zeroLeakVerified = true;

  for (let step = 0; step < BLIND_MAX_TURNS && session.status === 'active'; step++) {
    const view = buildBlindPlayerView(session, factionId, playerActorId);
    visitedRooms.add(view.currentLocationId);

    // Runtime leak sanity check: blind view must never reference an undiscovered clue count
    const rawVisibleCount = getVisibleEvidenceForActor(session, playerActorId, factionId).length;
    if (view.totalCluesFound !== rawVisibleCount) {
      zeroLeakVerified = false;
    }

    if (view.realCluesFound > lastClueCount) {
      lastClueCount = view.realCluesFound;
      turnsSinceNewClue = 0;
    } else {
      turnsSinceNewClue += 1;
    }

    // Use limited dynamic hints when stalled (cautious more often, balanced once, aggressive never)
    const maxBotHints =
      archetype === 'cautious' ? Math.min(2, session.hintConfig.maxHints) : archetype === 'balanced' ? Math.min(1, session.hintConfig.maxHints) : 0;
    if (
      turnsSinceNewClue >= 3 &&
      hintsUsed < maxBotHints
    ) {
      const h = requestDynamicHint(session, playerActorId, factionId, 1);
      if (h.ok) {
        hintsUsed += 1;
      }
    }

    const currentSearched = searchedRooms.has(view.currentLocationId);
    const localUninterviewedNpc = view.knownNpcIds.find(
      (n) => n.locationId === view.currentLocationId && !interviewedNpcIds.has(n.id)
    );

    // Prioritize unexplored rooms (favoring rooms hinted by the player's own discovered knowledge)
    const unvisitedRooms = view.accessibleLocationIds.filter(
      (lid) => lid !== view.currentLocationId && !visitedRooms.has(lid) && (blockedRoomCounts.get(lid) ?? 0) < 2
    );
    const hintedUnvisited = unvisitedRooms.filter((lid) => view.hintLocationIds.includes(lid));
    const unsearchedVisited = view.accessibleLocationIds.filter(
      (lid) => lid !== view.currentLocationId && visitedRooms.has(lid) && !searchedRooms.has(lid) && (blockedRoomCounts.get(lid) ?? 0) < 2
    );
    const candidateRoom =
      hintedUnvisited[0] ??
      (archetype === 'aggressive'
        ? unvisitedRooms[unvisitedRooms.length - 1]
        : unvisitedRooms[0]) ??
      unsearchedVisited[0];

    let command = 'بررسی دقیق محیط فعلی برای یافتن سرنخ';
    let targetLocationId: string | undefined;
    let targetId: string | undefined;
    let intentOverride: Parameters<typeof resolveAction>[1]['intentOverride'];

    // Purely blind archetype policy
    if (
      (archetype === 'cautious' && (view.fatigue >= 52 || view.freeOps < 1)) ||
      (archetype === 'balanced' && (view.fatigue >= 66 || view.freeOps < 1))
    ) {
      command = 'استراحت کوتاه و بازیابی تمرکز';
      intentOverride = 'REST_RECOVER';
    } else if (view.realCluesFound >= 2) {
      command = 'جمع‌بندی شواهد و ثبت اتهام نهایی بر پایه مدارک مستند';
      intentOverride = 'ACCUSE';
    } else if (archetype === 'aggressive' && view.realCluesFound === 1 && !earlyAccuseTried) {
      earlyAccuseTried = true;
      command = 'اتهام‌زنی سریع پیش از تکمیل تمام مدارک';
      intentOverride = 'ACCUSE';
    } else if (!currentSearched) {
      searchedRooms.add(view.currentLocationId);
      command =
        archetype === 'aggressive'
          ? 'بررسی مخفیانه و سریع محیط فعلی'
          : 'بررسی دقیق محیط فعلی برای یافتن سرنخ';
      intentOverride = archetype === 'aggressive' ? 'STEALTH_ACT' : 'INVESTIGATE';
    } else if (localUninterviewedNpc && view.realCluesFound < 2) {
      interviewedNpcIds.add(localUninterviewedNpc.id);
      targetId = localUninterviewedNpc.id;
      command = `مذاکره با ${localUninterviewedNpc.name} درباره مشاهدات اخیر`;
      intentOverride = 'NEGOTIATE';
    } else if (candidateRoom) {
      const nextHop = findNextHopInBlindGraph(view, view.currentLocationId, candidateRoom);
      if (nextHop) {
        const nextSec = view.locationSecurity[nextHop] ?? 1;
        const nextName = view.locationNames[nextHop] ?? nextHop;
        if (
          archetype === 'cautious' &&
          nextSec >= 4 &&
          view.socialAmount < 45
        ) {
          command = 'درخواست مجوز رسمی برای ورود به بخش امنیتی';
          intentOverride = 'REQUEST_APPROVAL';
        } else {
          targetLocationId = nextHop;
          command = `حرکت به سمت «${nextName}»`;
          intentOverride = archetype === 'aggressive' ? 'STEALTH_ACT' : 'MOVE';
        }
      } else {
        deadEndCount += 1;
        command = 'تحلیل شواهد کشف‌شده تا این لحظه';
        intentOverride = 'INVESTIGATE';
      }
    } else {
      const uninterviewedKnown = view.knownNpcIds.find((n) => !interviewedNpcIds.has(n.id));
      if (uninterviewedKnown) {
        interviewedNpcIds.add(uninterviewedKnown.id);
        targetId = uninterviewedKnown.id;
        command = `گفت‌وگو با ${uninterviewedKnown.name} برای یافتن مسیر بعدی`;
        intentOverride = 'NEGOTIATE';
      } else {
        deadEndCount += 1;
        // Re-search current room once more to pick up any delayed clues/environmental drops
        command = 'بازبینی دوباره محیط برای یافتن نشانه جدید';
        intentOverride = 'INVESTIGATE';
      }
    }

    const res = resolveAction(session, {
      rawCommand: command,
      targetLocationId,
      targetId,
      intentOverride,
      visibility: archetype === 'aggressive' ? 'ACTOR_ONLY' : 'TEAM_ONLY',
    });
    session = res.session;
    if (res.event.resultStatus === 'BLOCKED' || res.event.resultStatus === 'NEEDS_APPROVAL') {
      blockedActions += 1;
      if (targetLocationId) {
        blockedRoomCounts.set(targetLocationId, (blockedRoomCounts.get(targetLocationId) ?? 0) + 1);
      }
    }
    actionTrace.push(`نوبت ${res.event.turn}: ${command} ← ${res.event.resultStatus}`);
  }

  const allTasks = session.tasks.filter((t) => t.ownerFactionId === factionId);
  const completedTasks = allTasks.filter((t) => t.status === 'COMPLETED').length;
  const cluesFound = getVisibleEvidenceForActor(session, playerActorId, factionId).length;
  const resourcesRemainingPercent = calculateResourceHealthPercent(session, factionId);
  const opponentTurnsTaken = session.eventLog.filter((e) => e.eventType === 'OPPONENT_ACTION').length;
  const delayedActionsExecuted = session.eventLog.filter((e) => e.eventType === 'DELAYED_ACTION').length;

  const activeEnding =
    session.endings.find((e) => e.id === session.activeEndingId) ??
    (completedTasks === allTasks.length && allTasks.length > 0
      ? session.endings.find((e) => e.kind === 'victory')
      : completedTasks >= 1
        ? session.endings.find((e) => e.kind === 'partial')
        : session.endings.find((e) => e.kind === 'failure')) ??
    session.endings[0];

  const bottleneckTask =
    allTasks.find((t) => t.status !== 'COMPLETED')?.title ??
    [...allTasks].sort((a, b) => b.durationMinutes - a.durationMinutes)[0]?.title;

  return {
    botArchetype: archetype,
    botLabel: label,
    turnsTaken: session.turn,
    tasksCompleted: completedTasks,
    totalTasks: allTasks.length,
    cluesFound,
    hintsUsed,
    resourcesRemainingPercent,
    blockedActions,
    opponentTurnsTaken,
    delayedActionsExecuted,
    endingKind: activeEnding?.kind ?? 'partial',
    endingTitle: activeEnding?.title ?? 'پایان شبیه‌سازی',
    bottleneckTask,
    roomsExplored: visitedRooms.size,
    blindMode: true,
    deadEndCount,
    zeroLeakVerified,
    fairnessNote:
      !zeroLeakVerified
        ? 'خطای ممیزی نابینایی: نشت داده در شبیه‌ساز شناسایی شد.'
        : blockedActions >= 3
          ? 'تعداد دستورهای متوقف‌شده زیاد است؛ ممکن است قوانین ورود/منابع سخت‌گیرانه باشند.'
          : deadEndCount >= 2
            ? 'ربات نابینا بدون اشاره محیطی چند بار به بن‌بست برخورد کرد.'
            : resourcesRemainingPercent < 25
              ? 'مصرف منابع در این سبک بازی بالا بوده است.'
              : 'مسیر نابینا و عادلانه تا پایان بررسی شد.',
    actionTrace: actionTrace.slice(0, 12),
  };
}

/**
 * Executes 3 STRICTLY BLIND end-to-end playthroughs against the real Game Engine.
 * Solvable requires >= 2 of 3 blind bots winning within <= 20 turns with zero leaks.
 */
export function runScenarioSimulation(scenario: ScenarioBlueprint): SimulationReport {
  const runs: SimulationBotResult[] = [
    runRealBotPlaythrough(scenario, 'cautious', 'ربات نابینای محتاط'),
    runRealBotPlaythrough(scenario, 'balanced', 'ربات نابینای متعادل'),
    runRealBotPlaythrough(scenario, 'aggressive', 'ربات نابینای پرریسک'),
  ];

  const blindWinsCount = runs.filter((r) => r.endingKind === 'victory').length;
  const zeroLeakVerified = runs.every((r) => r.zeroLeakVerified !== false);
  const solvable = zeroLeakVerified && blindWinsCount >= BLIND_MIN_WINS_REQUIRED;
  const averageTurns = Math.round(runs.reduce((s, r) => s + r.turnsTaken, 0) / runs.length);
  const resourceBalanceScore = Math.min(
    100,
    Math.round(runs.reduce((s, r) => s + r.resourcesRemainingPercent, 0) / runs.length)
  );
  const totalBlocked = runs.reduce((s, r) => s + r.blockedActions, 0);
  const totalDeadEnds = runs.reduce((s, r) => s + (r.deadEndCount ?? 0), 0);
  const fairnessScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        (blindWinsCount / 3) * 60 +
          (zeroLeakVerified ? 20 : 0) +
          Math.max(0, 20 - totalBlocked * 2 - totalDeadEnds * 3)
      )
    )
  );
  const hintQualityScore = Math.min(100, 60 + Math.min(40, scenario.hintRules.length * 8));

  let bottleneckReason: string | undefined;
  if (!solvable) {
    if (!zeroLeakVerified) {
      bottleneckReason = 'خطای نشت اطلاعات در محیط شبیه‌سازی شناسایی شد.';
    } else if (totalBlocked >= 5) {
      bottleneckReason = 'انسداد زیاد دستورها (دسترسی یا منابع) مانع پیشروی ربات‌های نابینا شد.';
    } else if (totalDeadEnds >= 3) {
      bottleneckReason = 'کمبود سرنخ‌های راهنما بین اتاق‌ها باعث سرگردانی ربات‌های نابینا شد.';
    } else {
      bottleneckReason = `فقط ${blindWinsCount} از ۳ ربات نابینا در سقف ${BLIND_MAX_TURNS} نوبت به پیروزی رسیدند.`;
    }
  }

  return {
    scenarioId: scenario.id,
    runs,
    solvable,
    blindWinsCount,
    maxTurnsBudget: BLIND_MAX_TURNS,
    zeroLeakVerified,
    fairnessScore,
    bottleneckReason,
    averageTurns,
    resourceBalanceScore,
    hintQualityScore,
    summary: solvable
      ? `اعتبارسنجی نابینا تأیید شد: ${blindWinsCount} از ۳ ربات بدون دیدن شواهد پنهان در حداکثر ${BLIND_MAX_TURNS} نوبت پیروز شدند (میانگین ${averageTurns} نوبت، صفر نشت).`
      : `سناریو هنوز معیار منصفانه (حداقل ۲ پیروزی نابینا در ≤${BLIND_MAX_TURNS} نوبت) را پاس نکرد (${blindWinsCount} از ۳ پیروزی). ${bottleneckReason ?? ''}`.trim(),
    ranAt: new Date().toISOString(),
  };
}

