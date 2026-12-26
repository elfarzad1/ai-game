import { Minus, Plus, RotateCcw, Sparkles } from 'lucide-react';
import {
  ABILITY_KEYS,
  ABILITY_LABELS,
  DND_POINT_BUY_COSTS,
  calculateAbilityModifier,
  calculatePointBuySpent,
  createDefaultCharacterSelection,
  formatModifier,
  type CharacterCreationSelection,
} from '../engine/characterCreation';
import type {
  AbilityKey,
  RpgRaceDef,
  ScenarioCharacterCreationConfig,
} from '../engine/types';

interface CharacterCreationPanelProps {
  config: ScenarioCharacterCreationConfig;
  selection: CharacterCreationSelection;
  onChange: (next: CharacterCreationSelection) => void;
}

function formatRaceBonusesShort(bonuses: RpgRaceDef['bonuses']): string {
  const entries = ABILITY_KEYS.filter((k) => (bonuses[k] ?? 0) > 0);
  if (entries.length === ABILITY_KEYS.length) {
    return '+۱ همه';
  }
  return entries.map((k) => `+${bonuses[k]} ${ABILITY_LABELS[k]}`).join(' · ');
}

export function CharacterCreationPanel({
  config,
  selection,
  onChange,
}: CharacterCreationPanelProps) {
  const selectedRace =
    config.races.find((r) => r.id === selection.raceId) ?? config.races[0];
  const selectedClass =
    config.classes.find((c) => c.id === selection.classId) ?? config.classes[0];

  const spent = calculatePointBuySpent(selection.baseStats, config);
  const remaining = config.pointBuyBudget - spent;

  const handleAdjustStat = (key: AbilityKey, delta: 1 | -1) => {
    const current = selection.baseStats[key];
    const target = current + delta;
    if (target < config.baseScoreMin || target > config.baseScoreMax) return;

    const currentCost = DND_POINT_BUY_COSTS[current] ?? Math.max(0, current - 8);
    const targetCost = DND_POINT_BUY_COSTS[target] ?? Math.max(0, target - 8);
    const diff = targetCost - currentCost;
    if (delta > 0 && remaining < diff) return;

    onChange({
      ...selection,
      baseStats: {
        ...selection.baseStats,
        [key]: target,
      },
    });
  };

  const handleSelectClass = (classId: string) => {
    const cls = config.classes.find((c) => c.id === classId);
    if (!cls) return;
    onChange({
      ...selection,
      classId: cls.id,
      baseStats: { ...cls.recommendedBase },
    });
  };

  const handleReset = () => {
    onChange(createDefaultCharacterSelection(config));
  };

  return (
    <div
      data-testid="character-creation-panel"
      className="pt-4 border-t border-[var(--border-hairline)] flex flex-col gap-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
          <Sparkles size={15} className="text-[var(--accent)] shrink-0" />
          <span>ساخت شخصیت (نژاد، کلاس و ویژگی‌ها)</span>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span
            data-testid="point-buy-remaining"
            className={`font-mono tabular-nums px-2 py-0.5 rounded border ${
              remaining === 0
                ? 'border-[var(--positive)]/40 bg-[var(--positive)]/10 text-[var(--positive)]'
                : 'border-[var(--accent)]/40 bg-[var(--accent)]/10 text-[var(--accent)]'
            }`}
          >
            امتیاز آزاد: {remaining} / {config.pointBuyBudget}
          </span>
          <button
            type="button"
            onClick={handleReset}
            title="بازنشانی ویژگی‌ها"
            className="p-1 rounded tone-subtle hover:border-[var(--border-strong)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <RotateCcw size={13} />
          </button>
        </div>
      </div>

      {/* Hero Name */}
      <label className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
        <span>نام قهرمان</span>
        <input
          type="text"
          data-testid="hero-name-input"
          value={selection.customName}
          onChange={(e) => onChange({ ...selection, customName: e.target.value })}
          placeholder={config.defaultName}
          maxLength={40}
          className="w-full px-3 py-2 text-sm rounded-md bg-[var(--bg-subtle)] border border-[var(--border-hairline)] focus:border-[var(--accent)] focus:outline-none text-[var(--text-primary)]"
        />
      </label>

      {/* Race Selector */}
      <div className="flex flex-col gap-1.5">
        <span className="text-xs text-[var(--text-secondary)]">انتخاب نژاد</span>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
          {config.races.map((race) => {
            const active = race.id === selectedRace.id;
            return (
              <button
                key={race.id}
                type="button"
                data-testid={`race-option-${race.id}`}
                aria-pressed={active}
                onClick={() => onChange({ ...selection, raceId: race.id })}
                className={`text-right px-2.5 py-2 rounded-md border transition-colors cursor-pointer flex flex-col gap-0.5 ${
                  active
                    ? 'border-[var(--accent)] bg-[var(--accent)]/12 text-[var(--text-primary)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] hover:border-[var(--border-strong)] text-[var(--text-secondary)]'
                }`}
              >
                <span className="text-xs font-semibold">{race.label}</span>
                <span className="text-[10px] text-[var(--text-muted)] leading-4">
                  {formatRaceBonusesShort(race.bonuses)}
                </span>
              </button>
            );
          })}
        </div>
        <p className="text-[11px] text-[var(--text-muted)] leading-5">
          <strong className="text-[var(--text-secondary)]">{selectedRace.label}:</strong>{' '}
          {selectedRace.tagline} ({selectedRace.traits.join('، ')})
        </p>
      </div>

      {/* Class Selector */}
      <div className="flex flex-col gap-1.5">
        <span className="text-xs text-[var(--text-secondary)]">انتخاب کلاس</span>
        <div className="grid grid-cols-2 gap-1.5">
          {config.classes.map((cls) => {
            const active = cls.id === selectedClass.id;
            return (
              <button
                key={cls.id}
                type="button"
                data-testid={`class-option-${cls.id}`}
                aria-pressed={active}
                onClick={() => handleSelectClass(cls.id)}
                className={`text-right px-2.5 py-2 rounded-md border transition-colors cursor-pointer flex flex-col gap-0.5 ${
                  active
                    ? 'border-[var(--accent)] bg-[var(--accent)]/12 text-[var(--text-primary)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] hover:border-[var(--border-strong)] text-[var(--text-secondary)]'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold">{cls.label}</span>
                  <span className="text-[10px] font-mono text-[var(--accent)] ltr-nums">
                    {cls.primaryAbility}
                  </span>
                </div>
                <span className="text-[10px] text-[var(--text-muted)] leading-4 line-clamp-1">
                  {cls.startingBonuses[0]}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Ability Scores (Point Buy) */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
          <span>امتیاز ویژگی‌ها (پایه + پاداش نژاد)</span>
          <span className="text-[10px] text-[var(--text-muted)]">محدوده پایه {config.baseScoreMin} تا {config.baseScoreMax}</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {ABILITY_KEYS.map((key) => {
            const base = selection.baseStats[key];
            const bonus = selectedRace.bonuses[key] ?? 0;
            const total = base + bonus;
            const mod = calculateAbilityModifier(total);
            const nextCost = DND_POINT_BUY_COSTS[base + 1] ?? 99;
            const curCost = DND_POINT_BUY_COSTS[base] ?? 0;
            const canInc = base < config.baseScoreMax && remaining >= nextCost - curCost;
            const canDec = base > config.baseScoreMin;

            return (
              <div
                key={key}
                data-testid={`ability-tile-${key}`}
                className="p-2 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] flex flex-col gap-1.5"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] font-medium text-[var(--text-primary)]">
                    {ABILITY_LABELS[key]}
                  </span>
                  <span className="text-[10px] font-mono text-[var(--text-muted)] ltr-nums">
                    {key}
                  </span>
                </div>

                <div className="flex items-baseline justify-between gap-1">
                  <span className="text-lg font-bold font-mono tabular-nums text-[var(--text-primary)] ltr-nums">
                    {total}
                  </span>
                  <span className="text-xs font-mono tabular-nums text-[var(--accent)] ltr-nums">
                    ({formatModifier(mod)})
                  </span>
                </div>

                <div className="flex items-center justify-between gap-1 pt-0.5 border-t border-[var(--border-hairline)]">
                  <button
                    type="button"
                    data-testid={`ability-dec-${key}`}
                    disabled={!canDec}
                    onClick={() => handleAdjustStat(key, -1)}
                    aria-label={`کاهش ${ABILITY_LABELS[key]}`}
                    className="p-1 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Minus size={11} />
                  </button>
                  <span className="text-[10px] font-mono tabular-nums text-[var(--text-muted)] ltr-nums">
                    {base}
                    {bonus > 0 ? `+${bonus}` : ''}
                  </span>
                  <button
                    type="button"
                    data-testid={`ability-inc-${key}`}
                    disabled={!canInc}
                    onClick={() => handleAdjustStat(key, 1)}
                    aria-label={`افزایش ${ABILITY_LABELS[key]}`}
                    className="p-1 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Plus size={11} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
