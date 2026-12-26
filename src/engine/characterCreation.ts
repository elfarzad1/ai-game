import { clampMetric, ensureActorDeepProfile } from './actors';
import type {
  AbilityKey,
  ActorState,
  GameSession,
  PlayerCharacterProfile,
  RpgAbilityScores,
  RpgClassDef,
  RpgRaceDef,
  ScenarioCharacterCreationConfig,
} from './types';

export const ABILITY_KEYS: AbilityKey[] = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA'];

export const ABILITY_LABELS: Record<AbilityKey, string> = {
  STR: 'قدرت',
  DEX: 'چابکی',
  CON: 'بنیه',
  INT: 'هوش',
  WIS: 'خرد',
  CHA: 'کاریزما',
};

export const DND_POINT_BUY_COSTS: Record<number, number> = {
  8: 0,
  9: 1,
  10: 2,
  11: 3,
  12: 4,
  13: 5,
  14: 7,
  15: 9,
};

export const DEFAULT_DND_RACES: RpgRaceDef[] = [
  {
    id: 'human',
    label: 'انسان',
    tagline: 'متعادل و تطبیق‌پذیر در هر موقعیت',
    bonuses: { STR: 1, DEX: 1, CON: 1, INT: 1, WIS: 1, CHA: 1 },
    traits: ['همه‌فن‌حریف (+۱ به تمام ویژگی‌ها)', 'سازگاری سریع با شرایط تازه'],
  },
  {
    id: 'elf',
    label: 'الف',
    tagline: 'تیزبین، آرام و آشنا با رمز و رازها',
    bonuses: { DEX: 2, INT: 1 },
    traits: ['دید در تاریکی', 'حساس به آثار جادویی و کتیبه‌ها'],
  },
  {
    id: 'dwarf',
    label: 'دورف',
    tagline: 'مقاوم، سرسخت و خبره در سنگ و سازه',
    bonuses: { CON: 2, STR: 1 },
    traits: ['استقامت سنگی', 'تشخیص تله‌های مکانیکی و تونل‌های مخفی'],
  },
  {
    id: 'halfling',
    label: 'هافلینگ',
    tagline: 'چابک، خوش‌شانس و نامحسوس در حرکت',
    bonuses: { DEX: 2, CHA: 1 },
    traits: ['بخت هافلینگ', 'حرکت بی‌سرصدا در راهروهای باریک'],
  },
  {
    id: 'tiefling',
    label: 'تیفلینگ',
    tagline: 'سحرآمیز، زیرک و اثرگذار در مذاکره',
    bonuses: { CHA: 2, INT: 1 },
    traits: ['مقاومت در برابر آتش و ترس', 'حضور کاریزماتیک در چانه‌زنی'],
  },
  {
    id: 'dragonborn',
    label: 'دراگون‌بورن',
    tagline: 'دلیر، پرصلابت و زاده شعله اژدها',
    bonuses: { STR: 2, CHA: 1 },
    traits: ['نفس آتشین (محدود)', 'اراده آهنین در برابر تهدید'],
  },
];

export const DEFAULT_DND_CLASSES: RpgClassDef[] = [
  {
    id: 'fighter',
    label: 'جنگجو',
    tagline: 'استاد نبرد تن‌به‌تن و مدیریت خطر در خط مقدم',
    primaryAbility: 'STR',
    startingBonuses: ['پایداری بالا در رویارویی مستقیم', 'مهارت در شکستن موانع سنگین'],
    recommendedBase: { STR: 15, DEX: 12, CON: 14, INT: 8, WIS: 12, CHA: 10 },
  },
  {
    id: 'rogue',
    label: 'سرک‌کش (یاغی)',
    tagline: 'استاد مخفی‌کاری، باز کردن قفل و یافتن تله‌ها',
    primaryAbility: 'DEX',
    startingBonuses: ['کشف سریع تله‌های پنهان', 'برتری در حرکت مخفیانه'],
    recommendedBase: { STR: 8, DEX: 15, CON: 12, INT: 14, WIS: 10, CHA: 13 },
  },
  {
    id: 'wizard',
    label: 'جادوگر',
    tagline: 'تحلیلگر طومارها، طلسم‌های باستانی و نشانه‌های مرموز',
    primaryAbility: 'INT',
    startingBonuses: ['خواندن کتیبه‌های کهن', 'تشخیص هاله‌های جادویی'],
    recommendedBase: { STR: 8, DEX: 12, CON: 13, INT: 15, WIS: 14, CHA: 10 },
  },
  {
    id: 'cleric',
    label: 'روحانی',
    tagline: 'حافظ تیم، شفادهنده و تکیه‌گاه اعتماد میان همراهان',
    primaryAbility: 'WIS',
    startingBonuses: ['کاهش خستگی و استرس گروه', 'شهود قوی در تشخیص دروغ'],
    recommendedBase: { STR: 12, DEX: 8, CON: 14, INT: 10, WIS: 15, CHA: 13 },
  },
];

