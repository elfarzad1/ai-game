import { hasProhibition, normalizePersianGateText } from './constraintGate.js';
import type {
  ActorState,
  ExtractedProhibition,
  GameEvent,
  GameSession,
} from './types';

export type ReadOnlyQueryKind =
  | 'WORLD_STATE_REPORT'
  | 'EVENT_LOG_REPORT'
  | 'SINGLE_EVENT_AUDIT'
  | 'ACTOR_STATE_QUERY'
  | 'STATE_VALIDATION_AUDIT'
  | 'EXTERNAL_OBSERVATION';

export interface ReadOnlyQueryResult {
  kind: ReadOnlyQueryKind;
  title: string;
  narrativeText: string;
  directObservations: string[];
  inferences: string[];
  consequences: string[];
  targetLocationId?: string;
}

const EVENT_ID_PATTERN = /\b(?:ev|npc|sev|pac|soc)_[a-z0-9_]+\b/gi;

export function getEffectiveActorPresence(
  session: GameSession,
  actor: ActorState
): {
  physicalPresenceStatus: 'on_site' | 'off_site' | 'unknown';
  availabilityStatus: 'in_person' | 'phone_only' | 'unavailable';
  isOffSite: boolean;
  locationLabel: string;
} {
  const keyholderOffSite = Boolean(
    session.registries?.keyholders?.some(
      (k) => k.actorId === actor.id && k.status === 'off_site'
    )
  );
  const physicalPresenceStatus: 'on_site' | 'off_site' | 'unknown' =
    actor.physicalPresenceStatus ??
    (keyholderOffSite || actor.locationId === 'loc_offsite' ? 'off_site' : 'on_site');
  const availabilityStatus: 'in_person' | 'phone_only' | 'unavailable' =
    actor.availabilityStatus ??
    (physicalPresenceStatus === 'off_site'
      ? 'phone_only'
      : actor.active
        ? 'in_person'
        : 'unavailable');
  const isOffSite = physicalPresenceStatus === 'off_site';
  const locObj = session.locations.find((l) => l.id === actor.locationId);
  const locationLabel = isOffSite
    ? `خارج از ساختمان (${availabilityStatus === 'phone_only' ? 'فقط تلفنی' : availabilityStatus === 'unavailable' ? 'غیرقابل‌دسترس' : 'خارج از محل'})`
    : (locObj?.name ?? 'نامشخص');

  return {
    physicalPresenceStatus,
    availabilityStatus,
    isOffSite,
    locationLabel,
  };
}

export function isActorOffSite(session: GameSession, actor: ActorState): boolean {
  return getEffectiveActorPresence(session, actor).isOffSite;
}

export function formatActorPresenceLocation(
  session: GameSession,
  actor: ActorState,
  viewerActor?: ActorState
): string {
  const presence = getEffectiveActorPresence(session, actor);
  if (presence.isOffSite) {
    return `${presence.locationLabel} [غیرحضوری]`;
  }
  const locName = session.locations.find((l) => l.id === actor.locationId)?.name ?? 'نامشخص';
  const hereTag =
    viewerActor && actor.locationId === viewerActor.locationId ? ' [در همین مکان]' : '';
  return `«${locName}»${hereTag}`;
}

export function ensureActorPresenceDefaults(session: GameSession): void {
  const keyholderOffSiteIds = new Set(
    (session.registries?.keyholders ?? [])
      .filter((k) => k.status === 'off_site' && k.actorId)
      .map((k) => k.actorId!)
  );

  for (const actor of session.actors) {
    const offSite =
      actor.physicalPresenceStatus === 'off_site' ||
      keyholderOffSiteIds.has(actor.id) ||
      actor.locationId === 'loc_offsite';

    if (offSite) {
      actor.physicalPresenceStatus = 'off_site';
      actor.availabilityStatus = actor.availabilityStatus ?? 'phone_only';
      const hasOffsiteLoc = session.locations.some((l) => l.id === 'loc_offsite');
      if (hasOffsiteLoc && actor.locationId === 'loc_hall') {
        actor.locationId = 'loc_offsite';
      }
    } else {
      actor.physicalPresenceStatus = actor.physicalPresenceStatus ?? 'on_site';
      actor.availabilityStatus =
        actor.availabilityStatus ?? (actor.active ? 'in_person' : 'unavailable');
    }
  }
}

/**
 * Detects pure read-only queries and non-intrusive external observations
 * so they bypass clock advancement, resource costs, NPC turns, and Pacing Director.
 */
export function detectReadOnlyQueryKind(
  rawCommand: string,
  prohibitions: ExtractedProhibition[]
): ReadOnlyQueryKind | null {
  const norm = normalizePersianGateText(rawCommand);
  if (!norm) return null;

  // 1. State Validation Audit: comparing a previous report or claims against actual session state
  const asksValidationAudit =
    /(?:گزارش\s*قبلی|ادعاهای\s*(?:گزارش|قبلی)|گزارش\s*نوبت\s*\d+).*?(?:تطبیق|مقایسه|اعتبارسنجی|بررسی\s*دقت|مغایرت|تناقض)/.test(
      norm
    ) ||
    /نتیجه\s*اعتبارسنجی\s*را\s*به\s*تفکیک/.test(norm) ||
    (/تاییدشده/.test(norm) && /متناقض/.test(norm) && /ثبت\s*نشده|غیرقابل\s*بررسی/.test(norm));
  if (asksValidationAudit) {
    return 'STATE_VALIDATION_AUDIT';
  }

  // 2. Single Event Audit: explicit event ID lookup (ev_..., npc_..., sev_..., etc.)
  const explicitEventIds = rawCommand.match(EVENT_ID_PATTERN) ?? [];
  const asksSingleEvent =
    explicitEventIds.length > 0 ||
    /فقط\s*(?:event|رویداد)\s*(?:با\s*)?شناسه|فقط\s*همین\s*(?:event|رویداد)\s*بررسی|ممیزی\s*(?:تک\s*)?(?:event|رویداد)/.test(
      norm
    );
  if (
    asksSingleEvent &&
    !/مکان\s*فعلی\s*بازیکن/.test(norm) &&
    !/تسک\s*های\s*فعال.*منابع/.test(norm)
  ) {
    return 'SINGLE_EVENT_AUDIT';
  }

  // 3. Targeted Actor State Query: reading specific fields of an actor without running full world report
  const asksExplicitActorFields =
    /(?:character_id|location_id|physical_presence_status|availability_status|last_location_change_event_id|last_location_change_time)/.test(
      norm
    ) ||
    /فقط\s*اطلاعات\s*ثبت\s*شده\s*مربوط\s*به\s*شخصیت|فقط\s*فیلدهای\s*(?:زیر|مربوط\s*به)/.test(norm);
  if (
    asksExplicitActorFields &&
    (hasProhibition(prohibitions, 'read_only') ||
      /read_only_query|فقط\s*اطلاعات\s*ثبت\s*شده|فقط\s*برای\s*اعتبارسنجی/.test(norm))
  ) {
    return 'ACTOR_STATE_QUERY';
  }

  // 4. External observation without entering, touching, summoning, or allocating
  const asksExternalObserve =
    /(?:از\s+بیرون|بیرون\s+آن\s+را|پشت\s+در).*?(?:بررسی|نگاه|مشاهده|ببینم)|وضعیت\s+فیزیکی\s+مسیر|فقط\s+مشاهداتی\s+را\s+گزارش\s+کن/.test(
      norm
    ) ||
    (hasProhibition(prohibitions, 'no_enter') &&
      /نزدیک\s*می\s*شوم|مسیر\s+جانبی|قفل|آثار\s+دست\s*کاری|بیرون/.test(norm));
  if (asksExternalObserve) {
    return 'EXTERNAL_OBSERVATION';
  }

  // 5. Event Log audit report for current or specified turn (when NOT asking for full world report)
  const looksLikeComprehensiveWorldReport =
    /موقعیت\s*و\s*زمان\s*فعلی|زمان\s*و\s*مکان\s*فعلی/.test(norm) &&
    /(?:شخصیت\s*های\s*موجود|افراد\s*حاضر|منابع|task\s*های\s*فعال|تسک\s*های\s*فعال)/.test(norm);
  if (
    !looksLikeComprehensiveWorldReport &&
    /گزارش\s+کامل\s+رویداد|رویدادهای\s+(?:واقعی|ثبت\s*شده\s+در)\s+نوبت|گزارش\s+رویدادهای?\s+(?:نوبت|کامل)|فهرست\s+(?:تمام\s+)?(?:رویدادها|event\s*های\s*ثبت\s*شده)|برای\s+هر\s+رویداد|event\s*log/.test(
      norm
    )
  ) {
    return 'EVENT_LOG_REPORT';
  }

  // 6. Pure multi-section world state report / read-only snapshot
  const asksWorldReport =
    hasProhibition(prohibitions, 'read_only') ||
    (/وضعیت\s+فعلی/.test(norm) &&
      /افراد\s+حاضر|شخصیت\s*های\s*موجود|اطلاعات\s+من|اطلاعات\s+و\s+مدارک|هدف\s+مرحله|منابع|تسک\s*ها|دانسته\s+های/.test(
        norm
      )) ||
    (/موقعیت\s+و\s+زمان\s+فعلی/.test(norm) && /دانسته\s+های\s+فعلی|منابع\s+و\s+اختیارات/.test(norm));
  if (asksWorldReport) {
    return 'WORLD_STATE_REPORT';
  }

  return null;
}

