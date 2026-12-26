import type { ActorState, GameSession } from './types';

const ROLES = ['نگهبان', 'راننده', 'دکتر', 'پزشک', 'فروشنده', 'نانوا', 'آهنگر', 'کارگر', 'سرباز', 'شاهد', 'همسایه', 'منشی', 'خبرنگار', 'گدا', 'مسافرخانه‌دار'];
const INTERACT = /حرف|صحبت|بپرس|سؤال|سوال|بازجو|پیدا کن|صدا|کمک|بکش|بخر|تهدید|سلام/;

/** نقشی که بازیکن صدا می‌زند ولی هنوز در داستان کسی آن را ندارد */
export function missingRole(session: GameSession, command: string): string | undefined {
  if (!INTERACT.test(command)) return;
  return ROLES.find((r) => command.includes(r) && !session.actors.some((a) => a.name.includes(r) || a.roleTitle.includes(r)));
}

/** رهگذر تازه: آمار مخصوص خودش، بدون هیچ راز یا مدرک، تا داستان اصلی دست نخورد */
export function ensureCharacter(start: GameSession, command: string, playerId: string): GameSession {
  const role = missingRole(start, command);
  const player = start.actors.find((a) => a.id === playerId);
  const template = start.actors.find((a) => a.id !== playerId);
  if (!role || !player || !template) return start;
  const s = structuredClone(start);
  let h = [...(role + s.scenarioId)].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
  const roll = (min: number, span: number) => min + ((h = (h * 48271) % 2147483647) % span);
  const actor: ActorState = {
    ...structuredClone(template), id: `actor_extra_${s.actors.length}`, name: `${role} محلی`, roleTitle: role,
    kind: 'npc', factionId: 'neutral', locationId: player.locationId, backstory: `${role}ی که در همین حوالی کار می‌کند.`,
    memory: [], stateHistory: [], statements: [], moodTargets: {}, active: true, isHidden: false, isDynamicallySpawned: true,
    stress: roll(10, 50), fatigue: roll(5, 40), readiness: roll(40, 50),
    deepProfile: undefined, cognitive: undefined, identityEvolution: undefined, expertise: undefined, hiddenAgenda: undefined, activationTrigger: undefined,
  };
  s.actors.push(actor);
  s.relationships.push({ ...s.relationships[0], fromId: actor.id, toId: playerId, affinity: roll(0, 21) - 10, trust: roll(35, 30), suspicion: roll(0, 30), respect: roll(35, 30), loyalty: roll(20, 30), fear: 0, anger: 0 });
  if (s.living) {
    let folk = s.living.spec.groups.find((g) => g.id === 'folk');
    if (!folk) s.living.spec.groups.push((folk = { id: 'folk', name: 'مردم', values: { violence: -2, betrayal: -1, mercy: 2 }, members: [] }));
    folk.members.push(actor.id);
  }
  return s;
}