export const DND_CHARACTER_CREATION_CONFIG: ScenarioCharacterCreationConfig = {
  enabled: true,
  defaultName: 'کایدن تورن',
  pointBuyBudget: 27,
  baseScoreMin: 8,
  baseScoreMax: 15,
  races: DEFAULT_DND_RACES,
  classes: DEFAULT_DND_CLASSES,
};

export interface CharacterCreationSelection {
  customName: string;
  raceId: string;
  classId: string;
  baseStats: RpgAbilityScores;
}

export function calculateAbilityModifier(score: number): number {
  return Math.floor((score - 10) / 2);
}

export function formatModifier(mod: number): string {
  return mod >= 0 ? `+${mod}` : `${mod}`;
}

export function calculatePointBuySpent(
  baseStats: RpgAbilityScores,
  config: ScenarioCharacterCreationConfig = DND_CHARACTER_CREATION_CONFIG
): number {
  let spent = 0;
  for (const key of ABILITY_KEYS) {
    const val = Math.max(config.baseScoreMin, Math.min(config.baseScoreMax, Math.round(baseStats[key])));
    spent += DND_POINT_BUY_COSTS[val] ?? Math.max(0, val - 8);
  }
  return spent;
}

export function createDefaultCharacterSelection(
  config: ScenarioCharacterCreationConfig
): CharacterCreationSelection {
  const firstRace = config.races[0];
  const firstClass = config.classes[0];
  return {
    customName: config.defaultName,
    raceId: firstRace.id,
    classId: firstClass.id,
    baseStats: { ...firstClass.recommendedBase },
  };
}

export function buildPlayerCharacterProfile(
  config: ScenarioCharacterCreationConfig,
  selection: CharacterCreationSelection
): PlayerCharacterProfile {
  const race = config.races.find((r) => r.id === selection.raceId) ?? config.races[0];
  const cls = config.classes.find((c) => c.id === selection.classId) ?? config.classes[0];

  const baseStats = { ...selection.baseStats };
  for (const key of ABILITY_KEYS) {
    baseStats[key] = Math.max(
      config.baseScoreMin,
      Math.min(config.baseScoreMax, Math.round(baseStats[key] ?? 10))
    );
  }

  const finalStats: RpgAbilityScores = {
    STR: baseStats.STR + (race.bonuses.STR ?? 0),
    DEX: baseStats.DEX + (race.bonuses.DEX ?? 0),
    CON: baseStats.CON + (race.bonuses.CON ?? 0),
    INT: baseStats.INT + (race.bonuses.INT ?? 0),
    WIS: baseStats.WIS + (race.bonuses.WIS ?? 0),
    CHA: baseStats.CHA + (race.bonuses.CHA ?? 0),
  };

  const modifiers: Record<AbilityKey, number> = {
    STR: calculateAbilityModifier(finalStats.STR),
    DEX: calculateAbilityModifier(finalStats.DEX),
    CON: calculateAbilityModifier(finalStats.CON),
    INT: calculateAbilityModifier(finalStats.INT),
    WIS: calculateAbilityModifier(finalStats.WIS),
    CHA: calculateAbilityModifier(finalStats.CHA),
  };

  const cleanName = selection.customName.trim() || config.defaultName;

  return {
    customName: cleanName,
    raceId: race.id,
    raceLabel: race.label,
    classId: cls.id,
    classLabel: cls.label,
    baseStats,
    raceBonuses: { ...race.bonuses },
    finalStats,
    modifiers,
    traits: [...race.traits, ...cls.startingBonuses],
  };
}