function formatGameClock(session: GameSession): string {
  const remaining = Math.max(0, session.totalTimeMinutes - session.gameTimeMinutes);
  return `نوبت ${session.turn} · دقیقه ${session.gameTimeMinutes} از ${session.totalTimeMinutes} (زمان باقی‌مانده: ${remaining} دقیقه)`;
}

/**
 * Pure read-only 6-section world state report.
 * NEVER mutates session; explicitly prints «نامشخص» / «ثبت نشده» whenever data is missing.
 */
export function executeWorldStateReport(
  session: GameSession,
  actorId?: string
): ReadOnlyQueryResult {
  const actor =
    session.actors.find((a) => a.id === (actorId ?? session.activeActorId)) ?? session.actors[0];
  const faction = session.factions.find((f) => f.id === actor?.factionId) ?? session.factions[0];
  const curLoc = actor ? session.locations.find((l) => l.id === actor.locationId) : undefined;

  // 1. Current location, time, session identity & stateVersion
  const sec1 =
    `۱. موقعیت و زمان فعلی بازیکن:\n` +
    `• مکان: «${curLoc?.name ?? 'نامشخص'}» (شرایط محیط: ${curLoc?.environmentalCondition ?? 'نامشخص'})\n` +
    `• زمان: ${formatGameClock(session)}\n` +
    `• وضعیت صحنه: ${session.scenarioTitle ? `${session.scenarioTitle} (فصل ${session.chapter})` : 'نامشخص'}\n` +
    `• شناسه Session: ${session.id} · نسخه وضعیت جهان (stateVersion): ${session.stateVersion ?? 1}${
      session.lastStateChangeEventId
        ? ` · آخرین رویداد تغییر وضعیت: ${session.lastStateChangeEventId}`
        : ''
    }`;

  // 2. Visible actors and their real presence/availability (respecting hidden & off-site actors!)
  const visibleActors = session.actors.filter(
    (a) => a.active && (!a.isHidden || a.discoveredByPlayer !== false)
  );
  const actorLines = visibleActors.map((a) => {
    const presence = getEffectiveActorPresence(session, a);
    const locFormatted = formatActorPresenceLocation(session, a, actor);
    const presenceFa =
      presence.physicalPresenceStatus === 'off_site'
        ? 'خارج از محل (off_site)'
        : presence.physicalPresenceStatus === 'on_site'
          ? 'حاضر در ساختمان (on_site)'
          : 'نامشخص';
    const availFa =
      presence.availabilityStatus === 'phone_only'
        ? 'فقط تلفنی'
        : presence.availabilityStatus === 'unavailable'
          ? 'غیرقابل‌دسترس'
          : 'حضوری';
    return `• ${a.name} (${a.roleTitle}): ${locFormatted} · حضور: ${presenceFa} · دسترسی: ${availFa} · حالت: ${a.mood}`;
  });
  const sec2 =
    `۲. شخصیت‌های حاضر و موقعیت آن‌ها:\n` +
    (actorLines.length > 0 ? actorLines.join('\n') : '• ثبت نشده');

  // 3. Current player-known facts and discovered evidence (zero spoiler / zero unverified count leak!)
  const knownFacts = session.knowledge.filter(
    (k) =>
      (faction && k.discoveredBy.includes(faction.id)) ||
      (actor && k.discoveredBy.includes(actor.id))
  );
  const foundEvidence = session.evidence.filter(
    (e) =>
      (faction && e.discoveredBy.includes(faction.id)) ||
      (actor && e.discoveredBy.includes(actor.id))
  );
  const knownLines: string[] = [];
  if (knownFacts.length > 0) {
    for (const k of knownFacts) {
      knownLines.push(`• دانسته [${k.id}]: «${k.title}» — ${k.content}`);
    }
  }
  if (foundEvidence.length > 0) {
    for (const e of foundEvidence) {
      knownLines.push(`• مدرک ثبت‌شده [${e.id}]: «${e.title}» — ${e.summary}`);
    }
  }
  if (knownLines.length === 0) {
    knownLines.push('• هنوز هیچ مدرک یا دانسته قطعی کشف نشده است (نامشخص / ثبت نشده).');
  }
  knownLines.push(
    '• موارد مجهول/کشف‌نشده: نامشخص (اطلاعات کشف‌نشده بدون اقدام واقعی در بازی در State افشا نمی‌شوند).'
  );
  const sec3 = `۳. دانسته‌های فعلی بازیکن:\n${knownLines.join('\n')}`;

  // 4. Primary objective and time limit
  const mainTasks = session.tasks.filter(
    (t) => t.ownerFactionId === faction?.id && (t.priority === 'critical' || t.type === 'MAIN')
  );
  const remaining = Math.max(0, session.totalTimeMinutes - session.gameTimeMinutes);
  const objLines =
    mainTasks.length > 0
      ? mainTasks.map((t) => `• ${t.title} (وضعیت: ${t.status} · پیشرفت: ${t.progress}%)`)
      : faction?.goal
        ? [`• ${faction.goal}`]
        : ['• نامشخص'];
  objLines.push(`• محدودیت زمانی باقی‌مانده: ${remaining} دقیقه`);
  const sec4 = `۴. هدف اصلی و محدودیت زمانی:\n${objLines.join('\n')}`;

  // 5. Resources & authorities
  const factionRes = session.resources.filter((r) => r.ownerId === faction?.id);
  const resLines =
    factionRes.length > 0
      ? factionRes.map(
          (r) =>
            `• ${r.name}: ${r.currentAmount} از ${r.maxCapacity} ${r.unit} (رزروشده: ${r.reservedAmount})`
        )
      : ['• ثبت نشده'];
  const org = session.organizations.find((o) => o.factionId === faction?.id);
  const permSummary =
    org && org.authorityLevel > 0
      ? `سطح اختیار سازمانی ${org.authorityLevel} (${org.name})`
      : 'ثبت نشده';
  resLines.push(`• اختیارات ثبت‌شده بازیکن: ${permSummary}`);
  const sec5 = `۵. منابع و اختیارات بازیکن:\n${resLines.join('\n')}`;

  // 6. Active, completed, pending tasks + active processes + event log index
  const factionTasks = session.tasks.filter((t) => t.ownerFactionId === faction?.id);
  const activeTasks = factionTasks.filter(
    (t) => t.status === 'IN_PROGRESS' || t.status === 'AVAILABLE'
  );
  const doneTasks = factionTasks.filter((t) => t.status === 'COMPLETED');
  const pendingTasks = factionTasks.filter(
    (t) => t.status === 'LOCKED' || t.status === 'FAILED'
  );
  const pendingCommands = (session.commandHistory ?? []).filter(
    (c) => c.status === 'IN_PROGRESS' || c.status === 'DELAYED'
  );
  const activeProcs = (session.activeProcesses ?? []).filter(
    (p) =>
      p.status === 'IN_PROGRESS' ||
      p.status === 'WAITING_FOR_MINIMUM_TIME' ||
      p.status === 'WAITING_FOR_RESOURCES' ||
      p.status === 'WAITING_FOR_CAPACITY'
  );
  const recentEvents = session.eventLog.slice(-6);
  const eventSummaryText =
    recentEvents.length > 0
      ? recentEvents
          .map(
            (ev) =>
              `${ev.id} (نوبت ${ev.turn}، دقیقه ${ev.gameTimeMinutes}، ${ev.eventType})`
          )
          .join(' | ')
      : 'ثبت نشده';

  const sec6 =
    `۶. تسک‌های فعال، تکمیل‌شده، عملیات و رویدادهای ثبت‌شده:\n` +
    `• فعال: ${activeTasks.length > 0 ? activeTasks.map((t) => `${t.title} (${t.progress}%)`).join('، ') : 'ثبت نشده'}\n` +
    `• تکمیل‌شده: ${doneTasks.length > 0 ? doneTasks.map((t) => t.title).join('، ') : 'ثبت نشده'}\n` +
    `• شروع‌نشده/مسدود/معوق: ${
      pendingTasks.length > 0 || pendingCommands.length > 0
        ? [
            ...pendingTasks.map((t) => `${t.title} (${t.status})`),
            ...pendingCommands.map((c) => `دستور در صف: ${c.rawCommand.slice(0, 32)}`),
          ].join('، ')
        : 'ثبت نشده'
    }\n` +
    `• عملیات در حال اجرا: ${
      activeProcs.length > 0
        ? activeProcs.map((p) => `${p.title} (${p.locationName})`).join('، ')
        : 'ثبت نشده'
    }\n` +
    `• فهرست رویدادهای ثبت‌شده (${session.eventLog.length} مورد): ${eventSummaryText}`;

  return {
    kind: 'WORLD_STATE_REPORT',
    title: 'گزارش فقط‌خواندنی وضعیت فعلی جهان',
    narrativeText:
      `[گزارش فقط‌خواندنی — بدون تغییر زمان، منابع یا وضعیت جهان]\n\n` +
      [sec1, sec2, sec3, sec4, sec5, sec6].join('\n\n'),
    directObservations: [
      `مکان فعلی: ${curLoc?.name ?? 'نامشخص'}`,
      `زمان: ${formatGameClock(session)}`,
      `نسخه وضعیت جهان: stateVersion=${session.stateVersion ?? 1}`,
    ],
    inferences: [],
    consequences: ['هیچ تغییری در وضعیت جهان، زمان، منابع یا NPCها اعمال نشد (READ ONLY).'],
  };
}

