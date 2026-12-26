import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Download,
  FileUp,
  Play,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  Wand2,
  ShieldAlert,
} from 'lucide-react';
import {
  autoRepairDraftForSolvability,
  compileDraftToScenarioBlueprint,
  createEmptyWizardDraft,
  draftFromScenarioBlueprint,
  generateOfflineCharacters,
  generateOfflineKnowledgeMatrix,
  generateOfflinePlotBundle,
  getEraLabelForYear,
  getGenreRulePreset,
  mergeAICharacters,
  mergeAIKnowledgeMatrix,
  mergeAIPlotBundle,
  parseRawStoryTextToDraft,
  type KnowledgeAccessLevel,
  type ScenarioWizardDraft,
  type WizardActorEntry,
  type WizardKnowledgeRow,
} from '../engine/scenarioBuilder';
import { TONE_LIST, TONE_META } from '../engine/tone';
import { runScenarioSimulation, validateScenario } from '../engine/validator';
import { exportScenarioBlueprintAsJson, parseImportedJsonArtifact } from '../engine/storage';
import type {
  CanonFact,
  EvidenceRecord,
  FactionDef,
  ScenarioBlueprint,
  SimulationReport,
  StoryTone,
  ValidationReport,
} from '../engine/types';

export interface StudioAICallResult {
  text?: string;
  structuredJson?: Record<string, unknown>;
  providerUsed: string;
  error?: string;
}

interface ScenarioStudioViewProps {
  initialDraft: ScenarioWizardDraft;
  onDraftChange: (draft: ScenarioWizardDraft) => void;
  onSaveScenario: (scenario: ScenarioBlueprint, startImmediately: boolean) => void;
  onExitStudio: () => void;
  onCallAIForStudio: (
    wizardPhase: 'plot' | 'characters' | 'knowledge' | 'parse_text',
    prompt: string,
    context: Record<string, unknown>
  ) => Promise<StudioAICallResult>;
  activeScenarioProviderLabel: string;
}

type StepNumber = 1 | 2 | 3 | 4 | 5;

const STEPS: Array<{ num: StepNumber; label: string }> = [
  { num: 1, label: '۱. ژانر، سال و هسته' },
  { num: 2, label: '۲. خط روند، راز و نقشه' },
  { num: 3, label: '۳. شخصیت‌ها و حریف' },
  { num: 4, label: '۴. ماتریس دانایی' },
  { num: 5, label: '۵. تست ربات و ذخیره' },
];

const ACCESS_LABELS: Record<KnowledgeAccessLevel, string> = {
  knows_start: 'آگاه از ابتدا',
  conditional: 'افشای مشروط',
  blind_spot: 'نقطه کور / ناآگاه',
};

