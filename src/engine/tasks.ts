import { releaseResourceReservation, reserveResource } from './resources';
import type { GameSession, ScheduledEvent, TaskDef } from './types';

export function evaluateTaskDependencies(
  session: GameSession,
  task: TaskDef
): boolean {
  const { taskIds, mode, requiredClueIds, minTurn } = task.dependencies;

  if (minTurn !== undefined && session.turn < minTurn) {
    return false;
  }

  if (requiredClueIds && requiredClueIds.length > 0) {
    const discovered = requiredClueIds.every((cid) =>
      session.evidence.some(
        (e) =>
          e.id === cid &&
          (e.discoveredBy.includes(task.ownerFactionId) ||
            (task.assignedActorId ? e.discoveredBy.includes(task.assignedActorId) : false))
      )
    );
    if (!discovered) return false;
  }

  if (taskIds.length === 0) return true;

  const statuses = taskIds.map((id) => session.tasks.find((t) => t.id === id)?.status);
  if (mode === 'OR') {
    return statuses.some((s) => s === 'COMPLETED');
  }
  // AND or CONDITIONAL defaults to all required prior tasks completed
  return statuses.every((s) => s === 'COMPLETED');
}

function normTaskText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[ي]/g, 'ی')
    .replace(/[ك]/g, 'ک')
    .replace(/[آأإ]/g, 'ا')
    .replace(/[\u200c]/g, ' ')
    .trim();
}