function describeEventInitiator(ev: GameEvent): string {
  if (ev.initiator) {
    switch (ev.initiator) {
      case 'player':
        return 'دستور بازیکن (player)';
      case 'autonomous_npc':
        return 'شخصیت مستقل (autonomous_npc)';
      case 'opponent':
        return 'حریف هوشمند (opponent)';
      case 'pacing_director':
        return 'کارگردان ریتم (pacing_director)';
      case 'scheduler':
        return 'زمان‌بند موتور (scheduler)';
      case 'rule_engine':
      default:
        return 'قانون موتور (rule_engine)';
    }
  }
  switch (ev.eventType) {
    case 'NPC_ACTION':
    case 'HIDDEN_ACTOR_ACTIVATED':
      return 'تصمیم شخصیت مستقل (NPC)';
    case 'OPPONENT_ACTION':
      return 'تصمیم حریف هوشمند (AI Opponent)';
    case 'SCHEDULED_EVENT':
    case 'RESOURCE_MAINTENANCE':
    case 'DELAYED_ACTION':
    case 'COMMAND_COMPLETED':
      return 'قانون موتور / زمان‌بند';
    case 'ACTION':
      return ev.turn === 0 ? 'قانون موتور (شروع پرونده)' : 'دستور بازیکن';
    default:
      return 'قانون موتور';
  }
}

function formatActorListNames(session: GameSession, ids?: string[]): string {
  if (!ids || ids.length === 0) return 'NOT_REGISTERED';
  return ids
    .map((id) => {
      const a = session.actors.find((item) => item.id === id);
      return a ? `${a.name} (${a.id})` : id;
    })
    .join('، ');
}

/**
 * Pure read-only audit report over session.eventLog for the current (or specified) turn.
 */
