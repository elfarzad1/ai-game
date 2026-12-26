import { captureCompactSnapshot } from './audit';
import { extractProhibitions } from './constraintGate';
import { detectReadOnlyQueryKind } from './readOnlyQueries';
import { getAvailableAmount } from './resources';
import { advanceTaskProgress, refreshTaskStatuses } from './tasks';
import type {
  ActionIntent,
  ActionPreviewReport,
  ActionResultStatus,
  ActorState,
  CapacityPolicy,
  ExecutionStatus,
  GameEvent,
  GameSession,
  LocationCapacityState,
  LocationDef,
  OperationAssignment,
  OperationAssignmentStatus,
  OperationProfile,
  OutcomeDimensions,
  ProcessGauge,
  ProcessRuntime,
  StructuredActionPlan,
  TaskDef,
  VisibilityScope,
} from './types';

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export function normalizeDigitsToAscii(text: string): string {
  return text
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

export function extractNumberToken(text: string, preferManpowerUnit = false): number | undefined {
  const ascii = normalizeDigitsToAscii(text);
  if (preferManpowerUnit) {
    const unitMatch = ascii.match(/(\d{1,5})\s*(?:نفر(?:ه)?|نیرو(?:ی)?|مامور|مأمور|پرسنل|تیم)/);
    if (unitMatch) return Number(unitMatch[1]);
    const verbMatch = ascii.match(/(?:اعزام|تخصیص|بفرست|بسیج)\s+(\d{1,5})/);
    if (verbMatch) return Number(verbMatch[1]);
    return undefined;
  }
  const sanitized = ascii.replace(/(?:شماره|ساعت|فصل|نوبت|سال|پرونده)\s*\d{1,5}/g, ' ');
  const m = sanitized.match(/\b(\d{1,5})\b/);
  return m ? Number(m[1]) : undefined;
}

function makeGauge(
  type: ProcessGauge['type'],
  label: string,
  currentValue: number,
  targetValue: number,
  unit: string,
  overridePercent?: number
): ProcessGauge {
  const safeTarget = Math.max(1, targetValue);
  const percent =
    overridePercent !== undefined
      ? clamp(Math.round(overridePercent), 0, 100)
      : clamp(Math.round((currentValue / safeTarget) * 100), 0, 100);
  return {
    type,
    label,
    currentValue: Math.round(currentValue * 10) / 10,
    targetValue: Math.round(targetValue * 10) / 10,
    unit,
    percent,
  };
}

/**
 * Extracts a safe HH:MM starting clock from scenario intro text or falls back to a tone-appropriate clock.
 */
export function parseStartClock(hintText?: string, defaultClock = '20:30'): string {
  if (hintText) {
    const match = hintText.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
    if (match) {
      return `${match[1].padStart(2, '0')}:${match[2]}`;
    }
  }
  return defaultClock;
}

/**
 * Formats an absolute HH:MM story clock from scenarioStartClock + elapsed game minutes.
 */
export function formatClockFromMinutes(startClock: string, elapsedMinutes: number): string {
  const m = startClock.match(/^(\d{1,2}):(\d{2})$/);
  const baseH = m ? Number(m[1]) : 20;
  const baseM = m ? Number(m[2]) : 30;
  const total = Math.max(0, baseH * 60 + baseM + Math.round(elapsedMinutes));
  const hh = Math.floor((total % (24 * 60)) / 60);
  const mm = total % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function getLocationMaxOperationalCrew(loc?: LocationDef): number {
  if (!loc) return 4;
  if (typeof loc.maxOperationalCrew === 'number' && loc.maxOperationalCrew > 0) {
    return Math.round(loc.maxOperationalCrew);
  }
  if (typeof loc.deployableCap === 'number' && loc.deployableCap > 0) {
    return Math.round(loc.deployableCap);
  }
  return 4;
}

export function getLocationMaxOccupants(loc?: LocationDef): number {
  if (!loc) return 8;
  if (typeof loc.maxOccupants === 'number' && loc.maxOccupants > 0) {
    return Math.round(loc.maxOccupants);
  }
  const opCrew = getLocationMaxOperationalCrew(loc);
  return Math.max(opCrew, opCrew * 2);
}

export function getActiveAssignedCrewCount(
  session: GameSession,
  factionId: string,
  locationId?: string
): number {
  const assignments = session.operationAssignments ?? [];
  return assignments
    .filter(
      (a) =>
        a.factionId === factionId &&
        (a.status === 'ASSIGNED' || a.status === 'ACTIVE') &&
        (!locationId || a.locationId === locationId)
    )
    .reduce((sum, a) => sum + Math.max(0, a.crewCount), 0);
}

export function computeLocationCapacityState(
  session: GameSession,
  locationId: string
): LocationCapacityState {
  const loc = session.locations.find((l) => l.id === locationId);
  const maxOperationalCrew = getLocationMaxOperationalCrew(loc);
  const maxOccupants = getLocationMaxOccupants(loc);
  const maxParallelTeams =
    loc?.maxParallelTeams ?? Math.max(1, Math.min(4, Math.ceil(maxOperationalCrew / 2)));
  const maxSpecialistSlots =
    loc?.maxSpecialistSlots ?? Math.max(1, Math.min(3, Math.ceil(maxOperationalCrew / 3)));
  const environmentalCapacity = loc?.environmentalCapacity ?? maxOperationalCrew;

  const presentActors = session.actors.filter((a) => a.active && a.locationId === locationId).length;
  const activeAssignments = (session.operationAssignments ?? []).filter(
    (a) => a.locationId === locationId && (a.status === 'ASSIGNED' || a.status === 'ACTIVE')
  );
  const assignedCrew = activeAssignments.reduce((sum, a) => sum + a.crewCount, 0);
  const activeTeams = new Set(activeAssignments.map((a) => a.operationId)).size;
  const currentOccupants = presentActors + assignedCrew;

  const crewRatio = maxOperationalCrew > 0 ? assignedCrew / maxOperationalCrew : 0;
  const overcrowdingPenalty =
    crewRatio <= 0.85 ? 0 : clamp(Math.round((crewRatio - 0.85) * 100), 0, 100);
  const interferenceRisk =
    activeTeams <= maxParallelTeams
      ? Math.round(overcrowdingPenalty * 0.4)
      : clamp(25 + (activeTeams - maxParallelTeams) * 20 + Math.round(overcrowdingPenalty * 0.3), 0, 100);

  return {
    locationId,
    locationName: loc?.name ?? locationId,
    maxOccupants,
    maxOperationalCrew,
    maxParallelTeams,
    maxSpecialistSlots,
    environmentalCapacity,
    currentOccupants,
    assignedCrew,
    activeTeams,
    overcrowdingPenalty,
    interferenceRisk,
  };
}

/**
 * Safe legacy hydration for existing scenarios & saved sessions that predate H1-H5 fields.
 */
export function ensureSessionCapacityAndClock(session: GameSession): GameSession {
  if (!session.scenarioStartClock) {
    const firstNarrative = session.eventLog?.[0]?.narrativeText;
    const defaultByTone =
      session.tone === 'horror' ? '23:40' : session.tone === 'comedy' ? '10:15' : '20:30';
    session.scenarioStartClock = parseStartClock(firstNarrative, defaultByTone);
  }
  session.currentClockTime = formatClockFromMinutes(
    session.scenarioStartClock,
    session.gameTimeMinutes
  );

  if (!Array.isArray(session.operationAssignments)) {
    session.operationAssignments = [];
  }
  if (!Array.isArray(session.activeProcesses)) {
    session.activeProcesses = [];
  }

  for (const loc of session.locations) {
    if (typeof loc.maxOperationalCrew !== 'number' || loc.maxOperationalCrew <= 0) {
      loc.maxOperationalCrew = getLocationMaxOperationalCrew(loc);
    }
    if (typeof loc.maxParallelTeams !== 'number' || loc.maxParallelTeams <= 0) {
      loc.maxParallelTeams = Math.max(1, Math.min(4, Math.ceil(loc.maxOperationalCrew / 2)));
    }
    if (typeof loc.maxSpecialistSlots !== 'number' || loc.maxSpecialistSlots <= 0) {
      loc.maxSpecialistSlots = Math.max(1, Math.min(3, Math.ceil(loc.maxOperationalCrew / 3)));
    }
  }

  syncAllLocationCapacityStates(session);
  return session;
}

export function syncAllLocationCapacityStates(session: GameSession): void {
  const map: Record<string, LocationCapacityState> = {};
  for (const loc of session.locations) {
    map[loc.id] = computeLocationCapacityState(session, loc.id);
  }
  session.locationCapacityStates = map;
}

export interface ThreeTierManpowerResult {
  requested: number;
  orgAllowed: number;
  locationAllowed: number;
  taskEffectiveCap: number;
  allocatableCrew: number;
  effectiveCrew: number;
  overflowCrew: number;
  waitingCrew: number;
  alreadyAssignedGlobal: number;
  alreadyAssignedInRoom: number;
  locationMaxCrew: number;
  overcrowdingPenalty: number;
  interferenceRisk: number;
  capped: boolean;
  primaryBottleneck: 'none' | 'organization' | 'location_capacity' | 'task_diminishing' | 'no_free_crew';
  explanation: string;
}

/**
 * 3-tier manpower enforcement:
 * 1) Organization / Faction available non-consumable human pool (total - active assignments - reserved)
 * 2) Destination Location operational capacity (maxOperationalCrew - currently assigned in room)
 * 3) Task OperationProfile effective crew limit (diminishing returns beyond optimalCrew)
 */
export function evaluateThreeTierManpower(
  session: GameSession,
  factionId: string,
  targetLocationId: string | undefined,
  requested: number,
  profile?: OperationProfile
): ThreeTierManpowerResult {
  const safeReq = Math.max(0, Math.round(requested));
  const org = session.organizations.find((o) => o.factionId === factionId);
  const humanRes = session.resources.find(
    (r) => r.ownerId === factionId && r.category === 'human'
  );
  const activeFactionActors = session.actors.filter(
    (a) => a.active && a.factionId === factionId
  ).length;
  const fallbackPool = org
    ? Math.max(2, org.activeStaff)
    : Math.max(2, activeFactionActors + 2);
  const poolFreeRaw = humanRes ? getAvailableAmount(humanRes) : fallbackPool;
  const alreadyAssignedGlobal = getActiveAssignedCrewCount(session, factionId);
  const poolFreeAfterAssignments = Math.max(0, poolFreeRaw - alreadyAssignedGlobal);
  const orgCommandCap = org ? Math.min(org.activeStaff, org.commandCapacity) : poolFreeRaw;
  const orgRatioCap = Math.max(
    1,
    Math.floor(Math.max(1, poolFreeRaw) * (session.domainRules.maxManpowerRatio ?? 0.85))
  );
  const orgAllowed = Math.max(
    0,
    Math.min(poolFreeAfterAssignments, orgCommandCap, poolFreeRaw > 0 ? orgRatioCap : 0)
  );

  const locState = targetLocationId
    ? computeLocationCapacityState(session, targetLocationId)
    : undefined;
  const alreadyAssignedInRoom = locState?.assignedCrew ?? 0;
  const effectiveRoomCeiling = locState
    ? Math.min(locState.maxOperationalCrew, locState.environmentalCapacity)
    : Math.max(4, orgAllowed);
  const locationMaxCrew = effectiveRoomCeiling;
  const opSlotsFree = locState ? Math.max(0, effectiveRoomCeiling - locState.assignedCrew) : orgAllowed;
  const occupantSlotsFree = locState
    ? Math.max(0, locState.maxOccupants - locState.currentOccupants)
    : orgAllowed;
  const teamSlotsFree =
    locState && locState.activeTeams >= locState.maxParallelTeams ? 0 : opSlotsFree;
  const isSpecialistOp = Boolean(
    profile &&
      ((profile.requiredSpecialistDomains?.length ?? 0) > 0 ||
        (profile.requiredSpecialistCount ?? 0) > 0)
  );
  const specialistFree =
    locState && isSpecialistOp && locState.activeTeams >= locState.maxSpecialistSlots
      ? 0
      : opSlotsFree;

  const locationAllowed = locState
    ? Math.max(0, Math.min(opSlotsFree, occupantSlotsFree, teamSlotsFree, specialistFree))
    : orgAllowed;

  const taskEffectiveCap = profile?.maxEffectiveCrew ?? Math.max(1, locationMaxCrew);
  const allocatableCrew = Math.max(0, Math.min(safeReq, orgAllowed, locationAllowed));
  const effectiveCrew = Math.max(0, Math.min(allocatableCrew, taskEffectiveCap));
  const overflowCrew = Math.max(0, safeReq - allocatableCrew);
  const waitingCrew = Math.max(0, allocatableCrew - effectiveCrew);

  let primaryBottleneck: ThreeTierManpowerResult['primaryBottleneck'] = 'none';
  if (safeReq > 0 && allocatableCrew === 0) {
    primaryBottleneck = locationAllowed === 0 ? 'location_capacity' : 'no_free_crew';
  } else if (safeReq > locationAllowed && locationAllowed <= orgAllowed) {
    primaryBottleneck = 'location_capacity';
  } else if (safeReq > orgAllowed) {
    primaryBottleneck = 'organization';
  } else if (allocatableCrew > taskEffectiveCap) {
    primaryBottleneck = 'task_diminishing';
  }

  let explanation = `تخصیص ${effectiveCrew} نفر مؤثر در محدوده ظرفیت سازمان و محل تأیید شد.`;
  if (primaryBottleneck === 'no_free_crew') {
    explanation = `نیروی آزاد برای اعزام وجود ندارد (${alreadyAssignedGlobal} نفر هم‌اکنون در عملیات فعال هستند).`;
  } else if (primaryBottleneck === 'location_capacity' && locState) {
    explanation = `از ${safeReq} نفر درخواستی، به‌دلیل ظرفیت عملیاتی «${locState.locationName}» (${locationMaxCrew} نفر، اشغال‌شده: ${locState.assignedCrew}، سقف حضور: ${locState.maxOccupants}) حداکثر ${allocatableCrew} نفر قابل اعزام هستند و ${overflowCrew} نفر در صف انتظار می‌مانند.`;
  } else if (primaryBottleneck === 'organization') {
    explanation = `از ${safeReq} نفر درخواستی، ظرفیت آزاد گروه و فرماندهی اجازه اعزام حداکثر ${allocatableCrew} نفر را می‌دهد (${overflowCrew} نفر مازاد).`;
  } else if (primaryBottleneck === 'task_diminishing') {
    explanation = `ظرفیت مؤثر این عملیات ${taskEffectiveCap} نفر است؛ حضور ${waitingCrew} نفر اضافه در حالت انتظار می‌ماند و سرعت را بیشتر نمی‌کند.`;
  }

  return {
    requested: safeReq,
    orgAllowed,
    locationAllowed,
    taskEffectiveCap,
    allocatableCrew,
    effectiveCrew,
    overflowCrew,
    waitingCrew,
    alreadyAssignedGlobal,
    alreadyAssignedInRoom,
    locationMaxCrew,
    overcrowdingPenalty: locState?.overcrowdingPenalty ?? 0,
    interferenceRisk: locState?.interferenceRisk ?? 0,
    capped: allocatableCrew < safeReq,
    primaryBottleneck,
    explanation,
  };
}

export function buildOperationProfileForIntent(
  intent: ActionIntent,
  rawCommand: string,
  targetLocation?: LocationDef,
  linkedTask?: TaskDef
): OperationProfile {
  if (linkedTask?.operationProfile) {
    return linkedTask.operationProfile;
  }

  const locCap = getLocationMaxOperationalCrew(targetLocation);
  const isDeepForensic =
    /آزمایش|انگشت|کارشناسی|کالبد|تحلیل دقیق|سم|دی.?ان.?ای|بازرسی کامل|بازرسی دقیق/.test(rawCommand);

  if (intent === 'INVESTIGATE' || (intent === 'ALLOCATE_RESOURCE' && isDeepForensic)) {
    const baseWork = isDeepForensic ? 40 : 30;
    const minElapsed = isDeepForensic ? 30 : 20;
    return {
      minCrew: 1,
      optimalCrew: Math.min(locCap, 3),
      maxEffectiveCrew: Math.min(locCap, 4),
      workUnitsRequired: baseWork,
      baseWorkDurationMinutes: baseWork,
      minimumElapsedMinutes: minElapsed,
      initialResultMinutes: Math.max(8, Math.round(minElapsed * 0.35)),
      diminishingReturnFactor: 0.65,
      parallelizable: true,
      overcrowdingSensitive: true,
      qualityDecayPerHour: isDeepForensic ? 4 : 3,
      interruptible: true,
      requiredSpecialistDomains: isDeepForensic ? ['locksmith_forensics'] : undefined,
      requiredSpecialistCount: isDeepForensic ? 1 : 0,
    };
  }

  if (intent === 'ALLOCATE_RESOURCE') {
    return {
      minCrew: 1,
      optimalCrew: Math.min(locCap, 4),
      maxEffectiveCrew: Math.max(1, locCap),
      workUnitsRequired: 35,
      baseWorkDurationMinutes: 35,
      minimumElapsedMinutes: 25,
      initialResultMinutes: 10,
      diminishingReturnFactor: 0.7,
      parallelizable: true,
      overcrowdingSensitive: true,
      qualityDecayPerHour: 3,
      interruptible: true,
    };
  }

  if (intent === 'STEALTH_ACT') {
    return {
      minCrew: 1,
      optimalCrew: 1,
      maxEffectiveCrew: 2,
      workUnitsRequired: 20,
      baseWorkDurationMinutes: 20,
      minimumElapsedMinutes: 15,
      initialResultMinutes: 8,
      diminishingReturnFactor: 0.35,
      parallelizable: false,
      overcrowdingSensitive: true,
      qualityDecayPerHour: 6,
      interruptible: true,
      requiredSpecialistDomains: ['street_informant'],
      requiredSpecialistCount: 1,
    };
  }

  if (intent === 'NEGOTIATE') {
    return {
      minCrew: 1,
      optimalCrew: 1,
      maxEffectiveCrew: 2,
      workUnitsRequired: 20,
      baseWorkDurationMinutes: 25,
      minimumElapsedMinutes: 15,
      initialResultMinutes: 10,
      diminishingReturnFactor: 0.25,
      parallelizable: false,
      overcrowdingSensitive: true,
      qualityDecayPerHour: 2,
      interruptible: true,
    };
  }

  if (intent === 'MOVE') {
    return {
      minCrew: 1,
      optimalCrew: 1,
      maxEffectiveCrew: Math.max(1, locCap),
      workUnitsRequired: 15,
      baseWorkDurationMinutes: 20,
      minimumElapsedMinutes: 10,
      initialResultMinutes: 5,
      diminishingReturnFactor: 0.2,
      parallelizable: true,
      overcrowdingSensitive: false,
      qualityDecayPerHour: 0,
      interruptible: true,
    };
  }

  if (intent === 'REST_RECOVER') {
    return {
      minCrew: 1,
      optimalCrew: 1,
      maxEffectiveCrew: 1,
      workUnitsRequired: 20,
      baseWorkDurationMinutes: 20,
      minimumElapsedMinutes: 15,
      initialResultMinutes: 10,
      diminishingReturnFactor: 0.1,
      parallelizable: false,
      overcrowdingSensitive: false,
      qualityDecayPerHour: 0,
      interruptible: true,
    };
  }

  if (intent === 'TEAM_BRIEF') {
    return {
      minCrew: 1,
      optimalCrew: 1,
      maxEffectiveCrew: 1,
      workUnitsRequired: 5,
      baseWorkDurationMinutes: 5,
      minimumElapsedMinutes: 5,
      initialResultMinutes: 2,
      diminishingReturnFactor: 0.1,
      parallelizable: false,
      overcrowdingSensitive: false,
      qualityDecayPerHour: 0,
      interruptible: true,
    };
  }

  if (intent === 'CONSULT_ADVISOR') {
    return {
      minCrew: 1,
      optimalCrew: 1,
      maxEffectiveCrew: 1,
      workUnitsRequired: 10,
      baseWorkDurationMinutes: 10,
      minimumElapsedMinutes: 5,
      initialResultMinutes: 3,
      diminishingReturnFactor: 0.1,
      parallelizable: false,
      overcrowdingSensitive: false,
      qualityDecayPerHour: 0,
      interruptible: true,
    };
  }

  if (intent === 'SUMMON_ACTOR') {
    return {
      minCrew: 1,
      optimalCrew: 1,
      maxEffectiveCrew: 1,
      workUnitsRequired: 15,
      baseWorkDurationMinutes: 15,
      minimumElapsedMinutes: 10,
      initialResultMinutes: 5,
      diminishingReturnFactor: 0.1,
      parallelizable: false,
      overcrowdingSensitive: false,
      qualityDecayPerHour: 0,
      interruptible: true,
    };
  }

  return {
    minCrew: 1,
    optimalCrew: 1,
    maxEffectiveCrew: Math.max(1, locCap),
    workUnitsRequired: 15,
    baseWorkDurationMinutes: 15,
    minimumElapsedMinutes: 10,
    initialResultMinutes: 5,
    diminishingReturnFactor: 0.4,
    parallelizable: true,
    overcrowdingSensitive: false,
    qualityDecayPerHour: 1,
    interruptible: true,
  };
}

export interface OperationEstimate {
  profile: OperationProfile;
  manpower: ThreeTierManpowerResult;
  workDurationMinutes: number;
  queueWaitEstimateMinutes: number;
  minimumElapsedMinutes: number;
  estimatedDurationMinutes: number;
  initialResultMinutes: number;
  finalResultMinutes: number;
  primaryConstraint: string;
  diminishingReturnsNote: string;
}

function estimateWorkDurationFromCrew(
  profile: OperationProfile,
  activeCrew: number,
  overcrowdingPenalty: number,
  fatigue: number,
  fatigueThreshold: number,
  isRestRecover: boolean
): number {
  const safeCrew = Math.max(1, activeCrew);
  const extraCrew = Math.max(0, safeCrew - profile.minCrew);
  const speedupMultiplier =
    profile.parallelizable && extraCrew > 0
      ? 1 + Math.log2(1 + extraCrew) * profile.diminishingReturnFactor
      : 1;
  const crowdFactor =
    profile.overcrowdingSensitive && overcrowdingPenalty > 0
      ? 1 + overcrowdingPenalty / 180
      : 1;
  const rawWorkDuration = (profile.baseWorkDurationMinutes / speedupMultiplier) * crowdFactor;
  const fatigueExtra = fatigue >= fatigueThreshold && !isRestRecover ? 15 : 0;
  return Math.max(5, Math.round(rawWorkDuration + fatigueExtra));
}

/**
 * Calculates realistic duration using crew count, diminishing returns, location capacity, and irreducible minimumElapsedMinutes.
 * Separates queueWaitEstimateMinutes from actual workDurationMinutes when no crew/capacity is immediately free.
 */
export function estimateOperation(
  session: GameSession,
  params: {
    factionId: string;
    intent: ActionIntent;
    rawCommand: string;
    targetLocation?: LocationDef;
    requestedManpower?: number;
    linkedTask?: TaskDef;
    fatigue?: number;
  }
): OperationEstimate {
  const profile = buildOperationProfileForIntent(
    params.intent,
    params.rawCommand,
    params.targetLocation,
    params.linkedTask
  );
  const requested = params.requestedManpower && params.requestedManpower > 0
    ? Math.round(params.requestedManpower)
    : 1;
  const manpower = evaluateThreeTierManpower(
    session,
    params.factionId,
    params.targetLocation?.id,
    requested,
    profile
  );

  // Separate queue wait from work duration when effectiveCrew === 0 (never pretend 1 crew is active!)
  const isQueued = requested > 0 && manpower.effectiveCrew === 0;
  let queueWaitEstimateMinutes = 0;
  if (isQueued) {
    const blockingReleases = (session.operationAssignments ?? [])
      .filter(
        (a) =>
          (a.status === 'ACTIVE' || a.status === 'ASSIGNED') &&
          (a.locationId === params.targetLocation?.id || a.factionId === params.factionId)
      )
      .map((a) => Math.max(5, a.expectedReleaseMinute - session.gameTimeMinutes))
      .sort((x, y) => x - y);
    queueWaitEstimateMinutes = blockingReleases[0] ?? Math.max(15, profile.minimumElapsedMinutes);
  }

  const crewForWorkCurve = isQueued ? Math.max(1, profile.minCrew) : Math.max(1, manpower.effectiveCrew);
  const workDurationMinutes = estimateWorkDurationFromCrew(
    profile,
    crewForWorkCurve,
    manpower.overcrowdingPenalty,
    params.fatigue ?? 0,
    session.domainRules.fatiguePenaltyThreshold ?? 70,
    params.intent === 'REST_RECOVER'
  );
  const minimumElapsedMinutes = profile.minimumElapsedMinutes;
  const executionDuration = Math.max(workDurationMinutes, minimumElapsedMinutes);
  const estimatedDurationMinutes = executionDuration + queueWaitEstimateMinutes;
  const initialResultMinutes = Math.min(executionDuration, profile.initialResultMinutes);

  const primaryConstraint =
    manpower.primaryBottleneck === 'location_capacity'
      ? `ظرفیت مکان (${manpower.locationMaxCrew} نفر)`
      : manpower.primaryBottleneck === 'no_free_crew'
        ? `نبود نیروی آزاد (تأخیر صف ${queueWaitEstimateMinutes} دقیقه)`
        : manpower.primaryBottleneck === 'organization'
          ? `ظرفیت نیروی آزاد گروه (${manpower.orgAllowed} نفر)`
          : minimumElapsedMinutes > workDurationMinutes
            ? `زمان فیزیکی حداقلی (${minimumElapsedMinutes} دقیقه)`
            : manpower.primaryBottleneck === 'task_diminishing'
              ? `کاهش بازده نیرو (سقف مؤثر ${profile.maxEffectiveCrew} نفر)`
              : 'عادی و بدون گلوگاه خاص';

  const diminishingReturnsNote = isQueued
    ? `در حال حاضر نیرویی در دسترس نیست؛ حدود ${queueWaitEstimateMinutes} دقیقه انتظار صف پیش از شروع کار (${workDurationMinutes} دقیقه) برآورد می‌شود.`
    : manpower.effectiveCrew > 1 && minimumElapsedMinutes > workDurationMinutes
      ? `اعزام ${manpower.effectiveCrew} نفر کار عملیاتی را به ${workDurationMinutes} دقیقه کاهش می‌دهد، اما زمان فیزیکی/آزمایشگاهی غیرقابل‌کاهش ${minimumElapsedMinutes} دقیقه باقی می‌ماند.`
      : manpower.effectiveCrew > profile.optimalCrew
        ? `فراتر از ${profile.optimalCrew} نفر، افزایش سرعت با بازده نزولی همراه است.`
        : '';

  return {
    profile,
    manpower,
    workDurationMinutes,
    queueWaitEstimateMinutes,
    minimumElapsedMinutes,
    estimatedDurationMinutes,
    initialResultMinutes,
    finalResultMinutes: estimatedDurationMinutes,
    primaryConstraint,
    diminishingReturnsNote,
  };
}

export function createOperationAssignment(
  session: GameSession,
  params: {
    operationId: string;
    taskId?: string;
    factionId: string;
    locationId: string;
    role: string;
    crewCount: number;
    expectedDurationMinutes: number;
    assignmentRole?: 'effective' | 'waiting' | 'overflow';
    status?: OperationAssignmentStatus;
  }
): OperationAssignment | null {
  if (params.crewCount <= 0) return null;
  const humanRes = session.resources.find(
    (r) => r.ownerId === params.factionId && r.category === 'human'
  );
  if (!session.operationAssignments) session.operationAssignments = [];
  const assignmentRole = params.assignmentRole ?? 'effective';
  const status: OperationAssignmentStatus =
    params.status ?? (assignmentRole === 'effective' ? 'ACTIVE' : 'WAITING');
  const assignment: OperationAssignment = {
    id: `asgn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    operationId: params.operationId,
    taskId: params.taskId,
    factionId: params.factionId,
    locationId: params.locationId,
    resourceId: humanRes?.id ?? 'human_pool',
    role: params.role,
    assignmentRole,
    crewCount: Math.max(1, Math.round(params.crewCount)),
    status,
    assignedAtMinute: session.gameTimeMinutes,
    expectedReleaseMinute: session.gameTimeMinutes + Math.max(5, params.expectedDurationMinutes),
  };
  session.operationAssignments.push(assignment);
  syncAllLocationCapacityStates(session);
  return assignment;
}

export function releaseOperationAssignments(
  session: GameSession,
  operationId: string,
  reason: string
): number {
  if (!session.operationAssignments) return 0;
  let releasedCrew = 0;
  for (const a of session.operationAssignments) {
    if (
      a.operationId === operationId &&
      (a.status === 'ASSIGNED' || a.status === 'ACTIVE' || a.status === 'WAITING')
    ) {
      const wasActive = a.status === 'ASSIGNED' || a.status === 'ACTIVE';
      a.status = 'RELEASED';
      a.releasedAtMinute = session.gameTimeMinutes;
      a.releaseReason = reason;
      if (wasActive) releasedCrew += a.crewCount;
    }
  }
  if (releasedCrew > 0) {
    syncAllLocationCapacityStates(session);
  }
  return releasedCrew;
}

export function createProcessRuntime(
  session: GameSession,
  params: {
    id?: string;
    commandRecordId?: string;
    targetTaskId?: string;
    actorId: string;
    factionId: string;
    locationId: string;
    locationName: string;
    title: string;
    intent: ActionIntent;
    estimate: OperationEstimate;
    pendingEvidenceId?: string;
    pendingKnowledgeId?: string;
    deadlineMinute?: number;
    capacityPolicy?: CapacityPolicy;
  }
): ProcessRuntime {
  const procId =
    params.id ?? `proc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
  const { estimate } = params;
  const capacityPolicy: CapacityPolicy = params.capacityPolicy ?? 'QUEUE';
  const effectiveCrew = Math.max(0, estimate.manpower.effectiveCrew);
  const waitingCrew = Math.max(0, estimate.manpower.waitingCrew);
  const overflowCrew = Math.max(0, estimate.manpower.overflowCrew);
  const needsCrew = estimate.manpower.requested > 0 && effectiveCrew === 0;
  const initialStatus: ExecutionStatus = needsCrew
    ? capacityPolicy === 'BLOCK'
      ? 'BLOCKED'
      : 'WAITING_FOR_CAPACITY'
    : 'IN_PROGRESS';

  // Only effectiveCrew occupies ACTIVE operational capacity slots; waiting/overflow stay non-consuming
  const assignedCrew = initialStatus === 'IN_PROGRESS' ? effectiveCrew : 0;
  const locCap = Math.max(1, estimate.manpower.locationMaxCrew);
  const loadPct = clamp(
    Math.round(((estimate.manpower.alreadyAssignedInRoom + assignedCrew) / locCap) * 100),
    0,
    100
  );
  const workUnitsRequired = Math.max(
    5,
    estimate.profile.workUnitsRequired || estimate.workDurationMinutes
  );

  const proc: ProcessRuntime = {
    id: procId,
    commandRecordId: params.commandRecordId,
    targetTaskId: params.targetTaskId,
    actorId: params.actorId,
    factionId: params.factionId,
    locationId: params.locationId,
    locationName: params.locationName,
    title: params.title,
    intent: params.intent,
    status: initialStatus,
    capacityPolicy,
    startMinute: session.gameTimeMinutes,
    actualStartMinute: initialStatus === 'IN_PROGRESS' ? session.gameTimeMinutes : undefined,
    elapsedMinutes: 0,
    minimumElapsedMinutes: estimate.minimumElapsedMinutes,
    workDurationMinutes: estimate.workDurationMinutes,
    queueWaitEstimateMinutes: estimate.queueWaitEstimateMinutes,
    workUnitsRequired,
    completedWorkUnits: 0,
    initialResultMinutes: estimate.initialResultMinutes,
    finalResultMinute: session.gameTimeMinutes + estimate.estimatedDurationMinutes,
    deadlineMinute: params.deadlineMinute,
    requestedCrew: estimate.manpower.requested,
    assignedCrew,
    effectiveCrew,
    waitingCrew,
    overflowCrew,
    workProgress: 0,
    qualityScore: 95,
    rawQualityScore: 95,
    qualityDecayPerHour: estimate.profile.qualityDecayPerHour ?? 3,
    environmentalDecayFactor: 1,
    requiredSpecialistDomains: estimate.profile.requiredSpecialistDomains,
    requiredSpecialistCount: estimate.profile.requiredSpecialistCount,
    capacityLoadPercent: loadPct,
    initialResultReported: false,
    primaryConstraint: estimate.primaryConstraint,
    pendingEvidenceId: params.pendingEvidenceId,
    pendingKnowledgeId: params.pendingKnowledgeId,
    assignmentIds: [],
    gauges: {
      work: makeGauge('work', 'پیشرفت کار', 0, 100, '%', 0),
      elapsed_time: makeGauge(
        'elapsed_time',
        'زمان سپری‌شده',
        0,
        estimate.minimumElapsedMinutes,
        'دقیقه',
        0
      ),
      integrity: makeGauge('integrity', 'کیفیت و اعتبار', 95, 100, '%', 95),
      capacity: makeGauge(
        'capacity',
        'فشار ظرفیت مکان',
        estimate.manpower.alreadyAssignedInRoom + assignedCrew,
        locCap,
        'نفر',
        loadPct
      ),
    },
  };

  if (assignedCrew > 0) {
    const asgn = createOperationAssignment(session, {
      operationId: procId,
      taskId: params.targetTaskId,
      factionId: params.factionId,
      locationId: params.locationId,
      role: params.title.slice(0, 40),
      crewCount: assignedCrew,
      expectedDurationMinutes: estimate.estimatedDurationMinutes,
      assignmentRole: 'effective',
      status: 'ACTIVE',
    });
    if (asgn) proc.assignmentIds.push(asgn.id);
  }
  if (waitingCrew > 0) {
    const waitAsgn = createOperationAssignment(session, {
      operationId: procId,
      taskId: params.targetTaskId,
      factionId: params.factionId,
      locationId: params.locationId,
      role: `صف انتظار: ${params.title.slice(0, 32)}`,
      crewCount: waitingCrew,
      expectedDurationMinutes: estimate.estimatedDurationMinutes,
      assignmentRole: 'waiting',
      status: 'WAITING',
    });
    if (waitAsgn) proc.assignmentIds.push(waitAsgn.id);
  }

  if (!Array.isArray(session.activeProcesses)) session.activeProcesses = [];
  session.activeProcesses.push(proc);
  updateProcessGauges(session, proc);
  syncAllLocationCapacityStates(session);
  return proc;
}

function updateProcessGauges(session: GameSession, proc: ProcessRuntime): void {
  const locState = computeLocationCapacityState(session, proc.locationId);
  const loadPct = clamp(
    Math.round((locState.assignedCrew / Math.max(1, locState.maxOperationalCrew)) * 100),
    0,
    100
  );
  proc.capacityLoadPercent = loadPct;
  const specialistSlotsUsed = (session.activeProcesses ?? []).filter(
    (p) =>
      p.locationId === proc.locationId &&
      (p.status === 'IN_PROGRESS' || p.status === 'PARTIAL_RESULT' || p.status === 'WAITING_FOR_MINIMUM_TIME') &&
      ((p.requiredSpecialistDomains?.length ?? 0) > 0 || (p.requiredSpecialistCount ?? 0) > 0)
  ).length;
  proc.capacitySummary = {
    occupants: locState.currentOccupants,
    maxOccupants: locState.maxOccupants,
    assignedCrew: locState.assignedCrew,
    maxOperationalCrew: locState.maxOperationalCrew,
    environmentalCapacity: locState.environmentalCapacity,
    activeTeams: locState.activeTeams,
    maxParallelTeams: locState.maxParallelTeams,
    specialistSlotsUsed,
    maxSpecialistSlots: locState.maxSpecialistSlots,
  };
  proc.gauges = {
    work: makeGauge('work', 'پیشرفت کار', proc.workProgress, 100, '%', proc.workProgress),
    elapsed_time: makeGauge(
      'elapsed_time',
      'زمان سپری‌شده',
      proc.elapsedMinutes,
      proc.minimumElapsedMinutes,
      'دقیقه'
    ),
    integrity: makeGauge('integrity', 'کیفیت و اعتبار', proc.qualityScore, 100, '%', proc.qualityScore),
    capacity: makeGauge(
      'capacity',
      'فشار ظرفیت مکان',
      locState.assignedCrew,
      locState.maxOperationalCrew,
      'نفر',
      loadPct
    ),
  };
}

/**
 * Deterministic World Scheduler:
 * Advances active processes strictly by `deltaGameMinutes` (NOT blindly by turns).
 * Enforces:
 * - work completion vs irreducible minimumElapsedMinutes (WAITING_FOR_MINIMUM_TIME)
 * - initial result reporting (PARTIAL_RESULT)
 * - deadline expiry (EXPIRED)
 * - linked targetTaskId advancement only
 * - releasing OperationAssignments ONLY when truly completed/expired/cancelled
 */
export function tickWorldScheduler(
  session: GameSession,
  deltaGameMinutes: number
): GameEvent[] {
  const emitted: GameEvent[] = [];
  ensureSessionCapacityAndClock(session);
  if (deltaGameMinutes <= 0 || !session.activeProcesses || session.activeProcesses.length === 0) {
    return emitted;
  }

  // First pass: advance active/running processes so completed ones release room & crew slots first
  for (const proc of session.activeProcesses) {
    if (
      proc.status === 'COMPLETED' ||
      proc.status === 'FAILED' ||
      proc.status === 'EXPIRED' ||
      proc.status === 'CANCELLED' ||
      proc.status === 'BLOCKED' ||
      proc.status === 'WAITING_FOR_CAPACITY'
    ) {
      continue;
    }

    const workUnitsReq = Math.max(5, proc.workUnitsRequired ?? proc.workDurationMinutes);
    if (typeof proc.completedWorkUnits !== 'number') {
      proc.completedWorkUnits = (proc.workProgress / 100) * workUnitsReq;
    }
    if (typeof proc.rawQualityScore !== 'number') {
      proc.rawQualityScore = proc.qualityScore;
    }

    // Check deadline expiration
    if (
      proc.deadlineMinute !== undefined &&
      session.gameTimeMinutes > proc.deadlineMinute &&
      proc.workProgress < 100
    ) {
      proc.status = 'EXPIRED';
      releaseOperationAssignments(session, proc.id, 'اتمام مهلت زمانی عملیات');
      updateProcessGauges(session, proc);
      const expEv: GameEvent = {
        id: `proc_exp_${proc.id}_${session.turn}`,
        sessionId: session.id,
        turn: session.turn,
        gameTimeMinutes: session.gameTimeMinutes,
        realTimestamp: new Date().toISOString(),
        actorId: proc.actorId,
        actorName: session.actors.find((a) => a.id === proc.actorId)?.name ?? 'سیستم',
        factionId: proc.factionId,
        eventType: 'TASK_UPDATE',
        resultStatus: 'FAILURE',
        executionStatus: 'EXPIRED',
        processId: proc.id,
        targetTaskId: proc.targetTaskId,
        narrativeText: `مهلت عملیات «${proc.title}» منقضی شد و نیروهای مستقر آزاد گردیدند.`,
        toneAtCreation: session.tone,
        visibility: 'TEAM_ONLY',
        allowedFactionIds: [proc.factionId],
        allowedActorIds: [proc.actorId],
        resourceChanges: [],
        knowledgeUnlockedIds: [],
        evidenceUnlockedIds: [],
        triggeredEventIds: [],
        consequences: [`آزادسازی ${proc.assignedCrew} نفر پس از انقضای عملیات.`],
        resolutionSteps: [],
        snapshotState: captureCompactSnapshot(session),
      };
      session.eventLog.push(expEv);
      emitted.push(expEv);
      continue;
    }

    proc.elapsedMinutes += deltaGameMinutes;
    const locState = computeLocationCapacityState(session, proc.locationId);
    const hasMinCrew = proc.requestedCrew === 0 || proc.effectiveCrew >= 1;

    if (
      hasMinCrew &&
      (proc.status === 'IN_PROGRESS' || proc.status === 'PARTIAL_RESULT')
    ) {
      const actorObj = session.actors.find((a) => a.id === proc.actorId);
      const fatigueThreshold = session.domainRules.fatiguePenaltyThreshold ?? 70;
      const fatigueFactor =
        actorObj && actorObj.fatigue >= fatigueThreshold && proc.intent !== 'REST_RECOVER'
          ? 0.85
          : 1;
      const crowdEfficiency =
        locState.overcrowdingPenalty > 0
          ? clamp(1 - locState.overcrowdingPenalty / 220, 0.55, 1)
          : 1;
      const crewRatio =
        proc.requestedCrew > 0 && proc.assignedCrew > 0
          ? clamp(proc.effectiveCrew / Math.max(1, proc.assignedCrew), 0.5, 1.5)
          : 1;
      const unitsPerMin =
        (workUnitsReq / Math.max(5, proc.workDurationMinutes)) *
        fatigueFactor *
        crowdEfficiency *
        crewRatio;
      proc.completedWorkUnits = Math.min(
        workUnitsReq,
        proc.completedWorkUnits + unitsPerMin * deltaGameMinutes
      );
      proc.workProgress = clamp(
        Math.round((proc.completedWorkUnits / workUnitsReq) * 100),
        0,
        100
      );
    }

    // Continuous per-minute quality decay driven by profile + environment (invariant across 30x1min vs 1x30min ticks!)
    const overcrowdingRatePerMin = locState.overcrowdingPenalty > 0 ? 0.06 : 0;
    const profileDecayPerHour =
      typeof proc.qualityDecayPerHour === 'number' ? proc.qualityDecayPerHour : 3;
    const envFactor =
      typeof proc.environmentalDecayFactor === 'number' ? proc.environmentalDecayFactor : 1;
    const baseDecayRatePerMin = (profileDecayPerHour / 60) * envFactor;
    proc.rawQualityScore = Math.max(
      35,
      proc.rawQualityScore - (overcrowdingRatePerMin + baseDecayRatePerMin) * deltaGameMinutes
    );
    proc.qualityScore = clamp(Math.round(proc.rawQualityScore), 35, 100);

    const linkedCmd = proc.commandRecordId
      ? session.commandHistory?.find((c) => c.id === proc.commandRecordId)
      : undefined;
    const workDone =
      proc.completedWorkUnits >= workUnitsReq - 1e-6 || proc.workProgress >= 100;
    const minTimeReached = proc.elapsedMinutes >= proc.minimumElapsedMinutes;

    if (workDone && !minTimeReached) {
      proc.status = 'WAITING_FOR_MINIMUM_TIME';
      if (!proc.initialResultReported && proc.elapsedMinutes >= proc.initialResultMinutes) {
        proc.initialResultReported = true;
      }
      updateProcessGauges(session, proc);
      continue;
    }

    if (workDone && minTimeReached) {
      proc.status = 'COMPLETED';
      proc.workProgress = 100;
      proc.completedWorkUnits = workUnitsReq;
      const releasedCrew = releaseOperationAssignments(session, proc.id, 'تکمیل نهایی عملیات');
      updateProcessGauges(session, proc);

      if (linkedCmd) {
        linkedCmd.executionStatus = 'COMPLETED';
        if (linkedCmd.status === 'IN_PROGRESS') {
          linkedCmd.turnsRemaining = 0;
        }
      }

      let taskStatusAfter = undefined as OutcomeDimensions['taskStatus'];
      if (proc.targetTaskId) {
        const linkedTask = session.tasks.find((t) => t.id === proc.targetTaskId);
        if (linkedTask && linkedTask.ownerFactionId === proc.factionId) {
          if (!linkedCmd) {
            advanceTaskProgress(session, linkedTask.id, 40);
          }
          taskStatusAfter = linkedTask.status;
        }
      }

      const unlockedEvIds: string[] = [];
      const unlockedKnIds: string[] = [];
      if (proc.pendingEvidenceId) {
        const ev = session.evidence.find((e) => e.id === proc.pendingEvidenceId);
        if (ev && !ev.discoveredBy.includes(proc.factionId)) {
          ev.discoveredBy.push(proc.actorId, proc.factionId);
          unlockedEvIds.push(ev.id);
          if (ev.linkedKnowledgeId) {
            const kn = session.knowledge.find((k) => k.id === ev.linkedKnowledgeId);
            if (kn && !kn.discoveredBy.includes(proc.factionId)) {
              kn.discoveredBy.push(proc.actorId, proc.factionId);
              kn.discoveryTime = session.gameTimeMinutes;
              unlockedKnIds.push(kn.id);
            }
          }
        }
      }

      const compEv: GameEvent = {
        id: `proc_done_${proc.id}_${session.turn}`,
        sessionId: session.id,
        turn: session.turn,
        gameTimeMinutes: session.gameTimeMinutes,
        realTimestamp: new Date().toISOString(),
        actorId: proc.actorId,
        actorName: session.actors.find((a) => a.id === proc.actorId)?.name ?? 'تیم عملیاتی',
        factionId: proc.factionId,
        eventType: 'COMMAND_COMPLETED',
        intent: proc.intent,
        resultStatus: 'SUCCESS',
        executionStatus: 'COMPLETED',
        taskStatus: taskStatusAfter,
        evidenceQuality: proc.qualityScore,
        confidence: Math.min(95, proc.qualityScore),
        processId: proc.id,
        targetTaskId: proc.targetTaskId,
        narrativeText: `عملیات «${proc.title}» در «${proc.locationName}» پس از ${proc.elapsedMinutes} دقیقه واقعی تکمیل نهایی شد (کیفیت ${proc.qualityScore}%${releasedCrew > 0 ? `، آزادسازی ${releasedCrew} نفر` : ''}).`,
        toneAtCreation: session.tone,
        visibility: 'TEAM_ONLY',
        allowedFactionIds: [proc.factionId],
        allowedActorIds: [proc.actorId],
        resourceChanges: [],
        knowledgeUnlockedIds: unlockedKnIds,
        evidenceUnlockedIds: unlockedEvIds,
        triggeredEventIds: [],
        consequences:
          releasedCrew > 0 ? [`${releasedCrew} نفر نیروی عملیاتی آزاد شدند.`] : [],
        resolutionSteps: [],
        snapshotState: captureCompactSnapshot(session),
      };
      session.eventLog.push(compEv);
      emitted.push(compEv);
      continue;
    }

    if (!proc.initialResultReported && proc.elapsedMinutes >= proc.initialResultMinutes) {
      proc.initialResultReported = true;
      proc.status = 'PARTIAL_RESULT';
      const pendingEv = proc.pendingEvidenceId
        ? session.evidence.find((e) => e.id === proc.pendingEvidenceId)
        : undefined;
      proc.partialResultPayload = {
        provisionalFinding: pendingEv
          ? `نشانه‌های اولیه مرتبط با «${pendingEv.title}» مشاهده شده، اما هنوز نیازمند راستی‌آزمایی نهایی است.`
          : `بررسی اولیه «${proc.title}» آغاز شده و نشانه‌های غیرقطعی در حال ثبت است.`,
        currentQuality: proc.qualityScore,
        confidencePercent: clamp(Math.round(proc.qualityScore * 0.55 + proc.workProgress * 0.25), 20, 80),
        unverifiedItems: [
          `اتمام حداقل زمان فیزیکی (${proc.minimumElapsedMinutes} دقیقه)`,
          pendingEv ? `تطبیق نهایی مدرک «${pendingEv.title}»` : 'تأیید نهایی شواهد میدانی',
        ],
        methodLimitations: [
          proc.requiredSpecialistDomains?.length
            ? `یافته مقدماتی قبل از تکمیل ارزیابی تخصصی (${proc.requiredSpecialistDomains.join(', ')})`
            : 'نتیجه تا پیش از تکمیل کار و گذر زمان حداقلی قطعی نیست.',
        ],
        nonFinalFacts: [
          `پیشرفت فعلی کار: ${proc.workProgress}%`,
          `کیفیت فعلی بررسی: ${proc.qualityScore}%`,
        ],
      };
    }
    updateProcessGauges(session, proc);
  }

  // Second pass: promote queued WAITING_FOR_CAPACITY processes once room/crew slots free up (without counting queue wait as elapsed work!)
  for (const proc of session.activeProcesses) {
    if (proc.status !== 'WAITING_FOR_CAPACITY') continue;

    if (
      proc.deadlineMinute !== undefined &&
      session.gameTimeMinutes > proc.deadlineMinute
    ) {
      proc.status = 'EXPIRED';
      releaseOperationAssignments(session, proc.id, 'اتمام مهلت در صف انتظار');
      updateProcessGauges(session, proc);
      continue;
    }

    const locDef = session.locations.find((l) => l.id === proc.locationId);
    const profile = buildOperationProfileForIntent(proc.intent, proc.title, locDef);
    const manpowerNow = evaluateThreeTierManpower(
      session,
      proc.factionId,
      proc.locationId,
      Math.max(1, proc.requestedCrew),
      profile
    );
    if (manpowerNow.effectiveCrew >= profile.minCrew) {
      const actorObj = session.actors.find((a) => a.id === proc.actorId);
      const recalculatedWorkMinutes = estimateWorkDurationFromCrew(
        profile,
        manpowerNow.effectiveCrew,
        manpowerNow.overcrowdingPenalty,
        actorObj?.fatigue ?? 0,
        session.domainRules.fatiguePenaltyThreshold ?? 70,
        proc.intent === 'REST_RECOVER'
      );

      // Mark prior WAITING assignments for this operation as PROMOTED before assigning ACTIVE crew
      if (session.operationAssignments) {
        for (const oldAsgn of session.operationAssignments) {
          if (oldAsgn.operationId === proc.id && oldAsgn.status === 'WAITING') {
            oldAsgn.status = 'PROMOTED';
            oldAsgn.releasedAtMinute = session.gameTimeMinutes;
            oldAsgn.releaseReason = 'ارتقا از صف انتظار به وضعیت فعال';
          }
        }
      }

      proc.status = 'IN_PROGRESS';
      proc.actualStartMinute = session.gameTimeMinutes;
      proc.queueWaitEstimateMinutes = 0;
      proc.assignedCrew = manpowerNow.effectiveCrew;
      proc.effectiveCrew = manpowerNow.effectiveCrew;
      proc.waitingCrew = manpowerNow.waitingCrew;
      proc.overflowCrew = manpowerNow.overflowCrew;
      proc.workDurationMinutes = recalculatedWorkMinutes;
      proc.finalResultMinute =
        session.gameTimeMinutes +
        Math.max(proc.minimumElapsedMinutes, recalculatedWorkMinutes);
      const asgn = createOperationAssignment(session, {
        operationId: proc.id,
        taskId: proc.targetTaskId,
        factionId: proc.factionId,
        locationId: proc.locationId,
        role: proc.title.slice(0, 40),
        crewCount: manpowerNow.effectiveCrew,
        expectedDurationMinutes: Math.max(
          proc.minimumElapsedMinutes,
          recalculatedWorkMinutes
        ),
        assignmentRole: 'effective',
        status: 'ACTIVE',
      });
      if (asgn) proc.assignmentIds.push(asgn.id);
      if (proc.commandRecordId) {
        const linkedCmd = session.commandHistory?.find((c) => c.id === proc.commandRecordId);
        if (linkedCmd) linkedCmd.executionStatus = 'IN_PROGRESS';
      }
      updateProcessGauges(session, proc);
    }
  }

  refreshTaskStatuses(session);
  syncAllLocationCapacityStates(session);
  return emitted;
}

export function deriveOutcomeDimensions(params: {
  resultStatus: ActionResultStatus;
  executionStatusOverride?: ExecutionStatus;
  linkedTask?: TaskDef;
  evidenceQuality?: number;
  probabilityScore?: number;
}): OutcomeDimensions {
  const executionStatus: ExecutionStatus =
    params.executionStatusOverride ??
    (params.resultStatus === 'BLOCKED'
      ? 'BLOCKED'
      : params.resultStatus === 'FAILURE'
        ? 'FAILED'
        : params.resultStatus === 'DELAYED'
          ? 'WAITING_FOR_CAPACITY'
          : params.resultStatus === 'NEEDS_APPROVAL'
            ? 'WAITING_FOR_RESOURCES'
            : params.resultStatus === 'PARTIAL_SUCCESS'
              ? 'PARTIAL_RESULT'
              : 'COMPLETED');

  return {
    executionStatus,
    taskStatus: params.linkedTask?.status,
    evidenceQuality: params.evidenceQuality,
    confidence:
      params.probabilityScore !== undefined
        ? clamp(Math.round(params.probabilityScore), 0, 100)
        : undefined,
  };
}

/**
 * Builds a deterministic pre-execution Action Preview (0 LLM tokens).
 */
export function buildActionPreview(
  session: GameSession,
  actor: ActorState,
  intent: ActionIntent,
  rawCommand: string,
  params?: {
    targetId?: string;
    targetLocation?: LocationDef;
    requestedManpower?: number;
    visibility?: VisibilityScope;
    plan?: StructuredActionPlan | null;
    linkedTask?: TaskDef;
  }
): ActionPreviewReport {
  ensureSessionCapacityAndClock(session);
  const loc =
    params?.targetLocation ??
    session.locations.find((l) => l.id === actor.locationId);
  const readOnlyKind = detectReadOnlyQueryKind(
    rawCommand,
    extractProhibitions(rawCommand, session).prohibitions
  );
  if (readOnlyKind !== null) {
    const startClock = session.scenarioStartClock ?? '20:30';
    return {
      rawCommand,
      targetId: params?.targetId,
      targetLocationId: loc?.id,
      targetLocationName: loc?.name ?? 'مکان فعلی',
      visibility: params?.visibility ?? 'TEAM_ONLY',
      intent,
      stepCount: 1,
      requestedCrew: 0,
      allocatableCrew: 0,
      effectiveCrew: 0,
      overflowCrew: 0,
      waitingCrew: 0,
      locationMaxCrew: 0,
      locationCurrentCrew: 0,
      estimatedDurationMinutes: 0,
      workDurationMinutes: 0,
      minimumElapsedMinutes: 0,
      initialResultMinutes: 0,
      primaryConstraint: 'فقط‌خواندنی (بدون مصرف منبع یا پیشروی زمان)',
      explanation: 'استعلام فقط‌خواندنی بدون تغییر وضعیت جهان اجرا می‌شود.',
      estimatedResourceCosts: [],
      estimatedClockFinish: formatClockFromMinutes(startClock, session.gameTimeMinutes),
      requiresConfirmation: false,
    };
  }
  const extractedNum = extractNumberToken(rawCommand, true);
  const extractedCrew =
    params?.requestedManpower ??
    ((intent === 'ALLOCATE_RESOURCE' || /نیرو|نفر|مامور|مأمور|تیم|بسیج/.test(rawCommand)) &&
    extractedNum !== undefined
      ? extractedNum
      : 1);

  const estimate = estimateOperation(session, {
    factionId: actor.factionId,
    intent,
    rawCommand,
    targetLocation: loc,
    requestedManpower: extractedCrew,
    linkedTask: params?.linkedTask,
    fatigue: actor.fatigue,
  });

  const factionBudget = session.resources.find(
    (r) => r.ownerId === actor.factionId && r.category === 'financial'
  );
  const costs: ActionPreviewReport['estimatedResourceCosts'] = [];
  if (factionBudget) {
    const budgetCost =
      intent === 'ALLOCATE_RESOURCE'
        ? 18
        : intent === 'SABOTAGE_BETRAY'
          ? 15
          : intent === 'CREATE_TASK'
            ? 12
            : intent === 'NEGOTIATE'
              ? 10
              : intent === 'STEALTH_ACT'
                ? 8
                : intent === 'INVESTIGATE'
                  ? 5
                  : intent === 'SUMMON_ACTOR'
                    ? 4
                    : 0;
    if (budgetCost > 0) {
      costs.push({
        label: factionBudget.name,
        amount: budgetCost,
        unit: factionBudget.unit,
      });
    }
  }

  const startClock = session.scenarioStartClock ?? '20:30';
  const finishClock = formatClockFromMinutes(
    startClock,
    session.gameTimeMinutes + estimate.estimatedDurationMinutes
  );
  const stepCount = params?.plan?.steps.length ?? 1;
  const requiresConfirmation =
    extractedCrew >= 2 ||
    stepCount >= 3 ||
    intent === 'ALLOCATE_RESOURCE' ||
    intent === 'ACCUSE' ||
    intent === 'SABOTAGE_BETRAY' ||
    (estimate.estimatedDurationMinutes >= 30 && intent !== 'REST_RECOVER') ||
    estimate.manpower.capped ||
    costs.some((c) => c.amount >= 15);

  return {
    rawCommand,
    targetId: params?.targetId,
    targetLocationId: loc?.id,
    targetLocationName: loc?.name ?? 'مکان فعلی',
    visibility: params?.visibility ?? 'TEAM_ONLY',
    intent,
    stepCount,
    requestedCrew: estimate.manpower.requested,
    allocatableCrew: estimate.manpower.allocatableCrew,
    effectiveCrew: estimate.manpower.effectiveCrew,
    overflowCrew: estimate.manpower.overflowCrew,
    waitingCrew: estimate.manpower.waitingCrew,
    locationMaxCrew: estimate.manpower.locationMaxCrew,
    locationCurrentCrew: estimate.manpower.alreadyAssignedInRoom,
    estimatedDurationMinutes: estimate.estimatedDurationMinutes,
    workDurationMinutes: estimate.workDurationMinutes,
    minimumElapsedMinutes: estimate.minimumElapsedMinutes,
    initialResultMinutes: estimate.initialResultMinutes,
    primaryConstraint: estimate.primaryConstraint,
    explanation: [estimate.manpower.explanation, estimate.diminishingReturnsNote]
      .filter(Boolean)
      .join(' '),
    estimatedResourceCosts: costs,
    estimatedClockFinish: finishClock,
    requiresConfirmation,
  };
}

/**
 * Selective preview policy: show preview ONLY for heavy, multi-step, or resource/manpower-allocating commands.
 */
export function shouldRequireActionPreview(preview: ActionPreviewReport): boolean {
  return preview.requiresConfirmation;
}