export function evaluateTaskSuccessCriteria(
  session: GameSession,
  task: TaskDef
): { met: boolean; unmetReasons: string[] } {
  const criteria = task.successCriteria;
  if (!criteria) {
    return {
      met: false,
      unmetReasons: ['معیار موفقیت صریح (successCriteria) برای تکمیل خودکار این مأموریت تعریف نشده است.'],
    };
  }
  const hasAnySubstantiveRule = Boolean(
    criteria.allowSimpleCompletion ||
      criteria.requiredEvidenceIds?.length ||
      criteria.requiredKnowledgeIds?.length ||
      criteria.minEvidenceQuality !== undefined ||
      criteria.requiredCompletedProcessIds?.length ||
      criteria.requireTestimonyFromActorIds?.length ||
      criteria.requireApproval
  );
  if (!hasAnySubstantiveRule) {
    return {
      met: false,
      unmetReasons: ['هیچ شرط تکمیل معتبری در successCriteria این مأموریت ثبت نشده است.'],
    };
  }
  const unmetReasons: string[] = [];

  if (criteria.requiredEvidenceIds && criteria.requiredEvidenceIds.length > 0) {
    for (const evId of criteria.requiredEvidenceIds) {
      const ev = session.evidence.find((e) => e.id === evId);
      const found =
        ev &&
        (ev.discoveredBy.includes(task.ownerFactionId) ||
          (task.assignedActorId ? ev.discoveredBy.includes(task.assignedActorId) : false));
      if (!found) {
        unmetReasons.push(`مدرک الزامی «${ev?.title ?? evId}» هنوز کشف نشده است.`);
      } else if (
        criteria.minEvidenceQuality !== undefined &&
        ev.credibility < criteria.minEvidenceQuality
      ) {
        unmetReasons.push(
          `اعتبار مدرک «${ev.title}» (${ev.credibility}%) کمتر از حداقل لازم (${criteria.minEvidenceQuality}%) است.`
        );
      }
    }
  } else if (criteria.minEvidenceQuality !== undefined) {
    const qualified = session.evidence.some(
      (e) =>
        e.credibility >= criteria.minEvidenceQuality! &&
        (e.discoveredBy.includes(task.ownerFactionId) ||
          (task.assignedActorId ? e.discoveredBy.includes(task.assignedActorId) : false))
    );
    if (!qualified) {
      unmetReasons.push(
        `حداقل یک مدرک با کیفیت ${criteria.minEvidenceQuality}% یا بالاتر برای تکمیل این مأموریت لازم است.`
      );
    }
  }

  if (criteria.requiredKnowledgeIds && criteria.requiredKnowledgeIds.length > 0) {
    for (const knId of criteria.requiredKnowledgeIds) {
      const kn = session.knowledge.find((k) => k.id === knId);
      const known =
        kn &&
        (kn.discoveredBy.includes(task.ownerFactionId) ||
          (task.assignedActorId ? kn.discoveredBy.includes(task.assignedActorId) : false));
      if (!known) {
        unmetReasons.push(`دانایی کلیدی «${kn?.title ?? knId}» هنوز به دست نیامده است.`);
      }
    }
  }

  if (criteria.requiredCompletedProcessIds && criteria.requiredCompletedProcessIds.length > 0) {
    for (const pid of criteria.requiredCompletedProcessIds) {
      const proc = session.activeProcesses?.find((p) => p.id === pid);
      if (!proc || proc.status !== 'COMPLETED') {
        unmetReasons.push(`فرآیند الزامی «${proc?.title ?? pid}» هنوز به اتمام نرسیده است.`);
      }
    }
  }

  if (criteria.requireTestimonyFromActorIds && criteria.requireTestimonyFromActorIds.length > 0) {
    const requiredKeywords = (
      criteria.testimonyKeywords && criteria.testimonyKeywords.length > 0
        ? criteria.testimonyKeywords
        : (criteria.requiredEvidenceIds ?? []).flatMap((evId) => {
            const ev = session.evidence.find((e) => e.id === evId);
            return ev ? ev.title.split(/\s+/).filter((w) => w.length >= 4) : [];
          })
    ).map(normTaskText);

    const matchesTaskTopic = (text: string): boolean => {
      if (requiredKeywords.length === 0) return text.trim().length >= 8;
      const n = normTaskText(text);
      return requiredKeywords.some((kw) => kw && n.includes(kw));
    };

    for (const aid of criteria.requireTestimonyFromActorIds) {
      const hasRelevantTestimony =
        Boolean(
          session.registries?.npcTestimonies?.some(
            (t) =>
              t.actorId === aid &&
              t.revealed &&
              (matchesTaskTopic(`${t.title} ${t.statement}`) ||
                Boolean(
                  t.linkedKnowledgeId &&
                    criteria.requiredKnowledgeIds?.includes(t.linkedKnowledgeId)
                ))
          )
        ) ||
        Boolean(
          session.actors
            .find((a) => a.id === aid)
            ?.statements?.some((s) => matchesTaskTopic(s.text))
        );
      if (!hasRelevantTestimony) {
        const aName = session.actors.find((a) => a.id === aid)?.name ?? aid;
        unmetReasons.push(`اظهارات یا شهادت مرتبط از «${aName}» درباره موضوع این مأموریت هنوز ثبت نشده است.`);
      }
    }
  }

  if (criteria.requireApproval) {
    const taskTitleNorm = normTaskText(task.title);
    const allowedApprovers = criteria.requiredApprovalActorIds ?? [];
    const hasScopedApproval =
      session.eventLog.some((e) => {
        if (e.factionId !== task.ownerFactionId) return false;
        if (e.intent !== 'REQUEST_APPROVAL' || e.resultStatus !== 'SUCCESS') return false;
        if (allowedApprovers.length > 0 && !allowedApprovers.includes(e.actorId) && !(e.targetId && allowedApprovers.includes(e.targetId))) {
          return false;
        }
        if (e.targetTaskId) return e.targetTaskId === task.id;
        return Boolean(e.rawCommand && taskTitleNorm && normTaskText(e.rawCommand).includes(taskTitleNorm));
      }) ||
      Boolean(
        session.commandHistory?.some((c) => {
          if (c.intent !== 'REQUEST_APPROVAL' || c.status !== 'COMPLETED') return false;
          if (c.targetTaskId) return c.targetTaskId === task.id;
          return Boolean(taskTitleNorm && normTaskText(c.rawCommand).includes(taskTitleNorm));
        })
      );
    if (!hasScopedApproval) {
      unmetReasons.push(`تأییدیه رسمی اختصاصی برای بستن مأموریت «${task.title}» هنوز صادر نشده است.`);
    }
  }

  return { met: unmetReasons.length === 0, unmetReasons };
}

/**
 * Matches an action to a genuinely related active task via explicit criteria,
 * required clues/knowledge, target actor, or title keyword overlap (no blind "first task" fallback).
 */