export function ScenarioStudioView({
  initialDraft,
  onDraftChange,
  onSaveScenario,
  onExitStudio,
  onCallAIForStudio,
  activeScenarioProviderLabel,
}: ScenarioStudioViewProps) {
  const [draft, setDraft] = useState<ScenarioWizardDraft>(initialDraft);
  const [step, setStep] = useState<StepNumber>(1);
  const [showImportPanel, setShowImportPanel] = useState(false);
  const [rawPasteText, setRawPasteText] = useState(initialDraft.rawSourceText ?? '');
  const [isGenerating, setIsGenerating] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | undefined>();
  const [errorNotice, setErrorNotice] = useState<string | undefined>();
  const [validationReport, setValidationReport] = useState<ValidationReport | null>(null);
  const [simulationReport, setSimulationReport] = useState<SimulationReport | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isFirstRenderRef = useRef(true);
  const onDraftChangeRef = useRef(onDraftChange);
  onDraftChangeRef.current = onDraftChange;

  const commitDraft = (updater: (prev: ScenarioWizardDraft) => ScenarioWizardDraft) => {
    setDraft((prev) => ({
      ...updater(prev),
      updatedAtIso: new Date().toISOString(),
    }));
  };

  useEffect(() => {
    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      return;
    }
    onDraftChangeRef.current(draft);
  }, [draft]);

  useEffect(() => {
    document.documentElement.dataset.tone = draft.tone;
  }, [draft.tone]);

  const genrePreset = useMemo(
    () => getGenreRulePreset(draft.tone, draft.difficulty, draft.storyYear),
    [draft.tone, draft.difficulty, draft.storyYear]
  );

  // Auto-run structural validation & 3-bot simulation when entering Step 5
  const runQualityGate = (targetDraft: ScenarioWizardDraft) => {
    const bp = compileDraftToScenarioBlueprint(targetDraft);
    const val = validateScenario(bp);
    const sim = runScenarioSimulation(bp);
    setValidationReport(val);
    setSimulationReport(sim);
    return { bp, val, sim };
  };

  useEffect(() => {
    if (step === 5) {
      runQualityGate(draft);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  const handleToneChange = (nextTone: StoryTone) => {
    const preset = getGenreRulePreset(nextTone, draft.difficulty, draft.storyYear);
    commitDraft((prev) => ({
      ...prev,
      tone: nextTone,
      category: preset.category,
    }));
  };

  const handleGeneratePlotAndMap = async (useOfflineOnly: boolean) => {
    setErrorNotice(undefined);
    setStatusNotice(undefined);
    if (!draft.title.trim() && !draft.corePremise.trim()) {
      setErrorNotice('لطفاً ابتدا عنوان یا خلاصه هسته سناریو را وارد کنید.');
      return;
    }

    if (useOfflineOnly) {
      const bundle = generateOfflinePlotBundle(draft);
      commitDraft((prev) => ({ ...prev, ...bundle, plotApproved: false }));
      setStatusNotice('ساختار کامل خط روند، حقیقت پنهان و نقشه مکان‌ها بدون مصرف سهمیه تولید شد.');
      setStep(2);
      return;
    }

    setIsGenerating(true);
    const res = await onCallAIForStudio(
      'plot',
      `عنوان: ${draft.title}\nفضا: ${draft.setting}\nهسته سناریو: ${draft.corePremise}`,
      {
        wizardPhase: 'plot',
        storyYear: draft.storyYear,
        eraLabel: draft.eraLabel,
        tone: draft.tone,
        hasOpponent: draft.hasOpponent,
        totalTimeMinutes: draft.totalTimeMinutes,
      }
    );
    setIsGenerating(false);

    if (res.structuredJson) {
      commitDraft((prev) => mergeAIPlotBundle(prev, res.structuredJson));
      setStatusNotice(`خط روند، راز پنهان و نقشه توسط «${res.providerUsed}» ساخته شد. اکنون آن را بررسی و اصلاح کنید.`);
      setStep(2);
      return;
    }

    // Graceful deterministic fallback if offline or API returned non-JSON
    const bundle = generateOfflinePlotBundle(draft);
    commitDraft((prev) => ({ ...prev, ...bundle, plotApproved: false }));
    setErrorNotice(
      res.error
        ? `${res.error} — برای جلوگیری از توقف کار، قالب پایه با موفقیت ساخته شد.`
        : 'خروجی هوش مصنوعی قالب استاندارد JSON نداشت؛ نسخه پایه قابل ویرایش آماده شد.'
    );
    setStep(2);
  };

  const handleGenerateCharacters = async (useOfflineOnly: boolean) => {
    setErrorNotice(undefined);
    setStatusNotice(undefined);

    if (useOfflineOnly) {
      const actors = generateOfflineCharacters(draft);
      commitDraft((prev) => ({ ...prev, actors }));
      setStatusNotice('شخصیت‌ها با نام انگلیسی استاندارد بدون مصرف سهمیه آماده شدند.');
      return;
    }

    setIsGenerating(true);
    const res = await onCallAIForStudio(
      'characters',
      `عنوان: ${draft.title}\nهسته: ${draft.corePremise}\nحریف هوشمند: ${draft.hasOpponent ? 'بله' : 'خیر'}`,
      {
        wizardPhase: 'characters',
        storyYear: draft.storyYear,
        locations: draft.locations.map((l) => ({ id: l.id, name: l.name })),
        canon: draft.canon.map((c) => ({ title: c.title, truth: c.truth })),
        hasOpponent: draft.hasOpponent,
      }
    );
    setIsGenerating(false);

    if (res.structuredJson) {
      commitDraft((prev) => mergeAICharacters(prev, res.structuredJson));
      setStatusNotice(`فهرست شخصیت‌ها توسط «${res.providerUsed}» طراحی شد.`);
      return;
    }

    commitDraft((prev) => ({ ...prev, actors: generateOfflineCharacters(prev) }));
    setErrorNotice(
      res.error
        ? `${res.error} — شخصیت‌های پیش‌فرض جایگزین شدند.`
        : 'تولید شخصیت با ساختار پیش‌فرض تکمیل شد.'
    );
  };

  const handleGenerateKnowledge = async (useOfflineOnly: boolean) => {
    setErrorNotice(undefined);
    setStatusNotice(undefined);

    if (useOfflineOnly) {
      const matrix = generateOfflineKnowledgeMatrix(draft);
      commitDraft((prev) => ({ ...prev, knowledgeMatrix: matrix }));
      setStatusNotice('ماتریس ۳ لایه محدودیت دانایی بدون مصرف سهمیه چیده شد.');
      return;
    }

    setIsGenerating(true);
    const res = await onCallAIForStudio(
      'knowledge',
      `بر اساس حقیقت پنهان، مکان‌ها و شخصیت‌ها، ماتریس محدودیت دانایی را تولید کن تا هیچ اسپویلی در شروع بازی نباشد.`,
      {
        wizardPhase: 'knowledge',
        storyYear: draft.storyYear,
        canon: draft.canon,
        locations: draft.locations.map((l) => ({ id: l.id, name: l.name })),
        actors: draft.actors.map((a) => ({
          id: a.id,
          name: a.name,
          kind: a.kind,
          roleTitle: a.roleTitle,
        })),
      }
    );
    setIsGenerating(false);

    if (res.structuredJson) {
      commitDraft((prev) => mergeAIKnowledgeMatrix(prev, res.structuredJson));
      setStatusNotice(`پیش‌نویس ماتریس دانایی توسط «${res.providerUsed}» آماده شد؛ اکنون آن را تکمیل کنید.`);
      return;
    }

    commitDraft((prev) => ({ ...prev, knowledgeMatrix: generateOfflineKnowledgeMatrix(prev) }));
    setErrorNotice(
      res.error
        ? `${res.error} — ماتریس پایه بدون مصرف سهمیه ساخته شد.`
        : 'ماتریس پایه آماده ویرایش شد.'
    );
  };

  const handleProcessRawText = async (useAI: boolean) => {
    setErrorNotice(undefined);
    setStatusNotice(undefined);
    if (!rawPasteText.trim()) {
      setErrorNotice('متن داستان یا فایل سناریو خالی است.');
      return;
    }

    const baseDraft = parseRawStoryTextToDraft(rawPasteText);
    if (!useAI) {
      commitDraft(() => baseDraft);
      setShowImportPanel(false);
      setStatusNotice('متن خام به ساختار کامل سناریو تبدیل شد و در ویزارد بارگذاری گردید.');
      setStep(2);
      return;
    }

    setIsGenerating(true);
    const res = await onCallAIForStudio('parse_text', rawPasteText, {
      wizardPhase: 'parse_text',
      storyYear: baseDraft.storyYear,
      tone: baseDraft.tone,
    });
    setIsGenerating(false);

    if (res.structuredJson) {
      const obj = res.structuredJson;
      const merged = mergeAIPlotBundle(
        {
          ...baseDraft,
          title: typeof obj.title === 'string' && obj.title.trim() ? obj.title : baseDraft.title,
          subtitle:
            typeof obj.subtitle === 'string' && obj.subtitle.trim()
              ? obj.subtitle
              : baseDraft.subtitle,
          setting:
            typeof obj.setting === 'string' && obj.setting.trim()
              ? obj.setting
              : baseDraft.setting,
        },
        obj
      );
      merged.actors = generateOfflineCharacters(merged);
      merged.knowledgeMatrix = generateOfflineKnowledgeMatrix(merged);
      commitDraft(() => merged);
      setShowImportPanel(false);
      setStatusNotice(`سناریو از متن خام توسط «${res.providerUsed}» استخراج شد؛ آن را بازبینی و تأیید کنید.`);
      setStep(2);
      return;
    }

    commitDraft(() => baseDraft);
    setShowImportPanel(false);
    setErrorNotice(
      res.error
        ? `${res.error} — متن با مفسر داخلی استخراج شد.`
        : 'متن خام با مفسر داخلی به سناریوی قابل ویرایش تبدیل شد.'
    );
    setStep(2);
  };

  const handleImportFile = (file: File) => {
    setErrorNotice(undefined);
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? '');
      if (file.name.toLowerCase().endsWith('.json')) {
        const parsed = parseImportedJsonArtifact(text);
        if (parsed.ok && parsed.kind === 'scenario' && parsed.scenario) {
          const importedDraft = draftFromScenarioBlueprint(parsed.scenario);
          commitDraft(() => importedDraft);
          setShowImportPanel(false);
          setStatusNotice(`فایل سناریو «${parsed.scenario.title}» با موفقیت وارد ویزارد شد.`);
          setStep(2);
          return;
        }
        setErrorNotice(parsed.error ?? 'ساختار فایل JSON سناریو معتبر نبود.');
        return;
      }

      // Plain text / markdown file
      setRawPasteText(text);
      const parsedDraft = parseRawStoryTextToDraft(text);
      commitDraft(() => parsedDraft);
      setShowImportPanel(false);
      setStatusNotice(`فایل متنی «${file.name}» خوانده شد و به ساختار ویزارد تبدیل گردید.`);
      setStep(2);
    };
    reader.readAsText(file);
  };

  const handleDownloadBlueprintJson = () => {
    const bp = compileDraftToScenarioBlueprint(draft);
    const blob = new Blob([exportScenarioBlueprintAsJson(bp)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${bp.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusNotice('فایل استاندارد طرح سناریو (.json) دانلود شد.');
  };

  const handleAutoRepair = () => {
    const fixed = autoRepairDraftForSolvability(draft);
    commitDraft(() => fixed);
    runQualityGate(fixed);
    setStatusNotice('ساختار مکان‌ها، مدارک، منابع و زمان سناریو به‌طور خودکار ترمیم شد.');
  };

  const handleFinalSave = (startImmediately: boolean) => {
    const bp = compileDraftToScenarioBlueprint(draft);
    const val = validateScenario(bp);
    if (!val.valid) {
      setValidationReport(val);
      setErrorNotice('هنوز خطای ساختاری حل‌نشده در سناریو وجود دارد؛ لطفاً گزینه «اصلاح خودکار» را بزنید یا خطا را برطرف کنید.');
      return;
    }
    onSaveScenario(bp, startImmediately);
  };

  // Detect Turn-0 spoilers in Step 4 Matrix
  const playerActor = draft.actors.find((a) => a.kind === 'player');
  const spoilerWarnings = useMemo(() => {
    if (!playerActor) return [];
    return draft.knowledgeMatrix.filter(
      (row) =>
        row.linkedCanonId &&
        row.isTrue &&
        row.actorAccess[playerActor.id] === 'knows_start'
    );
  }, [draft.knowledgeMatrix, playerActor]);

  return (
    <div className="tone-atmosphere min-h-screen flex flex-col relative">
      <div className="tone-vignette fixed inset-0 z-0" aria-hidden="true" />

      {/* Top Studio Header (3-Zone Contract, responsive on mobile) */}
      <header className="sticky top-0 z-30 bg-[var(--bg-canvas)]/95 border-b border-[var(--border-hairline)]">
        <div className="max-w-[1360px] mx-auto px-4 md:px-6 py-2.5 sm:py-0 sm:h-16 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <h1 className="tone-heading text-lg sm:text-xl md:text-2xl font-bold text-[var(--text-primary)] truncate">
              استودیوی ساخت و بارگذاری سناریو
            </h1>
            <span className="hidden xl:inline text-xs text-[var(--text-muted)] whitespace-nowrap">
              ذخیره پیش‌نویس خودکار · مدل تولید: {activeScenarioProviderLabel}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowImportPanel((v) => !v)}
              className="px-2.5 sm:px-3 py-1.5 text-xs font-medium tone-subtle hover:border-[var(--border-strong)] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <FileUp size={14} />
              <span>بارگذاری فایل یا متن خام</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const fresh = createEmptyWizardDraft(draft.tone);
                commitDraft(() => fresh);
                setRawPasteText('');
                setStep(1);
                setStatusNotice('پیش‌نویس جدید و خالی آماده شد.');
              }}
              className="px-2.5 sm:px-3 py-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] tone-subtle cursor-pointer whitespace-nowrap"
            >
              پیش‌نویس تازه
            </button>

            <button
              type="button"
              onClick={onExitStudio}
              className="px-3 sm:px-3.5 py-1.5 text-xs font-medium tone-elevated hover:border-[var(--border-strong)] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <ArrowRight size={14} />
              <span>بازگشت</span>
            </button>
          </div>
        </div>

        {/* 5-Step Progress Rail */}
        <nav
          aria-label="مراحل ساخت سناریو"
          className="max-w-[1360px] mx-auto px-4 md:px-6 pb-3 flex items-center gap-2 overflow-x-auto"
        >
          {STEPS.map((s) => {
            const active = step === s.num;
            return (
              <button
                key={s.num}
                type="button"
                onClick={() => setStep(s.num)}
                aria-current={active ? 'step' : undefined}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
                  active
                    ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-transparent'
                    : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:text-[var(--text-primary)]'
                }`}
              >
                {s.label}
              </button>
            );
          })}
        </nav>
      </header>

      <main className="relative z-10 flex-1 max-w-[1360px] w-full mx-auto px-4 md:px-6 py-6 flex flex-col gap-6">
        {/* Raw Story / File Import Drawer */}
        {showImportPanel && (
          <section className="tone-surface p-5 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
              <div>
                <h2 className="tone-heading text-xl font-bold text-[var(--text-primary)]">
                  بارگذاری فایل سناریو (.json / .txt) یا متن خام داستان
                </h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  متن ایده یا فایل طرح سناریو را وارد کنید تا ساختار قابل ویرایش در تمام ۵ مرحله پر شود.
                </p>
              </div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-3.5 py-2 text-xs font-medium tone-elevated hover:border-[var(--border-strong)] flex items-center gap-1.5 cursor-pointer"
              >
                <FileUp size={14} />
                <span>انتخاب فایل از کامپیوتر</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,.txt,.md,application/json,text/plain"
                className="hidden"
                aria-label="فایل سناریو برای بارگذاری"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleImportFile(f);
                  e.target.value = '';
                }}
              />
            </div>

            <textarea
              rows={4}
              value={rawPasteText}
              onChange={(e) => setRawPasteText(e.target.value)}
              placeholder="متن خام داستان، سال وقوع، مکان‌ها یا گره اصلی سناریو را اینجا بنویسید یا پیست کنید..."
              className="w-full p-3 text-sm bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded-md text-[var(--text-primary)]"
            />

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={isGenerating}
                onClick={() => void handleProcessRawText(true)}
                className="px-4 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-ink)] rounded-md flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Wand2 size={14} />
                <span>{isGenerating ? 'در حال استخراج...' : 'تحلیل متن خام با هوش مصنوعی'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleProcessRawText(false)}
                className="px-4 py-2 text-xs font-medium tone-subtle hover:border-[var(--border-strong)] cursor-pointer"
              >
                تبدیل سریع بدون مصرف سهمیه
              </button>
            </div>
          </section>
        )}

        {statusNotice && (
          <div role="status" className="tone-surface border-[var(--border-strong)] px-4 py-3 text-xs text-[var(--text-primary)]">
            {statusNotice}
          </div>
        )}

        {errorNotice && (
          <div role="alert" className="tone-surface border-[var(--danger)] px-4 py-3 text-xs text-[var(--danger)]">
            {errorNotice}
          </div>
        )}

        {/* STEP 1: Genre, Story Year, Core & AI Opponent Config */}
        {step === 1 && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-8 tone-surface p-6 flex flex-col gap-5">
              <div>
                <h2 className="tone-heading text-2xl font-bold text-[var(--text-primary)]">
                  گام اول: تعیین ژانر، سال وقوع و هسته سناریو
                </h2>
                <p className="text-xs text-[var(--text-muted)] mt-1">
                  هوش مصنوعی بر اساس ژانر و سال انتخابی شما فکر می‌کند، ابزارهای مجاز آن دوره را می‌چیند و قوانین را تنظیم می‌کند.
                </p>
              </div>

              {/* Genre Toggle */}
              <div className="flex flex-col gap-2">
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  ژانر و لحن اصلی سناریو
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {TONE_LIST.map((t) => {
                    const active = draft.tone === t;
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => handleToneChange(t)}
                        aria-pressed={active}
                        className={`p-3 text-right rounded-md border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-transparent'
                            : 'bg-[var(--bg-subtle)] text-[var(--text-primary)] border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <div className="text-sm font-bold">{TONE_META[t].shortLabel}</div>
                        <div className="text-[11px] opacity-85 mt-0.5">{TONE_META[t].moodDescriptor}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Core Inputs */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                <div className="md:col-span-6 flex flex-col gap-1.5">
                  <label htmlFor="wiz-title" className="text-xs text-[var(--text-secondary)]">
                    عنوان سناریو
                  </label>
                  <input
                    id="wiz-title"
                    type="text"
                    value={draft.title}
                    onChange={(e) => commitDraft((p) => ({ ...p, title: e.target.value }))}
                    placeholder="مثال: راز ایستگاه قطار ۱۹۸۴"
                    className="px-3 py-2 text-sm bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded-md text-[var(--text-primary)]"
                  />
                </div>

                <div className="md:col-span-3 flex flex-col gap-1.5">
                  <label htmlFor="wiz-year" className="text-xs text-[var(--text-secondary)]">
                    سال وقوع داستان
                  </label>
                  <input
                    id="wiz-year"
                    type="number"
                    min={1850}
                    max={2050}
                    value={draft.storyYear}
                    onChange={(e) => {
                      const yr = Number(e.target.value) || 2024;
                      commitDraft((p) => ({
                        ...p,
                        storyYear: yr,
                        eraLabel: getEraLabelForYear(yr),
                      }));
                    }}
                    className="px-3 py-2 text-sm font-mono tabular-nums ltr-nums bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded-md text-[var(--text-primary)]"
                  />
                </div>

                <div className="md:col-span-3 flex flex-col gap-1.5">
                  <label htmlFor="wiz-time" className="text-xs text-[var(--text-secondary)]">
                    مهلت کل (دقیقه)
                  </label>
                  <input
                    id="wiz-time"
                    type="number"
                    min={90}
                    max={600}
                    step={15}
                    value={draft.totalTimeMinutes}
                    onChange={(e) =>
                      commitDraft((p) => ({
                        ...p,
                        totalTimeMinutes: Math.max(90, Number(e.target.value) || 240),
                      }))
                    }
                    className="px-3 py-2 text-sm font-mono tabular-nums ltr-nums bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded-md text-[var(--text-primary)]"
                  />
                </div>

                <div className="md:col-span-7 flex flex-col gap-1.5">
                  <label htmlFor="wiz-setting" className="text-xs text-[var(--text-secondary)]">
                    فضا و لوکیشن کلی
                  </label>
                  <input
                    id="wiz-setting"
                    type="text"
                    value={draft.setting}
                    onChange={(e) => commitDraft((p) => ({ ...p, setting: e.target.value }))}
                    placeholder="مثال: ایستگاه راه‌آهن مه‌آلود در حاشیه شهر"
                    className="px-3 py-2 text-sm bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded-md text-[var(--text-primary)]"
                  />
                </div>

                <div className="md:col-span-5 flex flex-col gap-1.5">
                  <label htmlFor="wiz-diff" className="text-xs text-[var(--text-secondary)]">
                    درجه سختی
                  </label>
                  <select
                    id="wiz-diff"
                    value={draft.difficulty}
                    onChange={(e) =>
                      commitDraft((p) => ({
                        ...p,
                        difficulty: e.target.value as ScenarioBlueprint['difficulty'],
                      }))
                    }
                    className="px-3 py-2 text-sm bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded-md text-[var(--text-primary)]"
                  >
                    <option value="easy">ساده (منابع کافی)</option>
                    <option value="normal">متعادل (پیشنهادی)</option>
                    <option value="hard">چالش‌برانگیز (منابع فشرده)</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="wiz-core" className="text-xs text-[var(--text-secondary)]">
                  هسته سناریو (معما، تضاد اصلی و اتفاق آغازین)
                </label>
                <textarea
                  id="wiz-core"
                  rows={4}
                  value={draft.corePremise}
                  onChange={(e) => commitDraft((p) => ({ ...p, corePremise: e.target.value }))}
                  placeholder="توضیح دهید چه اتفاقی افتاده، چه چیزی مفقود یا پنهان است و بازیکن دقیقاً چه معمایی باید حل کند..."
                  className="p-3 text-sm bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded-md text-[var(--text-primary)] leading-6"
                />
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() => void handleGeneratePlotAndMap(false)}
                  className="px-5 py-2.5 text-sm font-semibold bg-[var(--accent)] text-[var(--accent-ink)] rounded-md flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Wand2 size={16} />
                  <span>
                    {isGenerating
                      ? 'در حال طراحی خط روند و نقشه...'
                      : 'تولید خط روند، حقیقت پنهان و نقشه با AI'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleGeneratePlotAndMap(true)}
                  className="px-4 py-2.5 text-xs font-medium tone-subtle hover:border-[var(--border-strong)] cursor-pointer"
                >
                  ساخت ساختار پایه بدون مصرف سهمیه
                </button>
              </div>
            </section>

            {/* Right Sidebar: Era + Genre Preset + Opponent Switch */}
            <aside className="lg:col-span-4 flex flex-col gap-4">
              <section className="tone-surface p-5 flex flex-col gap-3">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  قوانین خودکار موتور برای این ژانر و سال
                </h3>
                <p className="text-xs text-[var(--text-secondary)] leading-6">
                  {genrePreset.label} · {draft.eraLabel}
                </p>
                <p className="text-xs text-[var(--text-muted)] leading-6">{genrePreset.summary}</p>
                <div className="pt-2 border-t border-[var(--border-hairline)] grid grid-cols-2 gap-2 text-xs tabular-nums">
                  <div className="tone-subtle p-2.5">
                    <div className="text-[var(--text-muted)]">بودجه اولیه</div>
                    <div className="font-mono font-bold mt-0.5">{genrePreset.budgetAmount}</div>
                  </div>
                  <div className="tone-subtle p-2.5">
                    <div className="text-[var(--text-muted)]">ریسک لو رفتن</div>
                    <div className="font-mono font-bold mt-0.5">{genrePreset.domainRules.stealthDetectionBase}%</div>
                  </div>
                </div>
              </section>

              <section className="tone-surface p-5 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-[var(--text-primary)]">
                    حریف هوشمند (AI Opponent)
                  </h3>
                  <label className="flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.hasOpponent}
                      onChange={(e) =>
                        commitDraft((p) => ({ ...p, hasOpponent: e.target.checked }))
                      }
                      className="accent-[var(--accent)]"
                    />
                    <span>{draft.hasOpponent ? 'فعال' : 'تک‌تیمی'}</span>
                  </label>
                </div>

                <p className="text-xs text-[var(--text-muted)] leading-6">
                  در صورت فعال بودن، یک جریان رقیب با دانش ایزوله‌شده همزمان با شما برای کشف یا منحرف‌کردن مدارک اقدام می‌کند.
                </p>

                {draft.hasOpponent && (
                  <div className="flex flex-col gap-2.5 pt-2 border-t border-[var(--border-hairline)]">
                    <input
                      type="text"
                      value={draft.opponentFactionName}
                      onChange={(e) =>
                        commitDraft((p) => ({ ...p, opponentFactionName: e.target.value }))
                      }
                      placeholder="نام جناح رقیب"
                      aria-label="نام جناح رقیب"
                      className="px-3 py-1.5 text-xs bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded-md text-[var(--text-primary)]"
                    />
                    <select
                      aria-label="شخصیت رفتاری حریف هوشمند"
                      value={draft.opponentPersona}
                      onChange={(e) =>
                        commitDraft((p) => ({
                          ...p,
                          opponentPersona: e.target.value as NonNullable<FactionDef['aiPersona']>,
                        }))
                      }
                      className="px-3 py-1.5 text-xs bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded-md text-[var(--text-primary)]"
                    >
                      <option value="opportunistic">فرصت‌طلب و معامله‌گر</option>
                      <option value="cautious">محتاط و صبور</option>
                      <option value="aggressive">تهاجمی و سریع</option>
                      <option value="balanced">متعادل</option>
                    </select>
                  </div>
                )}
              </section>
            </aside>
          </div>
        )}

        {/* STEP 2: Bundled Plot Line + Hidden Canon + Locations & Evidence Map */}
        {step === 2 && (
          <div className="flex flex-col gap-6">
            <section className="tone-surface p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="tone-heading text-2xl font-bold text-[var(--text-primary)]">
                  گام دوم: بررسی، اصلاح و تأیید خط روند، حقیقت پنهان و نقشه
                </h2>
                <p className="text-xs text-[var(--text-muted)] mt-1">
                  تمام فصل‌ها، مکان‌ها، مدارک داخل اتاق‌ها و حقیقت مرجع (Canon) را همینجا ویرایش کنید و سپس تأیید نمایید.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() => void handleGeneratePlotAndMap(false)}
                  className="px-3 py-2 text-xs tone-subtle hover:border-[var(--border-strong)] flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw size={13} />
                  <span>بازتولید با AI</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    commitDraft((p) => ({ ...p, plotApproved: true }));
                    if (draft.actors.length === 0) {
                      commitDraft((p) => ({
                        ...p,
                        plotApproved: true,
                        actors: generateOfflineCharacters(p),
                      }));
                    }
                    setStep(3);
                  }}
                  className="px-4 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-ink)] rounded-md flex items-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 size={14} />
                  <span>تأیید خط روند و رفتن به کاراکترها</span>
                </button>
              </div>
            </section>

            {/* 1. Hidden Canon */}
            <section className="tone-surface p-5 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
                <h3 className="text-base font-bold text-[var(--text-primary)]">
                  الف) حقیقت مرجع پنهان (Canon · در بازی از بازیکن مخفی می‌ماند)
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    commitDraft((p) => ({
                      ...p,
                      canon: [
                        ...p.canon,
                        {
                          id: `can_${Date.now().toString(36)}`,
                          category: 'secret_link',
                          title: 'نکته پنهان تازه',
                          truth: '',
                        },
                      ],
                    }))
                  }
                  className="px-2.5 py-1 text-xs tone-subtle hover:border-[var(--border-strong)] flex items-center gap-1 cursor-pointer"
                >
                  <Plus size={12} />
                  <span>افزودن حقیقت</span>
                </button>
              </div>

              {draft.canon.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">
                  هنوز حقیقت مرجعی ثبت نشده است. از دکمه «بازتولید با AI» یا «افزودن حقیقت» استفاده کنید.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {draft.canon.map((fact, idx) => (
                    <div key={fact.id} className="tone-subtle p-3 flex flex-col gap-2">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={fact.title}
                          aria-label={`عنوان حقیقت ${idx + 1}`}
                          onChange={(e) =>
                            commitDraft((p) => ({
                              ...p,
                              canon: p.canon.map((c) =>
                                c.id === fact.id ? { ...c, title: e.target.value } : c
                              ),
                            }))
                          }
                          className="flex-1 px-2.5 py-1 text-xs font-semibold bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)]"
                        />
                        <select
                          aria-label={`دسته حقیقت ${idx + 1}`}
                          value={fact.category}
                          onChange={(e) =>
                            commitDraft((p) => ({
                              ...p,
                              canon: p.canon.map((c) =>
                                c.id === fact.id
                                  ? { ...c, category: e.target.value as CanonFact['category'] }
                                  : c
                              ),
                            }))
                          }
                          className="px-2 py-1 text-xs bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded text-[var(--text-secondary)]"
                        >
                          <option value="culprit">عامل اصلی</option>
                          <option value="motive">انگیزه</option>
                          <option value="timeline">زمان‌بندی</option>
                          <option value="false_lead">سرنخ انحرافی</option>
                          <option value="secret_link">رابطه پنهان</option>
                        </select>
                        <button
                          type="button"
                          aria-label={`حذف ${fact.title}`}
                          onClick={() =>
                            commitDraft((p) => ({
                              ...p,
                              canon: p.canon.filter((c) => c.id !== fact.id),
                            }))
                          }
                          className="p-1 text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                      <textarea
                        rows={3}
                        value={fact.truth}
                        aria-label={`متن حقیقت ${fact.title}`}
                        onChange={(e) =>
                          commitDraft((p) => ({
                            ...p,
                            canon: p.canon.map((c) =>
                              c.id === fact.id ? { ...c, truth: e.target.value } : c
                            ),
                          }))
                        }
                        className="p-2 text-xs bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded text-[var(--text-secondary)] leading-5"
                      />
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* 2. Locations & Evidence Map */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <section className="tone-surface p-5 flex flex-col gap-3">
                <div className="flex items-center justify-between pb-2 border-b border-[var(--border-hairline)]">
                  <h3 className="text-base font-bold text-[var(--text-primary)]">
                    ب) مکان‌های صحنه ({draft.locations.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      commitDraft((p) => ({
                        ...p,
                        locations: [
                          ...p.locations,
                          {
                            id: `loc_${p.locations.length + 1}_${Date.now().toString(36).slice(-2)}`,
                            name: `اتاق تازه ${p.locations.length + 1}`,
                            description: 'فضای جدید قابل بررسی.',
                            securityLevel: 2,
                            environmentalCondition: 'عادی',
                            connectedTo: p.locations[0] ? [p.locations[0].id] : [],
                          },
                        ],
                      }))
                    }
                    className="px-2.5 py-1 text-xs tone-subtle flex items-center gap-1 cursor-pointer"
                  >
                    <Plus size={12} />
                    <span>افزودن مکان</span>
                  </button>
                </div>

                <div className="flex flex-col gap-2.5">
                  {draft.locations.map((loc) => (
                    <div key={loc.id} className="tone-subtle p-3 flex flex-col gap-2">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={loc.name}
                          aria-label={`نام مکان ${loc.id}`}
                          onChange={(e) =>
                            commitDraft((p) => ({
                              ...p,
                              locations: p.locations.map((l) =>
                                l.id === loc.id ? { ...l, name: e.target.value } : l
                              ),
                            }))
                          }
                          className="flex-1 px-2.5 py-1 text-xs font-semibold bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)]"
                        />
                        <label className="text-[11px] text-[var(--text-muted)] flex items-center gap-1">
                          امنیت:
                          <input
                            type="number"
                            min={1}
                            max={5}
                            value={loc.securityLevel}
                            onChange={(e) =>
                              commitDraft((p) => ({
                                ...p,
                                locations: p.locations.map((l) =>
                                  l.id === loc.id
                                    ? { ...l, securityLevel: Math.min(5, Math.max(1, Number(e.target.value) || 1)) }
                                    : l
                                ),
                              }))
                            }
                            className="w-12 px-1.5 py-0.5 text-xs font-mono tabular-nums bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded"
                          />
                        </label>
                      </div>
                      <input
                        type="text"
                        value={loc.description}
                        aria-label={`توضیح مکان ${loc.name}`}
                        onChange={(e) =>
                          commitDraft((p) => ({
                            ...p,
                            locations: p.locations.map((l) =>
                              l.id === loc.id ? { ...l, description: e.target.value } : l
                            ),
                          }))
                        }
                        className="px-2.5 py-1 text-xs bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded text-[var(--text-secondary)]"
                      />
                    </div>
                  ))}
                </div>
              </section>

              <section className="tone-surface p-5 flex flex-col gap-3">
                <div className="flex items-center justify-between pb-2 border-b border-[var(--border-hairline)]">
                  <h3 className="text-base font-bold text-[var(--text-primary)]">
                    پ) مدارک و سرنخ‌های اتاق‌ها ({draft.evidence.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      commitDraft((p) => ({
                        ...p,
                        evidence: [
                          ...p.evidence,
                          {
                            id: `ev_${Date.now().toString(36).slice(-4)}`,
                            title: 'مدرک جدید',
                            summary: 'توضیح مدرک برای کشف در عملیات ۲ نوبته.',
                            kind: 'physical',
                            locationId: p.locations[0]?.id ?? 'loc_1',
                          },
                        ],
                      }))
                    }
                    className="px-2.5 py-1 text-xs tone-subtle flex items-center gap-1 cursor-pointer"
                  >
                    <Plus size={12} />
                    <span>افزودن مدرک</span>
                  </button>
                </div>

                <div className="flex flex-col gap-2.5">
                  {draft.evidence.map((ev) => (
                    <div key={ev.id} className="tone-subtle p-3 flex flex-col gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={ev.title}
                          aria-label={`عنوان مدرک ${ev.id}`}
                          onChange={(e) =>
                            commitDraft((p) => ({
                              ...p,
                              evidence: p.evidence.map((x) =>
                                x.id === ev.id ? { ...x, title: e.target.value } : x
                              ),
                            }))
                          }
                          className="flex-1 min-w-[140px] px-2.5 py-1 text-xs font-semibold bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)]"
                        />
                        <select
                          aria-label={`نوع مدرک ${ev.title}`}
                          value={ev.kind}
                          onChange={(e) =>
                            commitDraft((p) => ({
                              ...p,
                              evidence: p.evidence.map((x) =>
                                x.id === ev.id
                                  ? { ...x, kind: e.target.value as EvidenceRecord['kind'] }
                                  : x
                              ),
                            }))
                          }
                          className="px-2 py-1 text-xs bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded text-[var(--text-secondary)]"
                        >
                          <option value="direct">سند مستقیم</option>
                          <option value="physical">مدرک فیزیکی</option>
                          <option value="indirect">سرنخ غیرمستقیم</option>
                          <option value="witness">شهادت</option>
                          <option value="false_lead">انحرافی (False Lead)</option>
                        </select>
                        <select
                          aria-label={`محل مدرک ${ev.title}`}
                          value={ev.locationId}
                          onChange={(e) =>
                            commitDraft((p) => ({
                              ...p,
                              evidence: p.evidence.map((x) =>
                                x.id === ev.id ? { ...x, locationId: e.target.value } : x
                              ),
                            }))
                          }
                          className="px-2 py-1 text-xs bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded text-[var(--text-secondary)]"
                        >
                          {draft.locations.map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <input
                        type="text"
                        value={ev.summary}
                        aria-label={`خلاصه مدرک ${ev.title}`}
                        onChange={(e) =>
                          commitDraft((p) => ({
                            ...p,
                            evidence: p.evidence.map((x) =>
                              x.id === ev.id ? { ...x, summary: e.target.value } : x
                            ),
                          }))
                        }
                        className="px-2.5 py-1 text-xs bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded text-[var(--text-secondary)]"
                      />
                    </div>
                  ))}
                </div>
              </section>
            </div>

            {/* 3. Plot Chapters & Tasks */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <section className="tone-surface p-5 flex flex-col gap-3">
                <h3 className="text-base font-bold text-[var(--text-primary)] pb-2 border-b border-[var(--border-hairline)]">
                  ت) فصل‌های خط روند ({draft.chapters.length})
                </h3>
                {draft.chapters.map((ch) => (
                  <div key={ch.number} className="tone-subtle p-3 flex flex-col gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono tabular-nums text-[var(--accent)]">
                        فصل {ch.number}
                      </span>
                      <input
                        type="text"
                        value={ch.title}
                        onChange={(e) =>
                          commitDraft((p) => ({
                            ...p,
                            chapters: p.chapters.map((c) =>
                              c.number === ch.number ? { ...c, title: e.target.value } : c
                            ),
                          }))
                        }
                        className="flex-1 px-2.5 py-1 text-xs font-semibold bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)]"
                      />
                    </div>
                    <input
                      type="text"
                      value={ch.summary}
                      onChange={(e) =>
                        commitDraft((p) => ({
                          ...p,
                          chapters: p.chapters.map((c) =>
                            c.number === ch.number ? { ...c, summary: e.target.value } : c
                          ),
                        }))
                      }
                      className="px-2.5 py-1 text-xs bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded text-[var(--text-secondary)]"
                    />
                  </div>
                ))}
              </section>

              <section className="tone-surface p-5 flex flex-col gap-3">
                <div className="flex items-center justify-between pb-2 border-b border-[var(--border-hairline)]">
                  <h3 className="text-base font-bold text-[var(--text-primary)]">
                    ث) گره مأموریت‌های خط روند ({draft.tasks.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      commitDraft((p) => ({
                        ...p,
                        tasks: [
                          ...p.tasks,
                          {
                            id: `task_${Date.now().toString(36).slice(-4)}`,
                            title: 'مأموریت تازه',
                            description: 'گام تکمیلی پرونده.',
                            type: 'OPTIONAL',
                            durationMinutes: 30,
                            dependsOnTaskIds: p.tasks[0] ? [p.tasks[0].id] : [],
                          },
                        ],
                      }))
                    }
                    className="px-2.5 py-1 text-xs tone-subtle flex items-center gap-1 cursor-pointer"
                  >
                    <Plus size={12} />
                    <span>افزودن مأموریت</span>
                  </button>
                </div>

                {draft.tasks.map((t) => (
                  <div key={t.id} className="tone-subtle p-3 flex flex-col gap-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={t.title}
                        onChange={(e) =>
                          commitDraft((p) => ({
                            ...p,
                            tasks: p.tasks.map((x) =>
                              x.id === t.id ? { ...x, title: e.target.value } : x
                            ),
                          }))
                        }
                        className="flex-1 px-2.5 py-1 text-xs font-semibold bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)]"
                      />
                      <select
                        value={t.type}
                        onChange={(e) =>
                          commitDraft((p) => ({
                            ...p,
                            tasks: p.tasks.map((x) =>
                              x.id === t.id ? { ...x, type: e.target.value as 'MAIN' | 'OPTIONAL' } : x
                            ),
                          }))
                        }
                        className="px-2 py-1 text-xs bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded"
                      >
                        <option value="MAIN">اصلی</option>
                        <option value="OPTIONAL">اختیاری</option>
                      </select>
                      <input
                        type="number"
                        min={15}
                        max={90}
                        value={t.durationMinutes}
                        onChange={(e) =>
                          commitDraft((p) => ({
                            ...p,
                            tasks: p.tasks.map((x) =>
                              x.id === t.id
                                ? { ...x, durationMinutes: Math.max(15, Number(e.target.value) || 30) }
                                : x
                            ),
                          }))
                        }
                        className="w-16 px-2 py-1 text-xs font-mono tabular-nums bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded"
                      />
                    </div>
                    <input
                      type="text"
                      value={t.description}
                      onChange={(e) =>
                        commitDraft((p) => ({
                          ...p,
                          tasks: p.tasks.map((x) =>
                            x.id === t.id ? { ...x, description: e.target.value } : x
                          ),
                        }))
                      }
                      className="px-2.5 py-1 text-xs bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded text-[var(--text-secondary)]"
                    />
                  </div>
                ))}
              </section>
            </div>
          </div>
        )}

        {/* STEP 3: Characters & Factions */}
        {step === 3 && (
          <section className="tone-surface p-6 flex flex-col gap-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
              <div>
                <h2 className="tone-heading text-2xl font-bold text-[var(--text-primary)]">
                  گام سوم: ورود و تنظیم شخصیت‌ها (با نام انگلیسی استاندارد)
                </h2>
                <p className="text-xs text-[var(--text-muted)] mt-1">
                  شخصیت بازیکن، شاهدان، شخصیت پنهان (ظهور در فصل ۲) و در صورت فعال‌بودن، حریف هوشمند را تنظیم کنید.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() => void handleGenerateCharacters(false)}
                  className="px-3.5 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-ink)] rounded-md flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Wand2 size={14} />
                  <span>{isGenerating ? 'در حال طراحی...' : 'پیشنهاد شخصیت‌ها با AI'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleGenerateCharacters(true)}
                  className="px-3 py-2 text-xs tone-subtle hover:border-[var(--border-strong)] cursor-pointer"
                >
                  چیدمان پایه بدون سهمیه
                </button>
                <button
                  type="button"
                  onClick={() =>
                    commitDraft((p) => ({
                      ...p,
                      actors: [
                        ...p.actors,
                        {
                          id: `act_${Date.now().toString(36).slice(-4)}`,
                          name: 'لوکاس بنت',
                          roleTitle: 'شخصیت تازه صحنه',
                          kind: 'npc',
                          locationId: p.locations[0]?.id ?? 'loc_1',
                          backstory: 'پیشینه قابل ویرایش.',
                          primaryGoal: 'حفظ امنیت خود در ماجرا.',
                        },
                      ],
                    }))
                  }
                  className="px-3 py-2 text-xs tone-elevated flex items-center gap-1 cursor-pointer"
                >
                  <Plus size={13} />
                  <span>افزودن شخصیت</span>
                </button>
              </div>
            </div>

            {draft.actors.length === 0 ? (
              <div className="tone-subtle p-6 text-center text-xs text-[var(--text-muted)]">
                هنوز شخصیتی اضافه نشده است. دکمه «پیشنهاد شخصیت‌ها با AI» یا «چیدمان پایه» را بزنید.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {draft.actors.map((actor) => (
                  <div key={actor.id} className="tone-subtle p-4 flex flex-col gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={actor.name}
                        aria-label={`نام شخصیت ${actor.id}`}
                        onChange={(e) =>
                          commitDraft((p) => ({
                            ...p,
                            actors: p.actors.map((a) =>
                              a.id === actor.id ? { ...a, name: e.target.value } : a
                            ),
                          }))
                        }
                        placeholder="نام شخصیت (مثلاً آرتور ونس)"
                        className="flex-1 min-w-[140px] px-2.5 py-1.5 text-sm font-semibold bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)]"
                      />
                      <select
                        aria-label={`نقش سیستمی ${actor.name}`}
                        value={actor.kind}
                        onChange={(e) =>
                          commitDraft((p) => ({
                            ...p,
                            actors: p.actors.map((a) =>
                              a.id === actor.id
                                ? { ...a, kind: e.target.value as WizardActorEntry['kind'] }
                                : a
                            ),
                          }))
                        }
                        className="px-2.5 py-1.5 text-xs bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)]"
                      >
                        <option value="player">بازیکن اصلی (Player)</option>
                        <option value="npc">شخصیت صحنه (NPC)</option>
                        <option value="hidden_npc">شخصیت پنهان (فصل بعد)</option>
                        {draft.hasOpponent && <option value="ai_opponent">حریف هوشمند (AI)</option>}
                      </select>
                      {actor.kind !== 'player' && (
                        <button
                          type="button"
                          aria-label={`حذف ${actor.name}`}
                          onClick={() =>
                            commitDraft((p) => ({
                              ...p,
                              actors: p.actors.filter((a) => a.id !== actor.id),
                            }))
                          }
                          className="p-1.5 text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={actor.roleTitle}
                        aria-label={`سمت ${actor.name}`}
                        onChange={(e) =>
                          commitDraft((p) => ({
                            ...p,
                            actors: p.actors.map((a) =>
                              a.id === actor.id ? { ...a, roleTitle: e.target.value } : a
                            ),
                          }))
                        }
                        placeholder="سمت یا نقش در داستان"
                        className="px-2.5 py-1 text-xs bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded"
                      />
                      <select
                        aria-label={`مکان شروع ${actor.name}`}
                        value={actor.locationId}
                        onChange={(e) =>
                          commitDraft((p) => ({
                            ...p,
                            actors: p.actors.map((a) =>
                              a.id === actor.id ? { ...a, locationId: e.target.value } : a
                            ),
                          }))
                        }
                        className="px-2.5 py-1 text-xs bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded"
                      >
                        {draft.locations.map((l) => (
                          <option key={l.id} value={l.id}>
                            محل شروع: {l.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <input
                      type="text"
                      value={actor.primaryGoal}
                      aria-label={`هدف اصلی ${actor.name}`}
                      onChange={(e) =>
                        commitDraft((p) => ({
                          ...p,
                          actors: p.actors.map((a) =>
                            a.id === actor.id ? { ...a, primaryGoal: e.target.value } : a
                          ),
                        }))
                      }
                      placeholder="انگیزه و هدف اصلی"
                      className="px-2.5 py-1 text-xs bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded text-[var(--text-secondary)]"
                    />

                    {actor.kind === 'hidden_npc' && (
                      <input
                        type="text"
                        value={actor.activationConditionLabel ?? ''}
                        aria-label={`شرط ظهور ${actor.name}`}
                        onChange={(e) =>
                          commitDraft((p) => ({
                            ...p,
                            actors: p.actors.map((a) =>
                              a.id === actor.id
                                ? { ...a, activationConditionLabel: e.target.value }
                                : a
                            ),
                          }))
                        }
                        placeholder="شرط ورود به داستان (مثال: فصل دوم)"
                        className="px-2.5 py-1 text-xs bg-[var(--bg-canvas)] border border-[var(--border-strong)] rounded text-[var(--text-primary)]"
                      />
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between pt-3 border-t border-[var(--border-hairline)]">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="px-4 py-2 text-xs tone-subtle cursor-pointer"
              >
                بازگشت به خط روند
              </button>
              <button
                type="button"
                onClick={() => {
                  if (draft.knowledgeMatrix.length === 0) {
                    commitDraft((p) => ({
                      ...p,
                      knowledgeMatrix: generateOfflineKnowledgeMatrix(p),
                    }));
                  }
                  setStep(4);
                }}
                className="px-4 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-ink)] rounded-md flex items-center gap-1.5 cursor-pointer"
              >
                <span>ادامه به ماتریس محدودیت‌های دانایی</span>
                <ArrowLeft size={14} />
              </button>
            </div>
          </section>
        )}

        {/* STEP 4: 3-Layer Knowledge Boundaries Matrix (AI Draft + Writer Completion) */}
        {step === 4 && (
          <section className="tone-surface p-6 flex flex-col gap-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
              <div>
                <h2 className="tone-heading text-2xl font-bold text-[var(--text-primary)]">
                  گام چهارم: ماتریس محدودیت‌های دانایی (ساخت AI + تکمیل سناریونویس)
                </h2>
                <p className="text-xs text-[var(--text-muted)] mt-1">
                  برای جلوگیری از لو رفتن معما، مشخص کنید کدام بخش/شخصیت از ابتدا آگاه است، کدام با شرط افشا می‌شود و کدام در نقطه کور است.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() => void handleGenerateKnowledge(false)}
                  className="px-3.5 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-ink)] rounded-md flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Wand2 size={14} />
                  <span>{isGenerating ? 'در حال چیدمان...' : 'پیش‌نویس محدودیت‌ها با AI'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleGenerateKnowledge(true)}
                  className="px-3 py-2 text-xs tone-subtle hover:border-[var(--border-strong)] cursor-pointer"
                >
                  چیدمان پایه بدون سهمیه
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const emptyRow: WizardKnowledgeRow = {
                      id: `kn_${Date.now().toString(36).slice(-4)}`,
                      title: 'بخش اطلاعاتی جدید',
                      content: 'جزئیاتی که فقط افراد مجاز از آن خبر دارند.',
                      isTrue: true,
                      locationId: draft.locations[0]?.id,
                      revealCondition: 'کشف مدرک یا گفتگوی مستقیم',
                      actorAccess: Object.fromEntries(
                        draft.actors.map((a) => [a.id, 'blind_spot' as KnowledgeAccessLevel])
                      ),
                    };
                    commitDraft((p) => ({
                      ...p,
                      knowledgeMatrix: [...p.knowledgeMatrix, emptyRow],
                    }));
                  }}
                  className="px-3 py-2 text-xs tone-elevated flex items-center gap-1 cursor-pointer"
                >
                  <Plus size={13} />
                  <span>ردیف دانایی تازه</span>
                </button>
              </div>
            </div>

            {spoilerWarnings.length > 0 && (
              <div className="tone-subtle border-[var(--warning)] p-3 text-xs flex items-center gap-2 text-[var(--warning)]">
                <ShieldAlert size={16} className="shrink-0" />
                <span>
                  هشدار طراحی: {spoilerWarnings.length} مورد از حقایق پنهان پرونده برای بازیکن در حالت «آگاه از ابتدا» قرار دارد که ممکن است معما را در نوبت صفر لو بدهد.
                </span>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs border-collapse min-w-[780px]">
                <thead>
                  <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                    <th className="py-2.5 px-2 font-medium w-[250px]">اطلاعات / شایعه</th>
                    <th className="py-2.5 px-2 font-medium w-[190px]">صحت و شرط</th>
                    {draft.actors.map((act) => (
                      <th key={act.id} className="py-2.5 px-2 font-medium">
                        <span className="ltr-nums block font-semibold text-[var(--text-primary)]">
                          {act.name}
                        </span>
                        <span className="text-[11px] font-normal text-[var(--text-muted)]">
                          {act.kind === 'player'
                            ? 'بازیکن'
                            : act.kind === 'ai_opponent'
                              ? 'حریف AI'
                              : act.kind === 'hidden_npc'
                                ? 'پنهان'
                                : 'شخصیت صحنه'}
                        </span>
                      </th>
                    ))}
                    <th className="py-2.5 px-2 w-10" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {draft.knowledgeMatrix.map((row) => (
                    <tr key={row.id} className="align-top">
                      <td className="py-3 px-2">
                        <div className="flex flex-col gap-1.5">
                          <input
                            type="text"
                            value={row.title}
                            aria-label={`عنوان دانایی ${row.id}`}
                            onChange={(e) =>
                              commitDraft((p) => ({
                                ...p,
                                knowledgeMatrix: p.knowledgeMatrix.map((r) =>
                                  r.id === row.id ? { ...r, title: e.target.value } : r
                                ),
                              }))
                            }
                            className="px-2 py-1 text-xs font-semibold bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)]"
                          />
                          <textarea
                            rows={3}
                            value={row.content}
                            aria-label={`متن دانایی ${row.title}`}
                            onChange={(e) =>
                              commitDraft((p) => ({
                                ...p,
                                knowledgeMatrix: p.knowledgeMatrix.map((r) =>
                                  r.id === row.id ? { ...r, content: e.target.value } : r
                                ),
                              }))
                            }
                            className="px-2 py-1 text-[11px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded text-[var(--text-secondary)] leading-4"
                          />
                        </div>
                      </td>
                      <td className="py-3 px-2">
                        <div className="flex flex-col gap-1.5">
                          <select
                            aria-label={`صحت ${row.title}`}
                            value={row.isTrue ? 'true' : 'false'}
                            onChange={(e) =>
                              commitDraft((p) => ({
                                ...p,
                                knowledgeMatrix: p.knowledgeMatrix.map((r) =>
                                  r.id === row.id ? { ...r, isTrue: e.target.value === 'true' } : r
                                ),
                              }))
                            }
                            className="px-2 py-1 text-[11px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded"
                          >
                            <option value="true">حقیقت معتبر</option>
                            <option value="false">باور غلط / شایعه</option>
                          </select>
                          <textarea
                            rows={2}
                            value={row.revealCondition}
                            aria-label={`شرط افشا ${row.title}`}
                            onChange={(e) =>
                              commitDraft((p) => ({
                                ...p,
                                knowledgeMatrix: p.knowledgeMatrix.map((r) =>
                                  r.id === row.id ? { ...r, revealCondition: e.target.value } : r
                                ),
                              }))
                            }
                            placeholder="شرط افشا..."
                            className="px-2 py-1 text-[11px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded text-[var(--text-muted)] leading-4"
                          />
                        </div>
                      </td>
                      {draft.actors.map((act) => {
                        const val = row.actorAccess[act.id] ?? 'blind_spot';
                        return (
                          <td key={act.id} className="py-3 px-2">
                            <select
                              aria-label={`دسترسی ${act.name} به ${row.title}`}
                              value={val}
                              onChange={(e) =>
                                commitDraft((p) => ({
                                  ...p,
                                  knowledgeMatrix: p.knowledgeMatrix.map((r) =>
                                    r.id === row.id
                                      ? {
                                          ...r,
                                          actorAccess: {
                                            ...r.actorAccess,
                                            [act.id]: e.target.value as KnowledgeAccessLevel,
                                          },
                                        }
                                      : r
                                  ),
                                }))
                              }
                              className={`w-full px-2 py-1.5 text-[11px] rounded border ${
                                val === 'knows_start'
                                  ? 'bg-[var(--accent-soft)] border-[var(--border-strong)] text-[var(--text-primary)]'
                                  : val === 'conditional'
                                    ? 'bg-[var(--bg-subtle)] border-[var(--border-hairline)] text-[var(--text-primary)]'
                                    : 'bg-[var(--bg-canvas)] border-[var(--border-hairline)] text-[var(--text-muted)]'
                              }`}
                            >
                              {(Object.keys(ACCESS_LABELS) as KnowledgeAccessLevel[]).map((lvl) => (
                                <option key={lvl} value={lvl}>
                                  {ACCESS_LABELS[lvl]}
                                </option>
                              ))}
                            </select>
                          </td>
                        );
                      })}
                      <td className="py-3 px-2">
                        <button
                          type="button"
                          aria-label={`حذف ردیف ${row.title}`}
                          onClick={() =>
                            commitDraft((p) => ({
                              ...p,
                              knowledgeMatrix: p.knowledgeMatrix.filter((r) => r.id !== row.id),
                            }))
                          }
                          className="p-1 text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-[var(--border-hairline)]">
              <button
                type="button"
                onClick={() => setStep(3)}
                className="px-4 py-2 text-xs tone-subtle cursor-pointer"
              >
                بازگشت به شخصیت‌ها
              </button>
              <button
                type="button"
                onClick={() => setStep(5)}
                className="px-4 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-ink)] rounded-md flex items-center gap-1.5 cursor-pointer"
              >
                <span>اجرای تست خودکار و ذخیره نهایی</span>
                <ArrowLeft size={14} />
              </button>
            </div>
          </section>
        )}

        {/* STEP 5: Endings + Automated Bot Gate + Save & Launch */}
        {step === 5 && (
          <div className="flex flex-col gap-6">
            <section className="tone-surface p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="tone-heading text-2xl font-bold text-[var(--text-primary)]">
                  گام پنجم: تست خودکار قابل‌حل بودن سناریو و ذخیره نهایی
                </h2>
                <p className="text-xs text-[var(--text-muted)] mt-1">
                  پیش از ذخیره، ۳ ربات واقعی و ۱۱ آزمون ساختاری روی این سناریو اجرا می‌شوند تا از بن‌بست نداشتن بازی مطمئن شویم.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => runQualityGate(draft)}
                  className="px-3.5 py-2 text-xs tone-subtle hover:border-[var(--border-strong)] flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw size={13} />
                  <span>اجرای مجدد تست کامل</span>
                </button>
                <button
                  type="button"
                  onClick={handleAutoRepair}
                  className="px-3.5 py-2 text-xs tone-elevated hover:border-[var(--border-strong)] cursor-pointer"
                >
                  اصلاح خودکار مشکلات احتمالی
                </button>
              </div>
            </section>

            {/* Validation + 3-Bot Simulation Results */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <section className="tone-surface p-5 flex flex-col gap-3">
                <div className="flex items-baseline justify-between pb-2 border-b border-[var(--border-hairline)]">
                  <h3 className="text-base font-bold text-[var(--text-primary)]">
                    نتیجه آزمون‌های ساختاری
                  </h3>
                  {validationReport && (
                    <span className="text-xs font-mono tabular-nums text-[var(--text-secondary)]">
                      امتیاز انسجام: {validationReport.score}% ·{' '}
                      {validationReport.valid ? 'معتبر برای انتشار' : 'نیازمند اصلاح'}
                    </span>
                  )}
                </div>

                {validationReport && (
                  <ul className="flex flex-col gap-1.5 max-h-72 overflow-y-auto">
                    {validationReport.issues.map((issue) => (
                      <li key={issue.code} className="tone-subtle p-2.5 text-xs flex items-start gap-2">
                        {issue.severity === 'pass' ? (
                          <CheckCircle2 size={14} className="text-[var(--positive)] shrink-0 mt-0.5" />
                        ) : issue.severity === 'warn' ? (
                          <AlertTriangle size={14} className="text-[var(--warning)] shrink-0 mt-0.5" />
                        ) : (
                          <XCircle size={14} className="text-[var(--danger)] shrink-0 mt-0.5" />
                        )}
                        <div>
                          <strong className="text-[var(--text-primary)]">{issue.check}: </strong>
                          <span className="text-[var(--text-secondary)]">{issue.message}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="tone-surface p-5 flex flex-col gap-3">
                <div className="flex items-baseline justify-between pb-2 border-b border-[var(--border-hairline)]">
                  <h3 className="text-base font-bold text-[var(--text-primary)]">
                    شبیه‌ساز ۳ ربات نابینا (حداقل ۲ پیروزی در ≤۲۰ نوبت)
                  </h3>
                  {simulationReport && (
                    <span
                      className={`text-xs font-semibold ${
                        simulationReport.solvable ? 'text-[var(--positive)]' : 'text-[var(--danger)]'
                      }`}
                    >
                      {simulationReport.solvable
                        ? `قابل حل · ${simulationReport.blindWinsCount ?? 0}/۳ پیروزی`
                        : `نیازمند بازبینی · ${simulationReport.blindWinsCount ?? 0}/۳`}
                    </span>
                  )}
                </div>

                {simulationReport && (
                  <div className="flex flex-col gap-2.5">
                    <p className="text-xs text-[var(--text-secondary)] leading-6">
                      {simulationReport.summary}
                    </p>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-medium text-[var(--text-muted)] pb-1 border-b border-[var(--border-hairline)]">
                      <span>
                        نشت اطلاعات:{' '}
                        <strong className={simulationReport.zeroLeakVerified !== false ? 'text-[var(--positive)]' : 'text-[var(--danger)]'}>
                          {simulationReport.zeroLeakVerified !== false ? 'صفر (تأییدشده)' : 'خطا'}
                        </strong>
                      </span>
                      {typeof simulationReport.fairnessScore === 'number' && (
                        <span className="tabular-nums">
                          عدالت سناریو: <strong className="text-[var(--text-primary)]">{simulationReport.fairnessScore}/۱۰۰</strong>
                        </span>
                      )}
                      {typeof simulationReport.maxTurnsBudget === 'number' && (
                        <span className="tabular-nums">
                          سقف نوبت: <strong className="text-[var(--text-primary)]">{simulationReport.maxTurnsBudget}</strong>
                        </span>
                      )}
                    </div>
                    {simulationReport.bottleneckReason && (
                      <p className="text-xs text-[var(--danger)] leading-5">
                        گلوگاه: {simulationReport.bottleneckReason}
                      </p>
                    )}
                    {simulationReport.runs.map((run) => (
                      <div key={run.botArchetype} className="tone-subtle p-3 text-xs">
                        <div className="flex items-center justify-between font-semibold text-[var(--text-primary)] gap-2 flex-wrap">
                          <span>{run.botLabel}</span>
                          <span className="text-[11px] font-medium text-[var(--text-secondary)] tabular-nums">
                            {run.turnsTaken} نوبت · سرنخ: {run.cluesFound} · اتاق: {run.roomsExplored ?? '-'} · بن‌بست: {run.deadEndCount ?? 0} · منابع {run.resourcesRemainingPercent}%
                          </span>
                        </div>
                        <p className="text-[var(--text-muted)] mt-1">
                          نتیجه: {run.endingTitle} · {run.fairnessNote}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {/* Editable Endings */}
            <section className="tone-surface p-5 flex flex-col gap-3">
              <h3 className="text-base font-bold text-[var(--text-primary)] pb-2 border-b border-[var(--border-hairline)]">
                پایان‌های سناریو
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {draft.endings.map((end) => (
                  <div key={end.id} className="tone-subtle p-3 flex flex-col gap-2">
                    <input
                      type="text"
                      value={end.title}
                      aria-label={`عنوان پایان ${end.kind}`}
                      onChange={(e) =>
                        commitDraft((p) => ({
                          ...p,
                          endings: p.endings.map((x) =>
                            x.id === end.id ? { ...x, title: e.target.value } : x
                          ),
                        }))
                      }
                      className="px-2.5 py-1 text-xs font-semibold bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded"
                    />
                    <textarea
                      rows={3}
                      value={end.epilogue}
                      aria-label={`متن پایان ${end.title}`}
                      onChange={(e) =>
                        commitDraft((p) => ({
                          ...p,
                          endings: p.endings.map((x) =>
                            x.id === end.id ? { ...x, epilogue: e.target.value } : x
                          ),
                        }))
                      }
                      className="px-2.5 py-1.5 text-xs bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded text-[var(--text-secondary)] leading-5"
                    />
                  </div>
                ))}
              </div>
            </section>

            {/* Final Save Bar */}
            <section className="tone-surface p-5 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={handleDownloadBlueprintJson}
                className="px-4 py-2.5 text-xs font-medium tone-subtle hover:border-[var(--border-strong)] flex items-center gap-1.5 cursor-pointer"
              >
                <Download size={14} />
                <span>دانلود فایل سناریو (.json)</span>
              </button>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => handleFinalSave(false)}
                  className="px-4 py-2.5 text-xs font-semibold tone-elevated hover:border-[var(--border-strong)] flex items-center gap-1.5 cursor-pointer"
                >
                  <Save size={14} />
                  <span>ذخیره در بانک سناریوهای محلی</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleFinalSave(true)}
                  className="px-5 py-2.5 text-sm font-semibold bg-[var(--accent)] text-[var(--accent-ink)] rounded-md flex items-center gap-2 cursor-pointer"
                >
                  <Play size={15} />
                  <span>ذخیره و شروع فوری بازی</span>
                </button>
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