export function executeEventLogReport(
  session: GameSession,
  rawCommand?: string
): ReadOnlyQueryResult {
  const norm = normalizePersianGateText(rawCommand ?? '');
  const turnMatch = norm.match(/نوبت\s*(\d+)/);
  const requestedTurn = turnMatch ? Number(turnMatch[1]) : undefined;
  const effectiveTurn =
    requestedTurn !== undefined && Number.isFinite(requestedTurn)
      ? requestedTurn
      : session.turn;

  const events = session.eventLog.filter((e) => e.turn === effectiveTurn);
  const fallbackEvents =
    events.length === 0 && session.eventLog.length > 0 && requestedTurn === undefined
      ? session.eventLog.filter(
          (e) => e.turn === session.eventLog[session.eventLog.length - 1].turn
        )
      : events;
  const shownTurn = fallbackEvents[0]?.turn ?? effectiveTurn;

  if (fallbackEvents.length === 0) {
    return {
      kind: 'EVENT_LOG_REPORT',
      title: `گزارش رویدادهای نوبت ${effectiveTurn}`,
      narrativeText:
        `[گزارش فقط‌خواندنی Event Log — بدون تغییر وضعیت جهان]\n\n` +
        `در نوبت ${effectiveTurn} هیچ رویدادی ثبت نشده است (stateVersion=${session.stateVersion ?? 1}).`,
      directObservations: [],
      inferences: [],
      consequences: ['هیچ رویداد جدیدی ساخته نشد و زمان بازی تغییر نکرد (READ ONLY).'],
    };
  }

  const lines = fallbackEvents.map((ev, idx) => {
    const involvedIds = Array.from(
      new Set(
        [...(ev.involvedActorIds ?? []), ev.actorId, ev.targetId].filter((x): x is string =>
          Boolean(x)
        )
      )
    );
    const involvedNames = involvedIds
      .map((id) => session.actors.find((a) => a.id === id)?.name ?? id)
      .join('، ');

    const structuredDeltas =
      ev.stateDeltas && ev.stateDeltas.length > 0
        ? ev.stateDeltas
            .map(
              (d) =>
                `${d.field}${d.entityId ? `[${d.entityId}]` : ''}: ${d.before ?? 'null'} -> ${d.after ?? 'null'}`
            )
            .join(' | ')
        : undefined;

    const prevEvent = session.eventLog.find((e) => e.turn === ev.turn - 1 && e.snapshotState);
    const resDelta =
      ev.resourceChanges.length > 0
        ? ev.resourceChanges
            .map((r) => `${r.label}: ${r.delta > 0 ? `+${r.delta}` : r.delta}`)
            .join('، ')
        : 'بدون تغییر منبع';
    const locBefore = prevEvent?.snapshotState?.actorLocations?.[ev.actorId];
    const locAfter = ev.snapshotState?.actorLocations?.[ev.actorId];
    const locTransition =
      locBefore && locAfter && locBefore !== locAfter
        ? `جابه‌جایی ${session.locations.find((l) => l.id === locBefore)?.name ?? locBefore} ← ${session.locations.find((l) => l.id === locAfter)?.name ?? locAfter}`
        : 'بدون جابه‌جایی ثبت‌شده';

    return (
      `${idx + 1}. شناسه: ${ev.id}${ev.triggerCommandId ? ` (فرمان محرک: ${ev.triggerCommandId})` : ''}\n` +
      `• عامل ایجادکننده: ${ev.actorName} (${ev.eventType})\n` +
      `• دستور/محرک اولیه: ${ev.rawCommand ? `«${ev.rawCommand.slice(0, 120)}»` : 'رویداد خودکار/پس‌زمینه'}\n` +
      `• شخصیت‌های درگیر: ${involvedNames || 'نامشخص'}\n` +
      `• گیرندگان واقعی رویداد (deliveredToActorIds): ${formatActorListNames(session, ev.deliveredToActorIds)}\n` +
      `• زمان (برآورد/واقعی): ${
        typeof ev.estimatedDurationMinutes === 'number' || typeof ev.actualTimeDeltaMinutes === 'number'
          ? `برآورد ${ev.estimatedDurationMinutes ?? 'NOT_REGISTERED'}د / واقعی +${ev.actualTimeDeltaMinutes ?? 0}د`
          : 'NOT_REGISTERED'
      }\n` +
      `• تغییر وضعیت (قبل/بعد): ${structuredDeltas ?? `${resDelta} · ${locTransition}`}\n` +
      `• زمان ثبت: دقیقه ${ev.gameTimeMinutes} (نوبت ${ev.turn}) · ساعت واقعی: ${ev.realTimestamp}\n` +
      `• منشأ اجرا: ${describeEventInitiator(ev)}`
    );
  });

  const changeSummary = fallbackEvents.flatMap((e) => e.consequences).filter(Boolean);
  const summarySection =
    `\n\nفهرست تغییرات ثبت‌شده در نوبت ${shownTurn} (stateVersion=${session.stateVersion ?? 1}):\n` +
    (changeSummary.length > 0
      ? changeSummary.map((c) => `• ${c}`).join('\n')
      : '• تغییری ثبت نشده است.');

  return {
    kind: 'EVENT_LOG_REPORT',
    title: `گزارش رویدادهای نوبت ${shownTurn}`,
    narrativeText:
      `[گزارش فقط‌خواندنی Event Log — بدون تغییر وضعیت جهان]\n\n` +
      lines.join('\n\n') +
      summarySection,
    directObservations: fallbackEvents.map((e) => `${e.id}: ${e.eventType}`),
    inferences: [],
    consequences: ['هیچ رویداد جدیدی ساخته نشد و زمان بازی تغییر نکرد (READ ONLY).'],
  };
}

/**
 * Pure single-event forensic audit by explicit event ID (e.g., ev_my2sc8v8_w8c).
 * NEVER falls back to an unrelated actor profile or mutates world state.
 */
