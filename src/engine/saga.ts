import { splitCommand } from './commandSequence';

export type Saga = {
  seed: number; turn: number; hp: number; army: number; loyalty: number; good: number; threat: number;
  flags: string[]; ending?: string; log: string[];
};
type Fx = Partial<Record<'hp' | 'army' | 'loyalty' | 'good' | 'threat', number>> & { add?: string[] };
type Move = { id: string; match: RegExp; need?: string; once?: string; chance: (s: Saga) => number; ok: [string, Fx]; fail?: [string, Fx] };

const has = (s: Saga, f: string) => s.flags.includes(f);

// سناریو فقط داده است؛ برای سبک دیگر همین جدول را عوض کنید. ترتیب ردیف‌ها مهم است.
export const MOVES: Move[] = [
  { id: 'flee', match: /فرار|بگریز|عقب.?نشینی/, chance: (s) => 0.75 - s.threat / 400,
    ok: ['از گذرگاه مه گریختی.', { add: ['fled'] }], fail: ['راه را بستند و زخمی شدی.', { hp: -35, army: -15 }] },
  { id: 'betray', match: /خیانت|بفروش|تسلیمشان/, once: 'betrayed', chance: () => 1,
    ok: ['یارانت را به اردوی خاکستر فروختی. دشمن تو را پذیرفت.', { add: ['betrayed', 'inside'], army: -40, good: -35, loyalty: -30 }] },
  { id: 'drink', match: /مست|شراب|باده|بنوشان/, chance: () => 0.8,
    ok: ['رئیس قبیله از باده‌ی سیاه بی‌خود شد.', { add: ['drunk'] }], fail: ['رئیس به جامت بدگمان شد.', { threat: 20, loyalty: -5 }] },
  { id: 'killChief', match: /(?=.*(?:رئیس|رییس) ?قبیله)(?=.*(?:بکش|کشتن|خنجر))|^(?:او را |رئیس را )بکش/, once: 'chiefDead', chance: (s) => (has(s, 'drunk') ? 0.92 : 0.25),
    ok: ['رئیس قبیله کشته شد.', { add: ['chiefDead'], good: -20, loyalty: -15, threat: 10 }], fail: ['سوءقصد شکست خورد؛ قبیله بر تو شورید.', { hp: -40, army: -30, loyalty: -25, threat: 25 }] },
  { id: 'killWarlord', match: /(?=.*(?:سردار|سردمدار|رهبر دشمن))(?=.*(?:بکش|کشتن|خنجر))/, once: 'warlordDead', chance: (s) => (has(s, 'inside') ? 0.75 : s.army / 400),
    ok: ['سردار خاکستر به دست تو افتاد.', { add: ['warlordDead'], threat: -15 }], fail: ['نگهبانان سردار تو را گرفتند و به‌سختی رهیدی.', { hp: -50, threat: 20 }] },
  { id: 'lead', match: /(?:رئیس|رییس|رهبر|فرمانروا)[^،]*(?:شو|بشو|می‌شوم)|جایش بنشین|تاج بگذار/, once: 'leader', chance: (s) => (has(s, 'chiefDead') || has(s, 'warlordDead') || (has(s, 'allies') && s.good >= 10) ? 0.85 : 0),
    ok: ['بر تخت نشستی و سپاه زیر فرمان توست.', { add: ['leader'], army: 50 }], fail: ['هنوز جایی خالی نیست که بر آن بنشینی.', { threat: 10, loyalty: -10 }] },
  { id: 'purge', match: /مخالف/, need: 'leader', chance: () => 0.9,
    ok: ['مخالفان اعدام شدند. سکوتی از ترس اردو را گرفت.', { army: -20, good: -30, loyalty: -20, add: ['purged'] }], fail: ['مخالفان پیش‌دستی کردند و شورش شد.', { hp: -30, army: -40, loyalty: -30 }] },
  { id: 'mercy', match: /ببخش|عفو|آزاد(?:شان)? کن/, chance: () => 1, ok: ['بخشیدی و دل‌ها نرم شد.', { good: 15, loyalty: 20, threat: 5 }] },
  { id: 'ally', match: /متحد|اتحاد|پیمان/, chance: (s) => 0.55 + s.good / 250,
    ok: ['جنگل‌نشینان پیمان بستند.', { add: ['allies'], army: 40, good: 10 }], fail: ['فرستاده‌ات را راندند.', { threat: 10 }] },
  { id: 'recruit', match: /سرباز|جذب|لشکر جمع|نیرو جمع/, chance: () => 0.8, ok: ['جنگجویان تازه رسیدند.', { army: 25, threat: 8 }], fail: ['کسی نیامد.', { threat: 5 }] },
  { id: 'relic', match: /شمشیر|گوهر|طلسم/, once: 'relic', chance: (s) => 0.5 + (has(s, 'allies') ? 0.3 : 0),
    ok: ['شمشیر سپیده را از ژرفا بیرون کشیدی.', { add: ['relic'] }], fail: ['تله‌ی غار فرو ریخت.', { hp: -25 }] },
  { id: 'dragon', match: /اژدها/, once: 'dragonDead', chance: (s) => s.army / 300 + (has(s, 'relic') ? 0.3 : 0),
    ok: ['اژدهای کوه آتش فرو افتاد.', { add: ['dragonDead'], army: -30, loyalty: 15 }], fail: ['آتش اژدها سپاه را سوزاند.', { hp: -35, army: -50 }] },
  { id: 'lich', match: /شاه مردگان|مرده‌شاه/, once: 'lichDead', chance: (s) => (has(s, 'relic') ? 0.3 + s.army / 500 : 0.03),
    ok: ['شاه مردگان خاکستر شد.', { add: ['lichDead'], army: -30 }], fail: ['مردگان یارانت را به صف خود بردند.', { hp: -40, army: -45, loyalty: -15 }] },
  { id: 'titan', match: /غول|تیتان/, once: 'titanDead', chance: (s) => (has(s, 'dragonDead') && has(s, 'lichDead') ? 0.4 + s.army / 600 : 0.05),
    ok: ['غول نخستین به خواب ابدی رفت.', { add: ['titanDead'] }], fail: ['زمین زیر پای غول شکافت.', { hp: -35, army: -50 }] },
  { id: 'heal', match: /استراحت|درمان|مرهم/, chance: () => 1, ok: ['زخم‌ها را بستی.', { hp: 40, threat: 4 }] },
];

