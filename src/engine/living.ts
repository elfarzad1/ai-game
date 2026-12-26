import type { GameSession, ScenarioBlueprint, LivingSpec, RelationshipRecord } from './types';

export const DEFAULT_TAGS: LivingSpec['tags'] = [
  { id: 'violence', words: ['بکش', 'کشتن', 'کتک', 'شکنجه', 'تهدید'] },
  { id: 'betrayal', words: ['خیانت', 'بفروش', 'لو بده'] },
  { id: 'lawbreak', words: ['رشوه', 'بدزد', 'دزدی', 'جعل', 'غیرقانونی'] },
  { id: 'greed', words: ['رشوه بگیر', 'پول بگیر', 'اخاذی', 'باج'] },
  { id: 'mercy', words: ['ببخش', 'کمک کن', 'نجات', 'عفو', 'دلداری'] },
];
const LAWFUL = { violence: -2, betrayal: -3, lawbreak: -3, greed: -2, mercy: 1 };
const COVERT = /مخفیانه|پنهانی|بی‌?صدا|دور از چشم/;

export function initLiving(scenario: ScenarioBlueprint) {
  const spec: LivingSpec = {
    tags: scenario.living?.tags ?? DEFAULT_TAGS,
    groups: scenario.living?.groups ?? scenario.factions.map((f) => ({
      id: f.id, name: f.id, values: LAWFUL,
      members: scenario.actors.filter((a) => a.factionId === f.id).map((a) => a.id),
    })),
  };
  return { spec, heard: {} as Record<string, Record<string, number>>, reacted: [] as string[] };
}

function relation(s: GameSession, fromId: string, toId: string): RelationshipRecord {
  let r = s.relationships.find((x) => x.fromId === fromId && x.toId === toId);
  if (!r) s.relationships.push((r = { fromId, toId, trust: 50, suspicion: 0, loyalty: 50, respect: 50, fear: 0, anger: 0, affinity: 0 } as RelationshipRecord));
  return r;
}
const bump = (r: RelationshipRecord, k: 'trust' | 'suspicion' | 'respect' | 'affinity' | 'fear' | 'anger', d: number) => {
  r[k] = Math.max(k === 'affinity' ? -100 : 0, Math.min(100, (r[k] ?? 0) + d));
};

/** پس از هر اقدام: دیده‌شدن، پخش شایعه و واکنش هر شخصیت. خروجی: نشانه‌هایی که بازیکن می‌بیند. */
export function liveWorld(s: GameSession, command: string, playerId: string): string[] {
  const living = s.living;
  const player = s.actors.find((a) => a.id === playerId);
  if (!living || !player) return [];
  const others = s.actors.filter((a) => a.id !== playerId && a.active);
  const groupOf = (id: string) => living.spec.groups.find((g) => g.members.includes(id));

  // ۱) شایعه: هر نوبت یک دست جلو می‌رود و ضعیف‌تر می‌شود
  const before = structuredClone(living.heard);
  for (const [from, beliefs] of Object.entries(before)) {
    for (const to of others) {
      if (to.id === from) continue;
      const close = groupOf(from) === groupOf(to.id) || s.relationships.some((r) => r.fromId === from && r.toId === to.id && r.affinity > 20);
      if (!close) continue;
      for (const [tag, c] of Object.entries(beliefs)) {
        const mine = (living.heard[to.id] ??= {});
        mine[tag] = Math.max(mine[tag] ?? 0, Math.round(c * 60) / 100);
      }
    }
  }

  // ۲) شاهدان اقدام تازه
  const tags = living.spec.tags.filter((t) => t.words.some((w) => command.includes(w)));
  if (tags.length && !COVERT.test(command)) {
    for (const w of others.filter((a) => a.locationId === player.locationId)) {
      for (const t of tags) (living.heard[w.id] ??= {})[t.id] = 1;
    }
  }

  // ۳) داوری بر اساس ارزش گروه و رابطه
  const cues: string[] = [];
  for (const a of others) {
    const group = groupOf(a.id);
    if (!group) continue;
    for (const [tag, belief] of Object.entries(living.heard[a.id] ?? {})) {
      const value = group.values[tag] ?? 0;
      if (!value || belief < 0.3) continue;
      const r = relation(s, a.id, playerId);
      const friend = r.affinity >= 40;
      const kind = value > 0 ? 'approve' : friend && belief < 0.8 ? 'defend' : friend ? 'turn' : belief < 0.8 ? 'watch' : 'reject';
      const key = `${a.id}:${tag}:${kind}`;
      if (living.reacted.includes(key)) continue;
      living.reacted.push(key);
      let cue = '';
      if (kind === 'approve') { bump(r, 'respect', 10 * value); bump(r, 'affinity', 5 * value); cue = `${a.name} با نگاهی تازه به تو نزدیک می‌شود؛ انگار پیشنهادی دارد.`; }
      if (kind === 'defend') { cue = `${a.name} شایعه‌ها درباره‌ات را رد می‌کند.`; }
      if (kind === 'turn') { bump(r, 'affinity', -60); bump(r, 'trust', -40); bump(r, 'anger', 40); cue = `${a.name} که به تو باور داشت، حالا از تو رو برگردانده است.`; }
      if (kind === 'watch') { bump(r, 'suspicion', 15); cue = `${a.name} وقتی وارد می‌شوی حرفش را قطع می‌کند و زیر نظرت دارد.`; }
      if (kind === 'reject') { bump(r, 'trust', 10 * value); bump(r, 'suspicion', -10 * value); bump(r, 'respect', 5 * value); cue = `${a.name} آشکارا با تو سرد شده و می‌داند چه کرده‌ای.`; }
      cues.push(cue);
    }
  }
  return cues;
}
