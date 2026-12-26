import { BUILT_IN_SCENARIOS } from './scenarios';
import type { ScenarioBlueprint } from './types';

export type SimpleStory = {
  title: string; intro: string;
  locations: { name: string; description: string }[];
  groups: { name: string; values: string }[];
  characters: { name: string; role: string; group: string; location: string; affinity: string; type: string }[];
  clues: { title: string; summary: string; location: string }[];
};

export const EXAMPLE: SimpleStory = {
  title: 'شهر خاکستر', intro: 'تو پلیس تازه‌وارد شهری هستی که مافیا در آن ریشه دارد.',
  locations: [{ name: 'کلانتری', description: 'دفتر شلوغ پلیس' }, { name: 'بارانداز', description: 'انبارهای تاریک' }],
  groups: [{ name: 'پلیس', values: 'greed:-3, lawbreak:-3, mercy:1' }, { name: 'مافیا', values: 'greed:2, lawbreak:2, betrayal:-3' }],
  characters: [
    { name: 'آرمان', role: 'کارآگاه', group: 'پلیس', location: 'کلانتری', affinity: '0', type: 'player' },
    { name: 'نادر', role: 'همکار قدیمی', group: 'پلیس', location: 'کلانتری', affinity: '60', type: 'npc' },
    { name: 'رئیس کاوه', role: 'سرکرده', group: 'مافیا', location: 'بارانداز', affinity: '0', type: 'enemy' },
  ],
  clues: [{ title: 'دفتر حساب', summary: 'فهرست رشوه‌ها', location: 'بارانداز' }],
};

export function checkStory(s: SimpleStory): string[] {
  const errors: string[] = [];
  const places = s.locations.map((l) => l.name), groups = s.groups.map((g) => g.name);
  if (!s.title.trim()) errors.push('عنوان خالی است.');
  if (!places.length) errors.push('حداقل یک مکان لازم است.');
  if (s.characters.filter((c) => c.type === 'player').length !== 1) errors.push('دقیقاً یک شخصیت با نوع player لازم است.');
  for (const c of s.characters) {
    if (!c.name.trim()) errors.push('شخصیت بدون نام.');
    if (!places.includes(c.location)) errors.push(`مکان «${c.location}» برای ${c.name} تعریف نشده.`);
    if (!groups.includes(c.group)) errors.push(`گروه «${c.group}» برای ${c.name} تعریف نشده.`);
  }
  for (const c of s.clues) if (!places.includes(c.location)) errors.push(`مکان مدرک «${c.title}» نامعتبر است.`);
  return errors;
}

export function buildScenario(s: SimpleStory, id = `story_${Date.now().toString(36)}`): ScenarioBlueprint {
  const base = structuredClone(BUILT_IN_SCENARIOS[0]);
  const locId = (n: string) => `loc_${Math.max(0, s.locations.findIndex((l) => l.name === n))}`;
  const actorId = (i: number) => `actor_${i}`;
  const player = s.characters.findIndex((c) => c.type === 'player');
  const enemy = s.characters.findIndex((c) => c.type === 'enemy');
  const side = (c: { type: string }) => (c.type === 'enemy' ? 'fac_rival' : 'fac_player');
  const [mine, rival] = [base.factions.find((f) => f.controller !== 'ai')!, base.factions.find((f) => f.controller === 'ai')!];
  return {
    ...base, id, title: s.title, subtitle: s.intro, setting: s.intro, category: 'custom' as ScenarioBlueprint['category'], genreLabel: 'داستان من',
    introByTone: Object.fromEntries(Object.keys(base.introByTone).map((t) => [t, s.intro])) as ScenarioBlueprint['introByTone'],
    locations: s.locations.map((l, i) => ({ ...base.locations[0], id: `loc_${i}`, name: l.name, description: l.description,
      connectedTo: s.locations.map((_, j) => `loc_${j}`).filter((x) => x !== `loc_${i}`), accessible: true, securityLevel: 1 })) as ScenarioBlueprint['locations'],
    actors: s.characters.map((c, i) => ({ ...base.actors[0], id: actorId(i), name: c.name, roleTitle: c.role, factionId: side(c),
      kind: c.type === 'player' ? 'player' : c.type === 'enemy' ? 'ai_opponent' : 'npc', locationId: locId(c.location), backstory: c.role,
      memory: [], active: true, isHidden: false, activationTrigger: undefined })) as ScenarioBlueprint['actors'],
    factions: [{ ...mine, id: 'fac_player', name: 'گروه تو', playerActorId: actorId(player) },
      ...(enemy >= 0 ? [{ ...rival, id: 'fac_rival', name: 'حریف', playerActorId: actorId(enemy) }] : [])] as ScenarioBlueprint['factions'],
    relationships: s.characters.map((c, i) => ({ fromId: actorId(i), toId: actorId(player), trust: 50, suspicion: 0, loyalty: 50, respect: 50, fear: 0, anger: 0, affinity: Number(c.affinity) || 0 })) as ScenarioBlueprint['relationships'],
    evidence: s.clues.map((c, i) => ({ ...base.evidence[0], id: `ev_${i}`, title: c.title, summary: c.summary, locationId: locId(c.location), discoveredBy: [], linkedKnowledgeId: undefined })) as ScenarioBlueprint['evidence'],
    living: { groups: s.groups.map((g, i) => ({ id: `g${i}`, name: g.name,
      values: Object.fromEntries(g.values.split(/[,،]/).map((p) => p.split(':')).filter((p) => p.length === 2).map(([k, v]) => [k.trim(), Number(v) || 0])),
      members: s.characters.flatMap((c, j) => (c.group === g.name ? [actorId(j)] : [])) })) },
    organizations: [], worldObjects: [], knowledge: [], beliefs: [], tasks: [], advisors: [], hintRules: [], scheduledEvents: [], canon: [], endings: [],
    registries: undefined, truthNodes: undefined, truthEdges: undefined, characterCreation: undefined, quickActions: [],
  };
}