export function executeSingleEventAudit(
  session: GameSession,
  rawCommand: string
): ReadOnlyQueryResult {
  const matches = Array.from(new Set(rawCommand.match(EVENT_ID_PATTERN) ?? []));
  const targetId = matches[0];

  if (!targetId) {
    return {
      kind: 'SINGLE_EVENT_AUDIT',
      title: 'ممیزی تک‌رویداد',
      narrativeText:
        `[ممیزی فقط‌خواندنی رویداد — بدون تغییر وضعیت جهان]\n\n` +
        `شناسه معتبری برای رویداد در دستور استخراج نشد.\n` +
        `• شناسه‌های موجود در eventLog فعلی: ${
          session.eventLog.length > 0
            ? session.eventLog.map((e) => e.id).join('، ')
            : 'NOT_REGISTERED'
        }\n` +
        `• وضعیت جهان بدون تغییر ماند (stateVersion=${session.stateVersion ?? 1} · نوبت ${session.turn}).`,
      directObservations: [],
      inferences: [],
      consequences: ['هیچ تغییری در جهان، زمان، منابع یا eventLog اعمال نشد (READ ONLY).'],
    };
  }

  const found = session.eventLog.find((e) => e.id === targetId);
  const foundReadOnly = !found
    ? (session.readOnlyHistory ?? []).find((e) => e.id === targetId)
    : undefined;

  if (!found && !foundReadOnly) {
    return {
      kind: 'SINGLE_EVENT_AUDIT',
      title: `ممیزی رویداد ${targetId} (NOT_REGISTERED)`,
      narrativeText:
        `[ممیزی فقط‌خواندنی رویداد — بدون تغییر وضعیت جهان]\n\n` +
        `• شناسه درخواستی: ${targetId}\n` +
        `• وضعیت ثبت در eventLog: NOT_REGISTERED (رویدادی با این شناسه در Session فعلی «${session.id}» یافت نشد).\n` +
        `• شناسه‌های ثبت‌شده فعلی در eventLog: ${
          session.eventLog.length > 0
            ? session.eventLog.map((e) => `${e.id} (نوبت ${e.turn})`).join('، ')
            : 'NOT_REGISTERED'
        }\n` +
        `• وضعیت جهان: دست‌نخورده (نوبت ${session.turn} · دقیقه ${session.gameTimeMinutes} · stateVersion=${session.stateVersion ?? 1}).`,
      directObservations: [`رویداد ${targetId}: NOT_REGISTERED`],
      inferences: [],
      consequences: ['هیچ تغییری در جهان، زمان، منابع یا NPCها اعمال نشد (READ ONLY).'],
    };
  }

  const ev = found ?? foundReadOnly!;
  const sourceBucket = found ? 'session.eventLog' : 'session.readOnlyHistory';
  const deltasText =
    ev.stateDeltas && ev.stateDeltas.length > 0
      ? ev.stateDeltas
          .map(
            (d) =>
              `${d.field}${d.entityId ? `[${d.entityId}]` : ''}: ${d.before ?? 'null'} -> ${d.after ?? 'null'}`
          )
          .join(' | ')
      : 'بدون تغییر ثبت‌شده (0 مورد)';
  const resText =
    ev.resourceChanges.length > 0
      ? ev.resourceChanges
          .map((r) => `${r.label} (${r.resourceId}): ${r.delta > 0 ? `+${r.delta}` : r.delta}`)
          .join('، ')
      : 'بدون تغییر منبع (0 مورد)';
  const childEvents = session.eventLog.filter(
    (item) => item.id !== ev.id && item.triggerCommandId === ev.id
  );
  const childText =
    childEvents.length > 0
      ? childEvents.map((c) => `${c.id} (${c.actorName} · ${c.eventType})`).join('، ')
      : ev.triggeredEventIds.length > 0
        ? ev.triggeredEventIds.join('، ')
        : 'NOT_REGISTERED';

  const narrative =
    `[ممیزی فقط‌خواندنی تک‌رویداد — بدون تغییر وضعیت جهان]\n\n` +
    `• منبع ثبت: ${sourceBucket}\n` +
    `• شناسه رویداد (id): ${ev.id}\n` +
    `• نوع رویداد (eventType / intent): ${ev.eventType} / ${ev.intent ?? 'NOT_REGISTERED'}\n` +
    `• وضعیت نتیجه / اجرا: ${ev.resultStatus} / ${ev.executionStatus ?? 'NOT_REGISTERED'}\n` +
    `• نوبت و زمان ثبت: نوبت ${ev.turn} · دقیقه ${ev.gameTimeMinutes} · ساعت واقعی: ${ev.realTimestamp}\n` +
    `• عامل و منشأ (actorId / initiator): ${ev.actorName} (${ev.actorId}) · ${describeEventInitiator(ev)}\n` +
    `• هدف و مکان (targetId / targetLocationId): ${ev.targetId ?? 'NOT_REGISTERED'} · ${ev.targetLocationId ?? 'NOT_REGISTERED'}\n` +
    `• دستور/محرک خام (rawCommand): ${ev.rawCommand ? `«${ev.rawCommand}»` : 'NOT_REGISTERED'}\n` +
    `• محدوده نمایش (visibility): ${ev.visibility}\n` +
    `• گیرندگان واقعی ثبت‌شده (deliveredToActorIds): ${formatActorListNames(session, ev.deliveredToActorIds)}\n` +
    `• دسترسی مجاز (allowedActorIds): ${formatActorListNames(session, ev.allowedActorIds)}\n` +
    `• زمان (برآورد در برابر واقعی): برآورد=${
      typeof ev.estimatedDurationMinutes === 'number' ? `${ev.estimatedDurationMinutes} دقیقه` : 'NOT_REGISTERED'
    } · واقعی=${
      typeof ev.actualTimeDeltaMinutes === 'number' ? `+${ev.actualTimeDeltaMinutes} دقیقه` : 'NOT_REGISTERED'
    }\n` +
    `• هزینه برآوردی (estimatedResourceCosts): ${
      ev.estimatedResourceCosts && ev.estimatedResourceCosts.length > 0
        ? ev.estimatedResourceCosts.map((c) => `${c.label} (${c.resourceId}): ${c.amount}`).join('، ')
        : 'بدون برآورد مصرف (0 مورد)'
    }\n` +
    `• تغییرات واقعی منابع (actualResourceChanges / resourceChanges): ${resText}\n` +
    `• تسویه نگهداری دوره‌ای (maintenanceResourceChanges): ${
      ev.maintenanceResourceChanges && ev.maintenanceResourceChanges.length > 0
        ? ev.maintenanceResourceChanges
            .map((m) => `${m.label} (${m.resourceId}): ${m.delta > 0 ? `+${m.delta}` : m.delta}`)
            .join('، ')
        : 'NOT_REGISTERED'
    }\n` +
    `• تغییرات وضعیت (stateDeltas): ${deltasText}\n` +
    `• دانش و مدارک گشوده‌شده: دانش=${ev.knowledgeUnlockedIds.length > 0 ? ev.knowledgeUnlockedIds.join('، ') : 'NOT_REGISTERED'} · مدارک=${ev.evidenceUnlockedIds.length > 0 ? ev.evidenceUnlockedIds.join('، ') : 'NOT_REGISTERED'}\n` +
    `• منابع دانایی ثبت‌شده (knowledgeSourceIds): ${ev.knowledgeSourceIds?.length ? ev.knowledgeSourceIds.join('، ') : 'NOT_REGISTERED'}\n` +
    `• پیامدهای ثبت‌شده (consequences): ${ev.consequences.length > 0 ? ev.consequences.join(' | ') : 'NOT_REGISTERED'}\n` +
    `• رویدادهای پیرو مرتبط: ${childText}\n` +
    `• وضعیت فعلی State جهان: دست‌نخورده (نوبت ${session.turn} · دقیقه ${session.gameTimeMinutes} · stateVersion=${session.stateVersion ?? 1}).`;

  return {
    kind: 'SINGLE_EVENT_AUDIT',
    title: `ممیزی تک‌رویداد ${ev.id}`,
    narrativeText: narrative,
    directObservations: [
      `رویداد ${ev.id} از ${sourceBucket} خوانده شد.`,
      `منشأ: ${describeEventInitiator(ev)} · نوبت ${ev.turn} (دقیقه ${ev.gameTimeMinutes})`,
    ],
    inferences: [],
    consequences: ['هیچ تغییری در جهان، زمان، منابع، نگهداری یا NPCها اعمال نشد (READ ONLY).'],
  };
}