/**
 * Applies the selected Race, Class, and Ability Scores to the player's ActorState
 * and deep profile so the choice affects real gameplay mechanics (stealth, persuasion,
 * composure, fatigue resilience, analytical reasoning, etc.).
 */
export function applyPlayerCharacterProfileToSession(
  session: GameSession,
  profile: PlayerCharacterProfile
): void {
  const player = session.actors.find((a) => a.id === session.activeActorId);
  if (!player) return;

  session.playerCharacterProfile = profile;
  player.name = profile.customName;
  player.roleTitle = `${profile.raceLabel} · ${profile.classLabel}`;
  const statLine = ABILITY_KEYS.map(
    (k) => `${ABILITY_LABELS[k]} ${profile.finalStats[k]} (${formatModifier(profile.modifiers[k])})`
  ).join('، ');
  player.backstory = `ماجراجوی ${profile.raceLabel} با کلاس ${profile.classLabel}. ویژگی‌ها: ${statLine}. ویژگی‌های خاص: ${profile.traits.join('، ')}.`;

  // Wire real numeric gameplay stats into personality & deepProfile!
  player.personality = {
    ...player.personality,
    boldness: clampMetric(45 + profile.modifiers.STR * 9 + profile.modifiers.CON * 4),
    adaptability: clampMetric(45 + profile.modifiers.DEX * 10),
    caution: clampMetric(45 + profile.modifiers.WIS * 9),
    confidence: clampMetric(48 + profile.modifiers.CHA * 9),
    cooperation: clampMetric(45 + profile.modifiers.CHA * 7 + profile.modifiers.WIS * 4),
    riskTolerance: clampMetric(45 + profile.modifiers.STR * 6 + profile.modifiers.DEX * 5),
  };
  player.readiness = clampMetric(80 + profile.modifiers.CON * 5);

  if (player.decisionModel) {
    player.decisionModel.evidenceStyle =
      profile.modifiers.INT >= profile.modifiers.CHA && profile.modifiers.INT >= 2
        ? 'analytical'
        : profile.modifiers.WIS >= 2 || profile.modifiers.CHA >= 2
          ? 'intuitive'
          : 'opportunistic';
  }

  const dp = ensureActorDeepProfile(player);
  dp.physicalSocial.composure = clampMetric(55 + profile.modifiers.CON * 8 + profile.modifiers.WIS * 5);
  dp.physicalSocial.socialOpenness = clampMetric(48 + profile.modifiers.CHA * 10);
  dp.physicalSocial.intoxicationTolerance = clampMetric(45 + profile.modifiers.CON * 11);
  dp.physicalSocial.habits = [...profile.traits.slice(0, 3)];
  dp.revealedTraitsForPlayer = ['archetype', 'sensitivities', 'triggers'];

  // Slightly adapt stealth detection for high DEX/Halfling/Rogue characters
  if (profile.modifiers.DEX >= 2) {
    session.domainRules.stealthDetectionBase = Math.max(
      10,
      session.domainRules.stealthDetectionBase - profile.modifiers.DEX * 2
    );
  }
  // Slightly boost initial operational readiness for strong STR/CON heroes
  const opsRes = session.resources.find(
    (r) => r.ownerId === session.activeFactionId && r.category === 'operational'
  );
  if (opsRes && (profile.modifiers.CON >= 2 || profile.modifiers.STR >= 3)) {
    const bonus = profile.modifiers.CON >= 2 && profile.modifiers.STR >= 2 ? 2 : 1;
    opsRes.maxCapacity += bonus;
    opsRes.currentAmount += bonus;
  }

  // Personalize Turn-0 intro text to reflect player's chosen hero!
  if (session.eventLog[0]) {
    session.eventLog[0].narrativeText = `${profile.customName} (${profile.raceLabel} · ${profile.classLabel}) پا به میدان می‌گذارد.\n\n${session.eventLog[0].narrativeText}`;
  }
}
