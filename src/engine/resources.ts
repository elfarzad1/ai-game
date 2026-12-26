import type { GameSession, ResourceDef, ResourceLedgerEntry } from './types';

export const RESOURCE_CATEGORY_LABELS: Record<ResourceDef['category'], string> = {
  human: 'منابع انسانی',
  financial: 'منابع مالی',
  material: 'تجهیزات و مواد',
  information: 'منابع اطلاعاتی',
  operational: 'ظرفیت عملیاتی',
  social_political: 'سرمایه اجتماعی و نفوذ',
  human_condition: 'وضعیت انسانی',
};

export function getAvailableAmount(resource: ResourceDef): number {
  return Math.max(0, resource.currentAmount - resource.reservedAmount);
}

export function applyResourceDelta(
  session: GameSession,
  resourceId: string,
  delta: number,
  eventId: string,
  cause: string,
  kind: ResourceLedgerEntry['kind'] = delta >= 0 ? 'gain' : 'consume',
  options?: { allowReserved?: boolean }
): { ok: boolean; error?: string; appliedDelta: number } {
  const resource = session.resources.find((r) => r.id === resourceId);
  if (!resource) {
    return { ok: false, error: 'منبع مورد نظر یافت نشد.', appliedDelta: 0 };
  }

  const free = getAvailableAmount(resource);
  if (delta < 0 && !options?.allowReserved && Math.abs(delta) > free) {
    return {
      ok: false,
      error: `موجودی آزاد ${resource.name} کافی نیست (نیاز: ${Math.abs(delta)} ${resource.unit}، آزاد: ${free} ${resource.unit}، رزروشده: ${resource.reservedAmount} ${resource.unit}).`,
      appliedDelta: 0,
    };
  }

  const next = resource.currentAmount + delta;
  if (next < 0) {
    return {
      ok: false,
      error: `موجودی ${resource.name} کافی نیست (موجود: ${resource.currentAmount} ${resource.unit}).`,
      appliedDelta: 0,
    };
  }

  const clamped = Math.min(resource.maxCapacity, next);
  const appliedDelta = Number((clamped - resource.currentAmount).toFixed(2));
  resource.currentAmount = clamped;

  if (resource.reservedAmount > resource.currentAmount) {
    resource.reservedAmount = resource.currentAmount;
  }
  if (resource.reservedAmount === 0 && resource.availability === 'RESERVED') {
    resource.availability = 'AVAILABLE';
  }

  const entry: ResourceLedgerEntry = {
    id: `ldg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    eventId,
    resourceId: resource.id,
    resourceName: resource.name,
    ownerId: resource.ownerId,
    delta: appliedDelta,
    balanceAfter: resource.currentAmount,
    cause,
    gameTimeMinutes: session.gameTimeMinutes,
    turn: session.turn,
    kind,
  };
  session.resourceLedger.push(entry);

  return { ok: true, appliedDelta };
}

export function reserveResource(
  session: GameSession,
  resourceId: string,
  amount: number,
  eventId: string,
  cause: string
): { ok: boolean; message: string } {
  const resource = session.resources.find((r) => r.id === resourceId);
  if (!resource) {
    return { ok: false, message: 'منبع پیدا نشد.' };
  }
  if (amount <= 0) {
    return { ok: false, message: 'مقدار رزرو باید بیشتر از صفر باشد.' };
  }
  const free = getAvailableAmount(resource);
  if (amount > free) {
    return {
      ok: false,
      message: `ظرفیت آزاد ${resource.name} فقط ${free} ${resource.unit} است و امکان رزرو ${amount} وجود ندارد.`,
    };
  }
  resource.reservedAmount += amount;
  resource.availability = resource.reservedAmount >= resource.currentAmount ? 'RESERVED' : 'IN_USE';

  session.resourceLedger.push({
    id: `ldg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    eventId,
    resourceId: resource.id,
    resourceName: resource.name,
    ownerId: resource.ownerId,
    delta: 0,
    balanceAfter: resource.currentAmount,
    cause: `رزرو ${amount} ${resource.unit}: ${cause}`,
    gameTimeMinutes: session.gameTimeMinutes,
    turn: session.turn,
    kind: 'reserve',
  });
  return {
    ok: true,
    message: `${amount} ${resource.unit} از ${resource.name} رزرو شد.`,
  };
}

