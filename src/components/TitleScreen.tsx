import { useEffect, useRef, useState } from 'react';
import {
  Upload,
  Play,
  RotateCcw,
  Wand2,
  Pencil,
  Trash2,
  KeyRound,
  X,
  FolderOpen,
} from 'lucide-react';
import { TONE_LIST, TONE_META } from '../engine/tone';
import {
  buildPlayerCharacterProfile,
  createDefaultCharacterSelection,
  type CharacterCreationSelection,
} from '../engine/characterCreation';
import type {
  AIRouterConfig,
  AIUsageStats,
  GameSession,
  PlayerCharacterProfile,
  SaveSlotRecord,
  ScenarioBlueprint,
  StoryTone,
} from '../engine/types';
import { AISettingsPanel, CLINE_PROVIDER_PRESETS, type AIServerStatus } from './AISettingsPanel';
import { CharacterCreationPanel } from './CharacterCreationPanel';
import { ToneEmblem } from './ToneEmblem';

interface TitleScreenProps {
  scenarios: ScenarioBlueprint[];
  selectedScenarioId: string;
  onSelectScenario: (id: string) => void;
  tone: StoryTone;
  onSelectTone: (tone: StoryTone) => void;
  onStartScenario: (scenarioId: string, playerCharacterProfile?: PlayerCharacterProfile) => void;
  savedAutoSession: GameSession | null;
  onResumeAuto: () => void;
  saveSlots: SaveSlotRecord[];
  onLoadSlot: (slot: SaveSlotRecord) => void;
  onImportJsonFile: (file: File) => void;
  importError?: string;
  onOpenScenarioStudio: () => void;
  hasWizardDraft?: boolean;
  onEditCustomScenario?: (scenario: ScenarioBlueprint) => void;
  onDeleteCustomScenario?: (scenarioId: string) => void;
  aiConfig: AIRouterConfig;
  onUpdateAiConfig: (next: AIRouterConfig) => void;
  usage: AIUsageStats;
  onResetUsage: () => Promise<void>;
  serverStatus: AIServerStatus | null;
}

const CATEGORY_LABELS: Record<ScenarioBlueprint['category'], string> = {
  investigation: 'پرونده پلیسی',
  conflict_strategy: 'تعارض و استراتژی',
  heist_crime: 'سرقت و کمدی',
  survival_mystery: 'بقا و معما',
};

const DIFFICULTY_LABELS: Record<ScenarioBlueprint['difficulty'], string> = {
  easy: 'ساده',
  normal: 'متعادل',
  hard: 'چالش‌برانگیز',
};