export const newSaga = (seed = Date.now()): Saga => ({
  seed: seed >>> 0, turn: 0, hp: 100, army: 60, loyalty: 60, good: 0, threat: 10, flags: [],
  log: ['سرزمین سه تاج: اژدها، شاه مردگان و غول نخستین بر جهان سایه انداخته‌اند. تو سرکرده‌ی گروهی کوچک در قبیله‌ی سنگ هستی.'],
});

function random(s: Saga) {
  s.seed = (s.seed + 0x6d2b79f5) >>> 0;
  let t = Math.imul(s.seed ^ (s.seed >>> 15), 1 | s.seed);
  t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function apply(s: Saga, { add = [], ...n }: Fx) {
  for (const [k, v] of Object.entries(n) as ['hp', number][]) s[k] += v;
  s.hp = Math.min(100, s.hp); s.army = Math.max(0, s.army);
  for (const k of ['loyalty', 'threat'] as const) s[k] = Math.max(0, Math.min(100, s[k]));
  s.good = Math.max(-100, Math.min(100, s.good));
  s.flags.push(...add.filter((f) => !s.flags.includes(f)));
}
function endingOf(s: Saga): string | undefined {
  if (s.hp <= 0) return 'کشته شدی.';
  if (has(s, 'fled')) return 'گریختی و زنده ماندی، اما جهان به سایه سپرده شد.';
  if (!['dragonDead', 'lichDead', 'titanDead'].every((f) => has(s, f))) return;
  if (!has(s, 'leader')) return 'قهرمان آواره: هیولاها مردند ولی تاج را دیگران بردند.';
  if (s.good <= -30) return 'فرمانروای سایه: جهان از ترس تو خاموش است.';
  if (has(s, 'allies')) return 'شورای اقوام: چند قوم با هم فرمانروای جهان شدند.';
  return 'پادشاه جهان شدی.';
}

export function playTurn(state: Saga, command: string): Saga {
  const s: Saga = structuredClone(state);
  const { actions, prohibitions } = splitCommand(command);
  for (const part of actions) {
    if (s.ending) break;
    const m = MOVES.find((x) => x.match.test(part));
    if (!m) { s.log.push(`«${part}»: متوجه نشدم.`); continue; }
    if (prohibitions.some((p) => m.match.test(p))) { s.log.push(`«${part}»: خودت منعش کردی.`); continue; }
    if ((m.once && has(s, m.once)) || (m.need && !has(s, m.need))) { s.log.push(`«${part}»: اکنون ممکن نیست.`); continue; }
    s.turn++;
    const win = random(s) < m.chance(s);
    const [text, fx] = win || !m.fail ? m.ok : m.fail;
    apply(s, fx);
    if (m.id === 'drink' && !win) s.flags = s.flags.filter((f) => f !== 'drunk');
    s.log.push(text);
    // پیامدهای جهان
    if (!has(s, 'fled') && s.hp > 0) {
      if (s.loyalty < 25 && random(s) < 0.35) { apply(s, { hp: -20, army: -25, loyalty: 10 }); s.log.push('یارانت شورش کردند!'); }
      if (s.threat > 50 && random(s) < s.threat / 200) { apply(s, { hp: -20, army: -30, threat: -25 }); s.log.push('دشمن شبیخون زد!'); }
      if (s.army === 0 && !has(s, 'broken')) { apply(s, { add: ['broken'] }); s.log.push('گروهت از بین رفت. تنها مانده‌ای: بگریز یا بمیر.'); }
    }
    s.ending = endingOf(s);
    if (s.ending) s.log.push(`پایان: ${s.ending}`);
  }
  return s;
}