export function findSemanticallyLinkedTask(
  session: GameSession,
  factionId: string,
  hints: {
    evidenceIds?: string[];
    knowledgeIds?: string[];
    targetActorId?: string;
    rawCommand?: string;
  }
): TaskDef | undefined {
  const candidates = session.tasks.filter(
    (t) =>
      t.ownerFactionId === factionId &&
      (t.status === 'AVAILABLE' || t.status === 'IN_PROGRESS')
  );
  if (candidates.length === 0) return undefined;

  const evSet = new Set(hints.evidenceIds ?? []);
  const knSet = new Set(hints.knowledgeIds ?? []);
  const cmdTokens = normTaskText(hints.rawCommand ?? '')
    .split(/[\s،,.;:«»()\-]+/)
    .filter((w) => w.length >= 4);

  let bestTask: TaskDef | undefined;
  let bestScore = 0;

  for (const task of candidates) {
    let score = 0;
    const crit = task.successCriteria;
    if (crit?.requiredEvidenceIds?.some((id) => evSet.has(id))) score += 10;
    if (task.dependencies.requiredClueIds?.some((id) => evSet.has(id))) score += 8;
    if (crit?.requiredKnowledgeIds?.some((id) => knSet.has(id))) score += 9;
    if (
      hints.targetActorId &&
      (crit?.requireTestimonyFromActorIds?.includes(hints.targetActorId) ||
        task.assignedActorId === hints.targetActorId)
    ) {
      score += 7;
    }
    if (cmdTokens.length > 0) {
      const taskText = normTaskText(`${task.title} ${task.description}`);
      for (const tok of cmdTokens) {
        if (taskText.includes(tok)) score += 2;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestTask = task;
    }
  }
  return bestScore >= 4 ? bestTask : undefined;
}

export function refreshTaskStatuses(session: GameSession): TaskDef[] {
  const unlocked: TaskDef[] = [];
  for (const task of session.tasks) {
    if (task.status === 'LOCKED' && evaluateTaskDependencies(session, task)) {
      task.status = 'AVAILABLE';
      unlocked.push(task);
    }
    if (
      (task.status === 'AVAILABLE' || task.status === 'IN_PROGRESS') &&
      task.deadlineMinutes !== undefined &&
      session.gameTimeMinutes > task.deadlineMinutes
    ) {
      task.status = 'FAILED';
      releaseTaskResources(session, task.id, `task_exp_${task.id}`, 'انقضای مهلت مأموریت');
    }
  }
  return unlocked;
}

export function advanceTaskProgress(
  session: GameSession,
  taskId: string,
  progressDelta: number
): { task?: TaskDef; completed: boolean; unmetCriteria?: string[] } {
  const task = session.tasks.find((t) => t.id === taskId);
  if (!task || task.status === 'COMPLETED' || task.status === 'FAILED') {
    return { task, completed: false };
  }
  if (task.status === 'LOCKED') {
    return { task, completed: false };
  }
  task.status = 'IN_PROGRESS';
  task.progress = Math.min(100, Math.max(0, task.progress + progressDelta));

  if (task.progress >= 100) {
    const criteriaCheck = evaluateTaskSuccessCriteria(session, task);
    if (!criteriaCheck.met) {
      // Never falsely mark a task COMPLETED when substantive successCriteria are still unmet
      task.progress = 95;
      task.status = 'IN_PROGRESS';
      return { task, completed: false, unmetCriteria: criteriaCheck.unmetReasons };
    }

    task.status = 'COMPLETED';
    releaseTaskResources(session, task.id, `task_done_${task.id}`, 'اتمام مأموریت');
    // Apply chapter unlock if defined
    if (task.rewards.unlockChapter && task.rewards.unlockChapter > session.chapter) {
      session.chapter = task.rewards.unlockChapter;
    }
    // Unlock reward knowledge
    if (task.rewards.knowledgeIds) {
      for (const kid of task.rewards.knowledgeIds) {
        const k = session.knowledge.find((item) => item.id === kid);
        if (k && !k.discoveredBy.includes(task.ownerFactionId)) {
          k.discoveredBy.push(task.ownerFactionId);
          k.discoveryTime = session.gameTimeMinutes;
        }
      }
    }
    // Unlock reward evidence
    if (task.rewards.evidenceIds) {
      for (const eid of task.rewards.evidenceIds) {
        const e = session.evidence.find((item) => item.id === eid);
        if (e && !e.discoveredBy.includes(task.ownerFactionId)) {
          e.discoveredBy.push(task.ownerFactionId);
        }
      }
    }
    refreshTaskStatuses(session);
    return { task, completed: true };
  }
  return { task, completed: false };
}

export function createDynamicTask(
  session: GameSession,
  input: {
    title: string;
    description: string;
    ownerFactionId: string;
    assignedActorId?: string;
    priority: TaskDef['priority'];
    durationMinutes: number;
    type?: TaskDef['type'];
    requiredResources?: Record<string, number>;
    reserveNowEventId?: string;
  }
): TaskDef {
  const task: TaskDef = {
    id: `task_dyn_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    title: input.title.trim(),
    description: input.description.trim(),
    type: input.type ?? 'EMERGENT',
    ownerFactionId: input.ownerFactionId,
    assignedActorId: input.assignedActorId,
    priority: input.priority,
    status: 'AVAILABLE',
    dependencies: { taskIds: [], mode: 'AND' },
    requiredResources: input.requiredResources ?? {},
    durationMinutes: Math.max(10, input.durationMinutes),
    deadlineMinutes: Math.min(
      session.totalTimeMinutes,
      session.gameTimeMinutes + Math.max(30, input.durationMinutes * 3)
    ),
    progress: 0,
    successCondition: 'اجرای معتبر عملیات و ثبت مدرک یا نتیجه مرتبط.',
    failureCondition: 'اتمام مهلت زمانی یا کمبود منابع عملیاتی.',
    visibility: 'TEAM_ONLY',
    rewards: {},
    nextTaskIds: [],
    isDynamic: true,
    createdAtTurn: session.turn,
    successCriteria: { allowSimpleCompletion: true },
  };
  session.tasks.push(task);
  if (input.reserveNowEventId && Object.keys(task.requiredResources).length > 0) {
    reserveTaskResources(session, task.id, input.reserveNowEventId);
  }
  return task;
}

export function reserveTaskResources(
  session: GameSession,
  taskId: string,
  eventId: string
): { ok: boolean; messages: string[] } {
  const task = session.tasks.find((t) => t.id === taskId);
  if (!task) return { ok: false, messages: ['مأموریت یافت نشد.'] };
  const reserved: Array<[string, number]> = [];
  const messages: string[] = [];
  if (!task.reservedResourceAmounts) task.reservedResourceAmounts = {};

  for (const [resId, amount] of Object.entries(task.requiredResources)) {
    if (amount <= 0) continue;
    const alreadyReserved = task.reservedResourceAmounts[resId] ?? 0;
    const toReserve = Math.max(0, amount - alreadyReserved);
    if (toReserve <= 0) continue;
    const res = reserveResource(session, resId, toReserve, eventId, `رزرو برای مأموریت «${task.title}»`);
    if (!res.ok) {
      for (const [prevId, prevAmt] of reserved) {
        releaseResourceReservation(session, prevId, prevAmt, eventId, `لغو رزرو ناموفق «${task.title}»`);
        task.reservedResourceAmounts[prevId] = Math.max(
          0,
          (task.reservedResourceAmounts[prevId] ?? 0) - prevAmt
        );
      }
      return { ok: false, messages: [res.message] };
    }
    task.reservedResourceAmounts[resId] = alreadyReserved + toReserve;
    reserved.push([resId, toReserve]);
    messages.push(res.message);
  }
  return { ok: true, messages };
}

export function releaseTaskResources(
  session: GameSession,
  taskId: string,
  eventId: string,
  reason = 'اتمام مأموریت'
): string[] {
  const task = session.tasks.find((t) => t.id === taskId);
  if (!task) return [];
  const sourceMap =
    task.reservedResourceAmounts && Object.keys(task.reservedResourceAmounts).length > 0
      ? task.reservedResourceAmounts
      : task.requiredResources;
  const messages: string[] = [];
  for (const [resId, amount] of Object.entries(sourceMap)) {
    if (amount <= 0) continue;
    const res = releaseResourceReservation(session, resId, amount, eventId, `${reason}: «${task.title}»`);
    messages.push(res.message);
    if (task.reservedResourceAmounts) {
      task.reservedResourceAmounts[resId] = 0;
    }
  }
  return messages;
}

export function triggerDueScheduledEvents(session: GameSession): ScheduledEvent[] {
  const fired: ScheduledEvent[] = [];
  for (const ev of session.scheduledEvents) {
    if (ev.executed) continue;
    const dueTime = session.gameTimeMinutes >= ev.triggerAtMinutes;
    const dueChapter = ev.chapter !== undefined && session.chapter >= ev.chapter;
    if (dueTime || dueChapter) {
      ev.executed = true;
      fired.push(ev);
    }
  }
  return fired;
}