export function releaseResourceReservation(
  session: GameSession,
  resourceId: string,
  amount: number,
  eventId: string,
  cause: string
): { ok: boolean; message: string } {
  const resource = session.resources.find((r) => r.id === resourceId);
  if (!resource) {
    return { ok: false, message: 'منبع پیدا نشد.' };
  }
  const released = Math.min(resource.reservedAmount, Math.max(0, amount));
  resource.reservedAmount -= released;
  resource.availability = resource.reservedAmount === 0 ? 'AVAILABLE' : 'IN_USE';

  session.resourceLedger.push({
    id: `ldg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    eventId,
    resourceId: resource.id,
    resourceName: resource.name,
    ownerId: resource.ownerId,
    delta: 0,
    balanceAfter: resource.currentAmount,
    cause: `آزادسازی ${released} ${resource.unit}: ${cause}`,
    gameTimeMinutes: session.gameTimeMinutes,
    turn: session.turn,
    kind: 'release',
  });
  return {
    ok: true,
    message: `${released} ${resource.unit} از ${resource.name} آزاد شد.`,
  };
}

export function transferResource(
  session: GameSession,
  fromResourceId: string,
  toResourceId: string,
  amount: number,
  eventId: string,
  cause: string
): { ok: boolean; message: string } {
  const from = session.resources.find((r) => r.id === fromResourceId);
  const to = session.resources.find((r) => r.id === toResourceId);
  if (!from || !to) {
    return { ok: false, message: 'مبدأ یا مقصد انتقال معتبر نیست.' };
  }
  if (!from.transferable) {
    return { ok: false, message: `منبع «${from.name}» غیرقابل انتقال است.` };
  }
  if (from.category !== to.category) {
    return { ok: false, message: 'انتقال فقط میان منابع هم‌دسته مجاز است.' };
  }
  const free = getAvailableAmount(from);
  if (amount <= 0 || amount > free) {
    return {
      ok: false,
      message: `مقدار آزاد کافی نیست (آزاد: ${free} ${from.unit}).`,
    };
  }
  const receiveCap = to.maxCapacity - to.currentAmount;
  const actual = Math.min(amount, receiveCap);
  if (actual <= 0) {
    return { ok: false, message: `ظرفیت مقصد «${to.name}» تکمیل است.` };
  }

  applyResourceDelta(session, from.id, -actual, eventId, `انتقال به ${to.name}: ${cause}`, 'transfer');
  applyResourceDelta(session, to.id, actual, eventId, `دریافت از ${from.name}: ${cause}`, 'transfer');

  return {
    ok: true,
    message: `${actual} ${from.unit} از ${from.name} به ${to.name} منتقل شد.`,
  };
}

export function getAssignedCrewCount(session: GameSession, factionId: string): number {
  return (session.operationAssignments ?? [])
    .filter((a) => a.factionId === factionId && (a.status === 'ASSIGNED' || a.status === 'ACTIVE'))
    .reduce((sum, a) => sum + Math.max(0, a.crewCount), 0);
}

export function checkManpowerAllocation(
  session: GameSession,
  factionId: string,
  requested: number
): {
  allowed: number;
  capped: boolean;
  reason: string;
} {
  const org = session.organizations.find((o) => o.factionId === factionId);
  const humanRes = session.resources.find(
    (r) => r.ownerId === factionId && r.category === 'human'
  );
  const totalAvailable = humanRes ? getAvailableAmount(humanRes) : 0;
  const activeAssigned = getAssignedCrewCount(session, factionId);
  const freeUnassigned = Math.max(0, totalAvailable - activeAssigned);
  const orgCap = org ? Math.min(org.activeStaff, org.commandCapacity) : totalAvailable;
  const ruleCap = Math.max(
    1,
    Math.floor(Math.max(1, totalAvailable) * session.domainRules.maxManpowerRatio)
  );
  const maxUsable = Math.max(0, Math.min(freeUnassigned, orgCap, totalAvailable > 0 ? ruleCap : 0));

  if (requested <= maxUsable) {
    return {
      allowed: requested,
      capped: false,
      reason: `تخصیص ${requested} نفر در چارچوب ظرفیت فرماندهی و نیروهای آزاد (${freeUnassigned} نفر) است.`,
    };
  }

  return {
    allowed: maxUsable,
    capped: true,
    reason: `جمعیت یا نیروی کل قابل تخصیص مستقیم نیست. حداکثر نیروی مجاز هم‌زمان با توجه به نیروی آزاد (${freeUnassigned} نفر از ${totalAvailable})، ظرفیت فرماندهی (${orgCap}) و سقف عملیاتی (${ruleCap}) برابر ${maxUsable} نفر است.`,
  };
}

export interface ResourceMaintenanceChange {
  resourceId: string;
  label: string;
  delta: number;
  beforeAmount: number;
  afterAmount: number;
  kind: 'maintenance' | 'gain';
  cause: string;
}

export interface ResourceMaintenanceResult {
  notes: string[];
  changes: ResourceMaintenanceChange[];
}

export function runResourceMaintenanceTickDetailed(
  session: GameSession,
  eventId: string
): ResourceMaintenanceResult {
  const notes: string[] = [];
  const changes: ResourceMaintenanceChange[] = [];
  if (
    session.domainRules.maintenanceIntervalTurns <= 0 ||
    session.turn % session.domainRules.maintenanceIntervalTurns !== 0
  ) {
    return { notes, changes };
  }

  for (const res of session.resources) {
    if (res.maintenanceCost > 0 && res.currentAmount > 0) {
      const budget = session.resources.find(
        (r) => r.ownerId === res.ownerId && r.category === 'financial'
      );
      if (budget && getAvailableAmount(budget) >= res.maintenanceCost) {
        const before = budget.currentAmount;
        const cause = `هزینه نگهداری دوره‌ای ${res.name}`;
        const applied = applyResourceDelta(
          session,
          budget.id,
          -res.maintenanceCost,
          eventId,
          cause,
          'maintenance'
        );
        if (applied.ok && applied.appliedDelta !== 0) {
          changes.push({
            resourceId: budget.id,
            label: `${budget.name} (نگهداری ${res.name})`,
            delta: applied.appliedDelta,
            beforeAmount: before,
            afterAmount: budget.currentAmount,
            kind: 'maintenance',
            cause,
          });
          notes.push(`هزینه نگهداری ${res.name} (${res.maintenanceCost} ${budget.unit}) کسر شد.`);
        }
      } else if (budget) {
        notes.push(
          budget.reservedAmount > 0
            ? `هشدار: بودجه آزاد برای نگهداری ${res.name} کافی نیست (${budget.reservedAmount} ${budget.unit} در حالت رزرو است).`
            : `هشدار کمبود بودجه برای نگهداری ${res.name}.`
        );
      }
    }
    if (res.regenerationRate > 0 && res.currentAmount < res.maxCapacity) {
      const before = res.currentAmount;
      const cause = `بازیابی طبیعی ${res.name}`;
      const applied = applyResourceDelta(
        session,
        res.id,
        res.regenerationRate,
        eventId,
        cause,
        'gain'
      );
      if (applied.ok && applied.appliedDelta !== 0) {
        changes.push({
          resourceId: res.id,
          label: `${res.name} (بازیابی طبیعی)`,
          delta: applied.appliedDelta,
          beforeAmount: before,
          afterAmount: res.currentAmount,
          kind: 'gain',
          cause,
        });
        notes.push(`بازیابی طبیعی ${res.name} (+${applied.appliedDelta} ${res.unit}) ثبت شد.`);
      }
    }
  }
  return { notes, changes };
}

export function runResourceMaintenanceTick(session: GameSession, eventId: string): string[] {
  return runResourceMaintenanceTickDetailed(session, eventId).notes;
}

export function calculateResourceHealthPercent(session: GameSession, factionId: string): number {
  const mine = session.resources.filter(
    (r) => r.ownerId === factionId && r.maxCapacity > 0 && r.category !== 'human_condition'
  );
  if (mine.length === 0) return 100;
  const sum = mine.reduce((acc, r) => acc + r.currentAmount / r.maxCapacity, 0);
  return Math.round((sum / mine.length) * 100);
}