export function TitleScreen({
  scenarios,
  selectedScenarioId,
  onSelectScenario,
  tone,
  onSelectTone,
  onStartScenario,
  savedAutoSession,
  onResumeAuto,
  saveSlots,
  onLoadSlot,
  onImportJsonFile,
  importError,
  onOpenScenarioStudio,
  hasWizardDraft,
  onEditCustomScenario,
  onDeleteCustomScenario,
  aiConfig,
  onUpdateAiConfig,
  usage,
  onResetUsage,
  serverStatus,
}: TitleScreenProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [showAiModal, setShowAiModal] = useState(false);
  const [openLoadDrawerForId, setOpenLoadDrawerForId] = useState<string | null>(null);
  const [charSelections, setCharSelections] = useState<Record<string, CharacterCreationSelection>>({});

  const selected = scenarios.find((s) => s.id === selectedScenarioId) ?? scenarios[0];
  const toneInfo = TONE_META[tone];
  const activeCharConfig = selected.characterCreation?.enabled ? selected.characterCreation : null;
  const activeCharSelection = activeCharConfig
    ? (charSelections[selected.id] ?? createDefaultCharacterSelection(activeCharConfig))
    : null;

  const triggerStart = (scenarioId: string) => {
    const targetSc = scenarios.find((s) => s.id === scenarioId);
    if (targetSc?.characterCreation?.enabled) {
      const sel =
        charSelections[targetSc.id] ??
        createDefaultCharacterSelection(targetSc.characterCreation);
      const profile = buildPlayerCharacterProfile(targetSc.characterCreation, sel);
      onStartScenario(scenarioId, profile);
      return;
    }
    onStartScenario(scenarioId);
  };

  const isCustomProviderActive =
    aiConfig.defaultProvider === 'custom_openai' ||
    aiConfig.roleRoutes.game_director === 'custom_openai';
  const isRuleOnly =
    aiConfig.defaultProvider === 'rule_engine' &&
    aiConfig.roleRoutes.game_director === 'rule_engine';
  const presetLabel =
    CLINE_PROVIDER_PRESETS.find((p) => p.id === aiConfig.customProvider.providerPreset)?.label ??
    'API سفارشی';
  const activeAiSummary = isCustomProviderActive
    ? `${presetLabel} · ${aiConfig.customProvider.modelName || 'Custom'}`
    : isRuleOnly
      ? 'موتور قوانین داخلی'
      : 'جمینی اقتصادی سرور';

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && showAiModal) {
        setShowAiModal(false);
        return;
      }
      if (showAiModal) return;
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLButtonElement ||
        (e.target instanceof HTMLElement && e.target.closest('button, details, summary, [role="dialog"]'))
      ) {
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        triggerStart(selected.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [charSelections, onStartScenario, scenarios, selected.id, showAiModal]);

  return (
    <main className="tone-atmosphere min-h-screen w-full relative flex flex-col justify-between px-4 py-8 sm:px-6 md:px-12 lg:px-16">
      <div className="tone-vignette fixed inset-0 z-0" aria-hidden="true" />

      <div className="relative z-10 max-w-6xl w-full mx-auto flex flex-col gap-8 my-auto">
        {/* Top Tone Selector, AI API Config Button & Identity Lockup */}
        <header className="flex flex-col lg:flex-row lg:items-end justify-between gap-5 pb-6 border-b border-[var(--border-hairline)]">
          <div className="flex items-center gap-4">
            <div className="text-[var(--text-primary)] shrink-0">
              <ToneEmblem tone={tone} size={50} />
            </div>
            <div>
              <h1 className="tone-heading text-3xl sm:text-4xl md:text-5xl font-bold leading-tight text-[var(--text-primary)]">
                اتاق فرار هوش مصنوعی
              </h1>
              <p className="text-sm md:text-base text-[var(--text-secondary)] mt-1">
                آزادی عمل نامحدود در تصمیم‌گیری، با محدودیت‌های واقعی منابع، زمان و دانایی
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 self-start lg:self-auto">
            <button
              type="button"
              onClick={() => setShowAiModal(true)}
              aria-expanded={showAiModal}
              className="px-3.5 py-2 text-xs sm:text-sm font-medium tone-elevated hover:border-[var(--accent)] text-[var(--text-primary)] flex items-center gap-2 cursor-pointer transition-colors"
            >
              <KeyRound size={15} className="text-[var(--accent)] shrink-0" />
              <span>تنظیمات API هوش مصنوعی</span>
              <span className="text-[11px] text-[var(--text-muted)] hidden sm:inline">
                ({activeAiSummary})
              </span>
            </button>

            <div
              role="group"
              aria-label="انتخاب حال‌وهوای داستان"
              className="flex items-center gap-1 p-1 tone-subtle shrink-0"
            >
              {TONE_LIST.map((t) => {
                const active = tone === t;
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => onSelectTone(t)}
                    aria-pressed={active}
                    className={`px-3.5 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {TONE_META[t].shortLabel}
                  </button>
                );
              })}
            </div>
          </div>
        </header>

        {/* Main 2-column stage */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          {/* Left/Primary Scenario Selector */}
          <section
            aria-label="انتخاب سناریو"
            className="lg:col-span-7 flex flex-col gap-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <h2 className="text-sm font-medium text-[var(--text-secondary)]">
                  سناریوهای ثبت‌شده در بانک محلی
                </h2>
                <span className="text-xs text-[var(--text-muted)] tabular-nums">
                  {scenarios.length} پرونده آماده اجرا
                </span>
              </div>

              <button
                type="button"
                onClick={onOpenScenarioStudio}
                className="px-3.5 py-1.5 text-xs font-semibold tone-elevated hover:border-[var(--border-strong)] text-[var(--text-primary)] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Wand2 size={14} />
                <span>
                  {hasWizardDraft
                    ? 'ادامه پیش‌نویس / بارگذاری سناریو'
                    : 'ساخت یا بارگذاری سناریو'}
                </span>
              </button>
            </div>

            <div className="flex flex-col gap-3.5">
              {scenarios.map((sc) => {
                const isSelected = sc.id === selected.id;
                const isCustom = sc.id.startsWith('custom_');
                const matchingAuto =
                  savedAutoSession && savedAutoSession.scenarioId === sc.id
                    ? savedAutoSession
                    : null;
                const matchingSlots = saveSlots.filter((slot) => slot.session.scenarioId === sc.id);
                const isLoadOpen = isSelected && openLoadDrawerForId === sc.id;

                return (
                  <div
                    key={sc.id}
                    data-selected={isSelected ? 'true' : 'false'}
                    className={`rounded-[var(--card-radius)] transition-all duration-200 ${
                      isSelected
                        ? 'selected-scenario-card'
                        : 'tone-surface hover:bg-[var(--bg-surface-elevated)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectScenario(sc.id);
                        if (openLoadDrawerForId && openLoadDrawerForId !== sc.id) {
                          setOpenLoadDrawerForId(null);
                        }
                      }}
                      aria-pressed={isSelected}
                      className="w-full text-right p-5 cursor-pointer"
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div className="flex flex-wrap items-baseline gap-2.5">
                          <h3 className="tone-heading text-2xl font-semibold text-[var(--text-primary)]">
                            {sc.title}
                          </h3>
                          <span className="text-xs font-medium text-[var(--accent)] whitespace-nowrap shrink-0">
                            · {sc.genreLabel ?? CATEGORY_LABELS[sc.category]}
                          </span>
                        </div>
                        <span className="text-xs text-[var(--text-muted)] whitespace-nowrap shrink-0">
                          سال <span className="font-mono tabular-nums ltr-nums">{sc.storyYear ?? 2026}</span> ·{' '}
                          {DIFFICULTY_LABELS[sc.difficulty]} ·{' '}
                          <span className="tabular-nums">{sc.totalTimeMinutes}</span> دقیقه
                        </span>
                      </div>
                      <p className="text-sm text-[var(--text-secondary)] mt-2 leading-relaxed">
                        {sc.subtitle}
                      </p>
                      <p className="text-xs text-[var(--text-muted)] mt-2.5">
                        {sc.eraLabel ?? sc.storyYear ?? 2026} · {sc.factions.length} گروه ·{' '}
                        {sc.actors.length} شخصیت · {sc.tasks.length} مأموریت
                      </p>
                    </button>

                    {/* Expanded Inline Load + Start Strip Directly Underneath Selected Scenario */}
                    {isSelected && (
                      <div className="px-5 py-3.5 border-t border-[var(--accent)]/30 bg-[var(--bg-surface)]/80 flex flex-col gap-3 rounded-b-[var(--card-radius)]">
                        <div className="flex flex-wrap items-center justify-between gap-2.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => triggerStart(sc.id)}
                              className="px-4 py-2 text-xs sm:text-sm font-semibold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] rounded-md flex items-center gap-1.5 cursor-pointer transition-colors"
                            >
                              <Play size={14} />
                              <span>شروع</span>
                            </button>

                            <button
                              type="button"
                              aria-expanded={isLoadOpen}
                              onClick={() =>
                                setOpenLoadDrawerForId((cur) => (cur === sc.id ? null : sc.id))
                              }
                              className="px-4 py-2 text-xs sm:text-sm font-medium tone-elevated hover:border-[var(--accent)] text-[var(--text-primary)] flex items-center gap-1.5 cursor-pointer transition-colors"
                            >
                              <FolderOpen size={14} />
                              <span>بارگذاری (Load)</span>
                            </button>
                          </div>

                          {isCustom && (onEditCustomScenario || onDeleteCustomScenario) && (
                            <div className="flex items-center gap-3 text-xs">
                              {onEditCustomScenario && (
                                <button
                                  type="button"
                                  onClick={() => onEditCustomScenario(sc)}
                                  className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1 cursor-pointer"
                                >
                                  <Pencil size={12} />
                                  <span>ویرایش در استودیو</span>
                                </button>
                              )}
                              {onDeleteCustomScenario && (
                                <button
                                  type="button"
                                  onClick={() => onDeleteCustomScenario(sc.id)}
                                  className="text-[var(--text-muted)] hover:text-[var(--danger)] flex items-center gap-1 cursor-pointer"
                                >
                                  <Trash2 size={12} />
                                  <span>حذف</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>

                        {isLoadOpen && (
                          <div className="tone-subtle p-3 flex flex-col gap-2 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-medium text-[var(--text-primary)]">
                                گزینه‌های بارگذاری برای «{sc.title}»
                              </span>
                              <button
                                type="button"
                                onClick={() => fileRef.current?.click()}
                                className="px-3 py-1.5 text-xs tone-surface hover:border-[var(--border-strong)] text-[var(--text-primary)] flex items-center gap-1.5 cursor-pointer"
                              >
                                <Upload size={13} />
                                <span>انتخاب فایل ذخیره (.json)</span>
                              </button>
                            </div>

                            {matchingAuto && (
                              <button
                                type="button"
                                onClick={onResumeAuto}
                                className="w-full text-right px-3 py-2 tone-surface hover:border-[var(--accent)] flex items-center justify-between gap-2 cursor-pointer"
                              >
                                <span className="flex items-center gap-1.5 text-[var(--text-primary)] font-medium">
                                  <RotateCcw size={13} className="text-[var(--accent)]" />
                                  <span>ادامه آخرین ذخیره خودکار</span>
                                </span>
                                <span className="text-[var(--text-muted)] tabular-nums">
                                  نوبت {matchingAuto.turn} · فصل {matchingAuto.chapter}
                                </span>
                              </button>
                            )}

                            {matchingSlots.map((slot) => (
                              <button
                                key={slot.id}
                                type="button"
                                onClick={() => onLoadSlot(slot)}
                                className="w-full text-right px-3 py-2 tone-surface hover:border-[var(--accent)] flex items-center justify-between gap-2 cursor-pointer"
                              >
                                <span className="text-[var(--text-primary)] font-medium">
                                  {slot.name}
                                </span>
                                <span className="text-[var(--text-muted)] tabular-nums">
                                  نوبت {slot.turn} · فصل {slot.chapter}
                                </span>
                              </button>
                            ))}

                            {!matchingAuto && matchingSlots.length === 0 && (
                              <p className="text-[var(--text-muted)]">
                                هنوز ذخیره‌ای برای این سناریو در مرورگر ثبت نشده است؛ می‌توانید فایل ذخیره JSON خود را از سیستم بارگذاری کنید.
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Right/Tone Preview & Start Controls */}
          <aside className="lg:col-span-5 tone-surface p-6 flex flex-col justify-between gap-6">
            <div className="flex flex-col gap-4">
              <div className="text-xs text-[var(--text-muted)]">
                پیش‌نمایش روایت در حال‌وهوای {toneInfo.shortLabel} · {toneInfo.moodDescriptor}
              </div>
              <div className="flex flex-wrap items-baseline gap-2.5">
                <h2 className="tone-heading text-3xl font-bold text-[var(--text-primary)]">
                  {selected.title}
                </h2>
                <span className="text-sm font-medium text-[var(--accent)] whitespace-nowrap">
                  · {selected.genreLabel ?? CATEGORY_LABELS[selected.category]}
                </span>
              </div>
              <p className="text-[15px] text-[var(--text-secondary)] leading-8">
                {selected.introByTone[tone]}
              </p>
              <div className="pt-3 border-t border-[var(--border-hairline)] text-xs text-[var(--text-muted)] leading-6">
                سال وقوع: <span className="font-mono tabular-nums ltr-nums">{selected.storyYear ?? 2026}</span> ({selected.eraLabel ?? 'دوره داستان'})
                <br />
                محیط: {selected.setting}
                <br />
                موتور AI فعال: <span className="text-[var(--text-primary)] font-medium">{activeAiSummary}</span>
              </div>

              {activeCharConfig && activeCharSelection && (
                <CharacterCreationPanel
                  config={activeCharConfig}
                  selection={activeCharSelection}
                  onChange={(next) =>
                    setCharSelections((prev) => ({
                      ...prev,
                      [selected.id]: next,
                    }))
                  }
                />
              )}
            </div>

            <div className="flex flex-col gap-3">
              <button
                type="button"
                data-start="true"
                onClick={() => triggerStart(selected.id)}
                className="w-full py-3.5 px-6 rounded-lg font-semibold text-base bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <Play size={18} />
                <span>شروع بازی</span>
              </button>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {savedAutoSession && (
                  <button
                    type="button"
                    onClick={onResumeAuto}
                    className="py-2.5 px-4 text-sm font-medium tone-elevated text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw size={15} />
                    <span>ادامه نوبت {savedAutoSession.turn}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className={`py-2.5 px-4 text-sm font-medium tone-elevated text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap ${
                    savedAutoSession ? '' : 'sm:col-span-2'
                  }`}
                >
                  <Upload size={15} />
                  <span>بارگذاری فایل ذخیره</span>
                </button>
              </div>

              <input
                ref={fileRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                aria-label="انتخاب فایل ذخیره JSON"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onImportJsonFile(file);
                  e.target.value = '';
                }}
              />

              {importError && (
                <p role="alert" className="text-xs text-[var(--danger)]">
                  {importError}
                </p>
              )}
            </div>
          </aside>
        </div>

        {/* Quiet bottom control hint */}
        <footer className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-[var(--border-hairline)] text-xs text-[var(--text-muted)]">
          <span>کلید Enter شروع سریع · تغییر لحن زنده در طول بازی · تنظیم API از صفحه اول</span>
          <span>نسخه موتور ۲.۰ · ذخیره محلی بدون دیتابیس</span>
        </footer>
      </div>

      {/* First-Screen Cline-Style AI Configuration Modal */}
      {showAiModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="تنظیمات API و هوش مصنوعی"
        >
          <div className="w-full max-w-5xl max-h-[90vh] overflow-y-auto tone-surface border-[var(--border-strong)] p-4 sm:p-6 flex flex-col gap-4 my-auto">
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
              <div>
                <h2 className="tone-heading text-2xl sm:text-3xl font-bold text-[var(--text-primary)]">
                  تنظیمات API و هوش مصنوعی (ساختار Cline)
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  قبل از شروع سناریو می‌توانید ارائه‌دهنده، کلید API شخصی و مدل را تنظیم کنید.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAiModal(false)}
                aria-label="بستن پنجره تنظیمات هوش مصنوعی"
                className="p-2 rounded-md tone-subtle hover:border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
              >
                <X size={18} />
              </button>
            </div>

            <AISettingsPanel
              config={aiConfig}
              onUpdateConfig={onUpdateAiConfig}
              usage={usage}
              onResetUsage={onResetUsage}
              serverStatus={serverStatus}
              compactOnTitle
            />

            <div className="flex justify-end pt-2 border-t border-[var(--border-hairline)]">
              <button
                type="button"
                onClick={() => setShowAiModal(false)}
                className="px-5 py-2 text-sm font-semibold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] rounded-md cursor-pointer"
              >
                ذخیره و بازگشت به صفحه اصلی
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