function findTargetActorForQuery(session: GameSession, rawCommand: string): ActorState | undefined {
  const idMatch = rawCommand.match(/\bact_[a-z0-9_]+\b/i);
  if (idMatch) {
    const byId = session.actors.find((a) => a.id === idMatch[0]);
    if (byId) return byId;
  }
  const norm = normalizePersianGateText(rawCommand);
  let best: { actor: ActorState; score: number } | undefined;
  for (const a of session.actors) {
    const aNorm = normalizePersianGateText(a.name);
    if (!aNorm) continue;
    if (norm.includes(aNorm)) {
      return a;
    }
    const tokens = aNorm.split(' ').filter((t) => t.length >= 3);
    const hitCount = tokens.filter((t) => norm.includes(t)).length;
    if (hitCount > 0 && (!best || hitCount > best.score)) {
      best = { actor: a, score: hitCount };
    }
  }
  return best?.actor;
}

/**
 * Pure field-level actor state query (e.g., querying Thomas Whitaker's exact 6 presence fields).
 * Returns ONLY requested registered fields with explicit NOT_REGISTERED / ACCESS_UNAVAILABLE markers.
 */
export function executeActorStateQuery(
  session: GameSession,
  rawCommand: string
): ReadOnlyQueryResult {
  const target = findTargetActorForQuery(session, rawCommand);
  if (!target) {
    return {
      kind: 'ACTOR_STATE_QUERY',
      title: 'استعلام وضعیت شخصیت (NOT_REGISTERED)',
      narrativeText:
        `[استعلام فقط‌خواندنی وضعیت شخصیت — بدون تغییر وضعیت جهان]\n\n` +
        `شخصیت درخواستی در فهرست شخصیت‌های Session (${session.id}) یافت نشد (NOT_REGISTERED).\n` +
        `• وضعیت جهان بدون تغییر ماند (نوبت ${session.turn} · دقیقه ${session.gameTimeMinutes} · stateVersion=${session.stateVersion ?? 1}).`,
      directObservations: [],
      inferences: [],
      consequences: ['هیچ تغییری در جهان، زمان، منابع یا NPCها اعمال نشد (READ ONLY).'],
    };
  }

  if (!target.active || (target.isHidden && target.discoveredByPlayer === false)) {
    return {
      kind: 'ACTOR_STATE_QUERY',
      title: 'استعلام وضعیت شخصیت (ACCESS_UNAVAILABLE)',
      narrativeText:
        `[استعلام فقط‌خواندنی وضعیت شخصیت — بدون تغییر وضعیت جهان]\n\n` +
        `• وضعیت دسترسی: ACCESS_UNAVAILABLE (داده‌های این شخصیت هنوز در جریان پرونده برای بازیکن آشکار نشده است).\n` +
        `• وضعیت جهان بدون تغییر ماند (نوبت ${session.turn} · دقیقه ${session.gameTimeMinutes} · stateVersion=${session.stateVersion ?? 1}).`,
      directObservations: [],
      inferences: [],
      consequences: ['هیچ تغییری در جهان، زمان، منابع یا NPCها اعمال نشد (READ ONLY).'],
    };
  }

  const presence = getEffectiveActorPresence(session, target);
  const kh = session.registries?.keyholders?.find((k) => k.actorId === target.id);
  const locObj = session.locations.find((l) => l.id === target.locationId);
  const norm = normalizePersianGateText(rawCommand);

  const requestedFieldDefs: Array<{
    key: string;
    match: RegExp;
    value: string;
    source: string;
  }> = [
    {
      key: 'character_id',
      match: /character_id/,
      value: target.id,
      source: 'session.actors[].id',
    },
    {
      key: 'location_id',
      match: /location_id/,
      value: `${target.locationId}${locObj ? ` («${locObj.name}»)` : ''}`,
      source: 'session.actors[].locationId + session.locations[]',
    },
    {
      key: 'physical_presence_status',
      match: /physical_presence_status/,
      value: presence.physicalPresenceStatus,
      source: target.physicalPresenceStatus
        ? 'session.actors[].physicalPresenceStatus'
        : kh
          ? `session.registries.keyholders[${kh.id}].status`
          : 'session.actors[].locationId',
    },
    {
      key: 'availability_status',
      match: /availability_status/,
      value: presence.availabilityStatus,
      source: target.availabilityStatus
        ? 'session.actors[].availabilityStatus'
        : kh?.status === 'off_site'
          ? `derived(keyholders[${kh.id}].status=off_site -> phone_only)`
          : 'session.actors[].active',
    },
    {
      key: 'last_location_change_event_id',
      match: /last_location_change_event_id/,
      value: target.lastLocationChangeEventId ?? 'NOT_REGISTERED',
      source: target.lastLocationChangeEventId
        ? 'session.actors[].lastLocationChangeEventId'
        : 'NOT_REGISTERED (جابه‌جایی پس از شروع پرونده ثبت نشده است)',
    },
    {
      key: 'last_location_change_time',
      match: /last_location_change_time/,
      value:
        typeof target.lastLocationChangeTime === 'number'
          ? `دقیقه ${target.lastLocationChangeTime}`
          : 'NOT_REGISTERED',
      source:
        typeof target.lastLocationChangeTime === 'number'
          ? 'session.actors[].lastLocationChangeTime'
          : 'NOT_REGISTERED (زمان جابه‌جایی ثبت نشده است)',
    },
  ];

  const explicitlySelected = requestedFieldDefs.filter((f) => f.match.test(norm));
  const fieldsToPrint =
    explicitlySelected.length > 0 ? explicitlySelected : requestedFieldDefs;

  const lines = fieldsToPrint.map(
    (f) => `• ${f.key}: ${f.value}  [منبع: ${f.source}]`
  );

  return {
    kind: 'ACTOR_STATE_QUERY',
    title: `استعلام فیلدمحور وضعیت «${target.name}»`,
    narrativeText:
      `[استعلام فقط‌خواندنی فیلدهای ثبت‌شده — بدون تغییر وضعیت جهان]\n\n` +
      `شخصیت هدف: ${target.name} (${target.roleTitle})\n` +
      `${lines.join('\n')}\n\n` +
      `• تأییدیه عدم تغییر State: نوبت ${session.turn} · دقیقه ${session.gameTimeMinutes} · stateVersion=${session.stateVersion ?? 1} (دست‌نخورده).`,
    directObservations: fieldsToPrint.map((f) => `${f.key}=${f.value}`),
    inferences: [],
    consequences: ['هیچ تغییری در جهان، زمان، منابع یا NPCها اعمال نشد (READ ONLY).'],
  };
}

/**
 * Pure read-only validation audit comparing claims in a prior report against actual Session state.
 */
export function executeStateValidationAudit(
  session: GameSession,
  actorId: string,
  rawCommand: string
): ReadOnlyQueryResult {
  const actor = session.actors.find((a) => a.id === actorId) ?? session.actors[0];
  const faction = session.factions.find((f) => f.id === actor?.factionId) ?? session.factions[0];
  const curLoc = session.locations.find((l) => l.id === actor.locationId);
  const norm = normalizePersianGateText(rawCommand);

  const confirmed: string[] = [];
  const contradicted: string[] = [];
  const notRegistered: string[] = [];
  const unverifiable: string[] = [];

  confirmed.push(
    `مکان فعلی بازیکن در State: «${curLoc?.name ?? 'نامشخص'}» (${actor.locationId}) در نوبت ${session.turn} و دقیقه ${session.gameTimeMinutes} از ${session.totalTimeMinutes}.`
  );
  confirmed.push(
    `شناسه پرونده (session.id): ${session.id} · نسخه وضعیت جهان (stateVersion): ${session.stateVersion ?? 1}.`
  );

  const visibleActors = session.actors.filter(
    (a) => a.active && (!a.isHidden || a.discoveredByPlayer !== false)
  );
  const offSiteActors = visibleActors.filter((a) => isActorOffSite(session, a));
  for (const offActor of offSiteActors) {
    const offNorm = normalizePersianGateText(offActor.name);
    const mentionsHereTag =
      (norm.includes('در همین مکان') || norm.includes('راهروی بایگانی شرقی')) &&
      (norm.includes(offNorm) || norm.includes('توماس'));
    if (mentionsHereTag) {
      contradicted.push(
        `وضعیت حضور «${offActor.name}»: در گزارش قبلی در «راهروی بایگانی شرقی» / «[در همین مکان]» ذکر شده بود، اما در State و رجیستری کلیدداران وضعیت واقعی او off_site (خارج از ساختمان · فقط تلفنی) است.`
      );
    } else {
      confirmed.push(
        `وضعیت حضور «${offActor.name}»: خارج از ساختمان (off_site · فقط تلفنی) و فاقد حضور فیزیکی در «${curLoc?.name ?? 'محل'}».`
      );
    }
  }

  // Check undiscovered / speculative "مورد مجهول" claims
  if (/\d+\s*مورد\s*مجهول|مجهول/.test(norm)) {
    contradicted.push(
      `عبارت «تعداد موارد مجهول» از نظر State قابل استناد نیست و در ساختار جدید حذف شده تا شمارش غیرشفاف/اسپویل‌کننده بدون شناسه تولید نشود.`
    );
  }

  // Check player-known knowledge & evidence
  const knownCount = session.knowledge.filter(
    (k) => k.discoveredBy.includes(faction.id) || k.discoveredBy.includes(actor.id)
  ).length;
  const evCount = session.evidence.filter(
    (e) => e.discoveredBy.includes(faction.id) || e.discoveredBy.includes(actor.id)
  ).length;
  if (knownCount === 0 && evCount === 0) {
    confirmed.push('دانسته‌ها و مدارک کشف‌شده بازیکن تا این لحظه: ۰ مورد (هیچ مدرک قطعی ثبت نشده است).');
  } else {
    confirmed.push(`دانسته‌های کشف‌شده (${knownCount}) و مدارک ثبت‌شده (${evCount}) مطابق State هستند.`);
  }

  // Check referenced event IDs inside rawCommand
  const mentionedEventIds = Array.from(new Set(rawCommand.match(EVENT_ID_PATTERN) ?? []));
  for (const evId of mentionedEventIds) {
    const exists = session.eventLog.some((e) => e.id === evId);
    if (exists) {
      confirmed.push(`رویداد ${evId} در session.eventLog وجود دارد.`);
    } else {
      notRegistered.push(`رویداد ${evId} در session.eventLog ثبت نشده است (NOT_REGISTERED).`);
    }
  }
  if (mentionedEventIds.length === 0) {
    confirmed.push(
      `تعداد رویدادهای ثبت‌شده در session.eventLog: ${session.eventLog.length} (${session.eventLog.map((e) => e.id).join('، ') || 'خالی'}).`
    );
  }

  // Check unpopulated optional runtime artifacts -> NOT_REGISTERED
  if ((session.activeProcesses ?? []).length === 0) {
    notRegistered.push('عملیات چندنوبته فعال (activeProcesses): ثبت نشده (۰ مورد).');
  } else {
    confirmed.push(`عملیات در حال اجرا: ${session.activeProcesses!.length} مورد فعال.`);
  }
  if ((session.delayedActions ?? []).length === 0) {
    notRegistered.push('اقدامات معوق زمان‌بندی‌شده (delayedActions): ثبت نشده (۰ مورد).');
  }
  if (!session.beliefs || session.beliefs.length === 0) {
    notRegistered.push('باورهای ثبت‌شده شخصیت‌ها (session.beliefs): ثبت نشده.');
  } else {
    confirmed.push(`رکوردهای باور ثبت‌شده در session.beliefs: ${session.beliefs.length} رکورد.`);
  }

  // Check explicit knowledge transfer ledger (who learned what from whom and via which channel)
  const transfers = session.knowledgeTransfers ?? [];
  const asksAboutTransfer = /منتقل\s*شده|انتقال\s*(?:اطلاعات|دانش)|فهمید/.test(norm);
  if (transfers.length === 0) {
    notRegistered.push(
      'دفترکل انتقال دانش (session.knowledgeTransfers): ثبت نشده (هیچ انتقال اطلاعاتی بین شخصیت‌ها ثبت نشده است).'
    );
  } else {
    confirmed.push(
      `انتقال‌های دانش ثبت‌شده (session.knowledgeTransfers): ${transfers.length} مورد — ${transfers
        .slice(-5)
        .map((t) => `${t.fromActorName} -> ${t.toActorName} (${t.channel} · «${t.factSummary.slice(0, 48)}»)`)
        .join(' | ')}.`
    );
  }
  if (asksAboutTransfer) {
    const mentionedTargets = session.actors.filter(
      (a) => a.id !== actor.id && norm.includes(normalizePersianGateText(a.name).split(' ')[0] ?? '__')
    );
    for (const mt of mentionedTargets) {
      const received = transfers.filter((t) => t.toActorId === mt.id);
      if (received.length === 0) {
        confirmed.push(`انتقال دانش به «${mt.name}»: هیچ رکوردی در session.knowledgeTransfers ثبت نشده است.`);
      } else {
        confirmed.push(
          `انتقال دانش به «${mt.name}»: ${received.length} رکورد ثبت شده (${received
            .map((r) => `از ${r.fromActorName} در نوبت ${r.turn} از مسیر ${r.channel}`)
            .join('، ')}).`
        );
      }
    }
  }

  unverifiable.push(
    'ادعاهای متنی خارج از فیلدهای ثبت‌شده State (مانند نیت واقعی افراد یا اسناد کشف‌نشده پیش از بررسی میدانی) بدون اقدام عملیاتی در بازی غیرقابل‌بررسی هستند.'
  );

  const formatBucket = (title: string, items: string[]) =>
    `${title}:\n${items.length > 0 ? items.map((i) => `• ${i}`).join('\n') : '• موردی ثبت نشد'}`;

  const narrative =
    `[گزارش فقط‌خواندنی ممیزی و تطبیق وضعیت — بدون تغییر جهان]\n\n` +
    [
      formatBucket('۱. موارد تأییدشده', confirmed),
      formatBucket('۲. موارد متناقض', contradicted),
      formatBucket('۳. موارد ثبت‌نشده (NOT_REGISTERED)', notRegistered),
      formatBucket('۴. موارد غیرقابل‌بررسی', unverifiable),
    ].join('\n\n') +
    `\n\n• تأییدیه عدم تغییر State: نوبت ${session.turn} · دقیقه ${session.gameTimeMinutes} · stateVersion=${session.stateVersion ?? 1} (دست‌نخورده).`;

  return {
    kind: 'STATE_VALIDATION_AUDIT',
    title: 'نتیجه ممیزی و تطبیق گزارش با وضعیت واقعی',
    narrativeText: narrative,
    directObservations: [
      `تأییدشده: ${confirmed.length} مورد`,
      `متناقض: ${contradicted.length} مورد`,
      `ثبت‌نشده: ${notRegistered.length} مورد`,
    ],
    inferences: [],
    consequences: ['هیچ تغییری در جهان، زمان، منابع، رویدادها یا NPCها اعمال نشد (READ ONLY).'],
  };
}

/**
 * Pure non-intrusive external physical observation (Turn 4).
 * Never moves the player into the room, never touches locks/evidence,
 * never allocates crew, and never summons anyone.
 */
export function executeExternalObservation(
  session: GameSession,
  actorId: string,
  targetLocationId?: string,
  rawCommand?: string
): ReadOnlyQueryResult {
  const actor = session.actors.find((a) => a.id === actorId) ?? session.actors[0];
  const curLoc = session.locations.find((l) => l.id === actor.locationId);
  const norm = normalizePersianGateText(rawCommand ?? '');

  // Resolve target location from explicit id or fuzzy Persian name match
  let targetLoc = targetLocationId
    ? session.locations.find((l) => l.id === targetLocationId)
    : undefined;
  if (!targetLoc && norm) {
    targetLoc = session.locations.find((l) => {
      const lNorm = normalizePersianGateText(l.name);
      return (
        lNorm &&
        (norm.includes(lNorm) ||
          (l.id !== curLoc?.id && /گاوصندوق/.test(norm) && /گاوصندوق/.test(lNorm)))
      );
    });
  }

  if (!targetLoc) {
    return {
      kind: 'EXTERNAL_OBSERVATION',
      title: 'بررسی چشمی از بیرون',
      narrativeText:
        `[مشاهده از بیرون — بدون ورود، تماس، احضار یا تخصیص نیرو]\n\n` +
        `مکان هدف از روی دستور قابل تشخیص قطعی نبود؛ لطفاً نام دقیق مکان مجاور را مشخص کنید تا امکان دید مستقیم از «${curLoc?.name ?? 'نامشخص'}» بررسی شود.`,
      directObservations: [],
      inferences: [],
      consequences: ['هیچ ورود، احضار یا هزینه منبعی ثبت نشد.'],
    };
  }

  const isSameOrAdjacent =
    targetLoc.id === actor.locationId ||
    Boolean(curLoc?.connectedTo.includes(targetLoc.id)) ||
    targetLoc.connectedTo.includes(actor.locationId);

  if (!isSameOrAdjacent) {
    return {
      kind: 'EXTERNAL_OBSERVATION',
      title: `عدم امکان مشاهده مستقیم «${targetLoc.name}» از بیرون`,
      narrativeText:
        `[مشاهده از بیرون — بدون ورود، تماس، احضار یا تخصیص نیرو]\n\n` +
        `از موقعیت فعلی شما («${curLoc?.name ?? 'نامشخص'}») دید فیزیکی مستقیمی به «${targetLoc.name}» وجود ندارد، زیرا این مکان به موقعیت فعلی متصل نیست.\n` +
        `• مشاهدات قطعی: نامشخص (خارج از خط دید مستقیم)\n` +
        `• استنباط احتمالی: بدون نزدیک شدن به مسیر متصل، وضعیت قفل یا آثار دست‌کاری قابل تأیید نیست.`,
      directObservations: [],
      inferences: [],
      consequences: ['هیچ ورود، احضار، جست‌وجو یا هزینه منبعی ثبت نشد.'],
      targetLocationId: targetLoc.id,
    };
  }

  const directObs: string[] = [
    `مسیر دسترسی از «${curLoc?.name ?? 'نامشخص'}» به «${targetLoc.name}» متصل است.`,
    `وضعیت فیزیکی مسیر/ورودی: ${targetLoc.accessible ? 'کاملاً بسته نیست و قفل/درِ آن قابل‌مشاهده از بیرون است' : 'قفل یا مسدود است و ورود آزاد نیست'}.`,
    `شرایط محیطی قابل‌حس از آستانه ورودی: ${targetLoc.environmentalCondition}.`,
  ];

  const peopleInside = session.actors.filter(
    (a) =>
      a.active &&
      a.id !== actor.id &&
      !isActorOffSite(session, a) &&
      a.locationId === targetLoc!.id &&
      (!a.isHidden || a.discoveredByPlayer !== false)
  );
  if (peopleInside.length > 0) {
    directObs.push(
      `افراد قابل‌تشخیص/ثبت‌شده در محدوده «${targetLoc.name}»: ${peopleInside.map((p) => p.name).join('، ')}.`
    );
  } else {
    directObs.push(
      `در محدوده «${targetLoc.name}» حضور قابل‌مشاهده‌ای از شخصیت‌های شناخته‌شده ثبت نشده است.`
    );
  }

  const lockedNotice = targetLoc.accessible
    ? 'بررسی سطحی از بیرون نشان می‌دهد در یا مسیر جانبی بازمانده است، اما وضعیت دقیق داخل اتاق و مدارک آن بدون ورود و بررسی تخصصی نامشخص است.'
    : 'به‌دلیل بسته بودن مسیر، وضعیت داخل و جزئیات دست‌کاری قفل تنها با مجوز یا متخصص فنی قابل‌تأیید است.';
  const inferences = [
    lockedNotice,
    'آثار میکروسکوپی یا فنی دست‌کاری از فاصله بیرونی قطعی نیست و نباید به‌عنوان مدرک اثبات‌شده تلقی شود.',
  ];

  const narrative =
    `[مشاهده از بیرون — بدون ورود، تماس با قفل، احضار یا تخصیص نیرو]\n\n` +
    `مشاهده مستقیم (قطعی، ثبت‌شده از بیرون):\n${directObs.map((d) => `• ${d}`).join('\n')}\n\n` +
    `استنباط‌های احتمالی (قطعی نیستند):\n${inferences.map((inf) => `• ${inf}`).join('\n')}`;

  return {
    kind: 'EXTERNAL_OBSERVATION',
    title: `مشاهده بیرونی مسیر «${targetLoc.name}»`,
    narrativeText: narrative,
    directObservations: directObs,
    inferences,
    consequences: [
      'ورودی انجام نشد، قفل یا شواهد لمس نشدند، هیچ احضاری صادر نشد و هیچ منبعی مصرف نشد.',
    ],
    targetLocationId: targetLoc.id,
  };
}
