import { useRef, useState } from 'react';
import {
  Download,
  Upload,
  Save,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Eye,
  EyeOff,
  KeyRound,
  PlugZap,
  ShieldCheck,
} from 'lucide-react';
import type {
  AIProviderType,
  AIRole,
  AIRouterConfig,
  AIUsageStats,
  CustomProviderPresetId,
  GameSession,
  SaveSlotRecord,
} from '../engine/types';

export interface AIServerStatus {
  geminiConfigured: boolean;
  geminiDefaultModel: string;
  geminiBalancedModel: string;
  customKeyConfigured: boolean;
  customDefaultEndpoint?: string;
  customDefaultModel?: string;
  localProxyAllowed: boolean;
}

interface AISettingsPanelProps {
  config: AIRouterConfig;
  onUpdateConfig: (next: AIRouterConfig) => void;
  usage: AIUsageStats;
  onResetUsage: () => Promise<void>;
  serverStatus: AIServerStatus | null;
  session?: GameSession;
  saveSlots?: SaveSlotRecord[];
  onSaveToSlot?: (name: string) => void;
  onLoadSlot?: (slot: SaveSlotRecord) => void;
  onDeleteSlot?: (slotId: string) => void;
  onDownloadJson?: () => void;
  onImportJsonFile?: (file: File) => void;
  saveFeedback?: string;
  compactOnTitle?: boolean;
}

const ROLE_LABELS: Record<AIRole, string> = {
  action_parsing: 'تجزیه دستور زبان طبیعی',
  character_dialogue: 'گفتگوی شخصیت‌ها',
  character_reasoning: 'استدلال داخلی شخصیت',
  advisor: 'پاسخ مشاور گروه',
  game_director: 'مدیر هوشمند داستان',
  hint_generation: 'تولید راهنمایی پویا',
  scenario_generation: 'ایده‌پردازی و ساخت سناریو',
  conversation_summary: 'خلاصه‌سازی تاریخچه',
  grounded_narrator: 'راوی مستند و ضداسپویل (گراف حقیقت)',
  opponent_reasoning: 'استدلال مستقل حریف هوشمند (ترکیبی)',
};

const PROVIDER_LABELS: Record<AIProviderType, string> = {
  rule_engine: 'موتور قوانین داخلی (صفر سهمیه)',
  gemini_lite: 'جمینی اقتصادی سرور (gemini-3.5-flash-lite)',
  gemini_balanced: 'جمینی متعادل سرور (gemini-helium)',
  custom_openai: 'ارائه‌دهنده سفارشی (Cline / API Key)',
};

export interface ClineProviderPreset {
  id: CustomProviderPresetId;
  label: string;
  name: string;
  protocol: 'openai_compatible' | 'ollama_local';
  endpoint: string;
  defaultModel: string;
  suggestedModels: string[];
  keyPlaceholder: string;
  requiresKey: boolean;
  note: string;
}

export const CLINE_PROVIDER_PRESETS: ClineProviderPreset[] = [
  {
    id: 'openrouter',
    label: 'OpenRouter',
    name: 'OpenRouter Gateway',
    protocol: 'openai_compatible',
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    defaultModel: 'openai/gpt-4o-mini',
    suggestedModels: [
      'openai/gpt-4o-mini',
      'anthropic/claude-3.7-sonnet',
      'google/gemini-2.0-flash-001',
      'deepseek/deepseek-chat',
    ],
    keyPlaceholder: 'sk-or-v1-...',
    requiresKey: true,
    note: 'دسترسی یکپارچه به صدها مدل (Claude، GPT، Gemini، DeepSeek) با یک کلید OpenRouter.',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    name: 'OpenAI API',
    protocol: 'openai_compatible',
    endpoint: 'https://api.openai.com/v1/chat/completions',
    defaultModel: 'gpt-4o-mini',
    suggestedModels: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'o3-mini'],
    keyPlaceholder: 'sk-proj-...',
    requiresKey: true,
    note: 'اتصال مستقیم به API رسمی OpenAI.',
  },
  {
    id: 'tokenharbor',
    label: 'TokenHarbor',
    name: 'TokenHarbor Gateway',
    protocol: 'openai_compatible',
    endpoint: 'https://tokenharbor.ai/v1/chat/completions',
    defaultModel: 'deepseek-v4.1-flash:free',
    suggestedModels: ['deepseek-v4.1-flash:free', 'gpt-4o-mini', 'claude-3-5-sonnet', 'deepseek-chat'],
    keyPlaceholder: 'thk_live_...',
    requiresKey: true,
    note: 'دروازه سازگار با OpenAI مثل TokenHarbor؛ می‌توانید Base URL سفارشی نیز وارد کنید یا کلید را در متغیرهای محیطی سرور قرار دهید.',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    name: 'DeepSeek API',
    protocol: 'openai_compatible',
    endpoint: 'https://api.deepseek.com/v1/chat/completions',
    defaultModel: 'deepseek-chat',
    suggestedModels: ['deepseek-chat', 'deepseek-reasoner'],
    keyPlaceholder: 'sk-...',
    requiresKey: true,
    note: 'مدل‌های سریع و اقتصادی DeepSeek.',
  },
  {
    id: 'groq',
    label: 'Groq',
    name: 'Groq Fast Inference',
    protocol: 'openai_compatible',
    endpoint: 'https://api.groq.com/openai/v1/chat/completions',
    defaultModel: 'llama-3.3-70b-versatile',
    suggestedModels: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'mixtral-8x7b-32768'],
    keyPlaceholder: 'gsk_...',
    requiresKey: true,
    note: 'اجرای فوق‌سریع مدل‌های متن‌باز روی Groq.',
  },
  {
    id: 'gemini_openai',
    label: 'Google Gemini (کلید شخصی)',
    name: 'Google Gemini (BYOK)',
    protocol: 'openai_compatible',
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    defaultModel: 'gemini-2.5-flash',
    suggestedModels: ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-2.5-pro'],
    keyPlaceholder: 'AIzaSy...',
    requiresKey: true,
    note: 'اتصال با کلید شخصی Google AI Studio بدون مصرف سهمیه سرور میزبان.',
  },
  {
    id: 'ollama',
    label: 'Ollama (محلی)',
    name: 'Ollama Local',
    protocol: 'ollama_local',
    endpoint: 'http://localhost:11434/v1/chat/completions',
    defaultModel: 'llama3.2',
    suggestedModels: ['llama3.2', 'qwen2.5:14b', 'mistral', 'gemma3:12b'],
    keyPlaceholder: 'اختیاری برای Ollama',
    requiresKey: false,
    note: 'مدل‌های آفلاین روی سیستم شما (در سرور محلی نیازمند ALLOW_LOCAL_AI_PROXY=true).',
  },
  {
    id: 'custom',
    label: 'OpenAI Compatible / Custom',
    name: 'Custom OpenAI-Compatible',
    protocol: 'openai_compatible',
    endpoint: 'https://api.openai.com/v1/chat/completions',
    defaultModel: 'gpt-4o-mini',
    suggestedModels: ['gpt-4o-mini', 'claude-3-7-sonnet', 'qwen-plus'],
    keyPlaceholder: 'sk-...',
    requiresKey: true,
    note: 'هر سرویس سازگار با پروتکل OpenAI Chat Completions (مانند LM Studio، Together، Fireworks یا سرور شخصی).',
  },
];

function previewNormalizedEndpoint(raw: string): string {
  const t = raw.trim();
  if (!t) return '';
  try {
    const u = new URL(t);
    const p = u.pathname.replace(/\/+$/, '');
    if (
      p.endsWith('/chat/completions') ||
      p.endsWith('/completions') ||
      p.endsWith('/responses') ||
      p.endsWith('/api/chat') ||
      p.endsWith('/api/generate')
    ) {
      return u.toString();
    }
    u.pathname = !p ? '/v1/chat/completions' : `${p}/chat/completions`;
    return u.toString();
  } catch {
    return t;
  }
}

export function AISettingsPanel({
  config,
  onUpdateConfig,
  usage,
  onResetUsage,
  serverStatus,
  session,
  saveSlots = [],
  onSaveToSlot,
  onLoadSlot,
  onDeleteSlot,
  onDownloadJson,
  onImportJsonFile,
  saveFeedback,
  compactOnTitle = false,
}: AISettingsPanelProps) {
  const [slotName, setSlotName] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [testState, setTestState] = useState<{
    loading: boolean;
    ok?: boolean;
    message?: string;
    diagnostics?: Record<string, unknown>;
  }>({ loading: false });
  const fileRef = useRef<HTMLInputElement | null>(null);

  const selectedPresetId: CustomProviderPresetId =
    config.customProvider.providerPreset ??
    (CLINE_PROVIDER_PRESETS.find((p) =>
      config.customProvider.endpoint.toLowerCase().includes(p.id === 'gemini_openai' ? 'generativelanguage' : p.id)
    )?.id ??
      'custom');

  const activePreset =
    CLINE_PROVIDER_PRESETS.find((p) => p.id === selectedPresetId) ?? CLINE_PROVIDER_PRESETS[0];

  const isCustomActiveAcrossStory =
    config.defaultProvider === 'custom_openai' || config.roleRoutes.game_director === 'custom_openai';
  const isRuleEngineOnly =
    config.defaultProvider === 'rule_engine' && config.roleRoutes.game_director === 'rule_engine';

  const applyGlobalMode = (target: 'custom_openai' | 'gemini_lite' | 'rule_engine') => {
    if (target === 'rule_engine') {
      onUpdateConfig({
        ...config,
        defaultProvider: 'rule_engine',
        roleRoutes: {
          action_parsing: 'rule_engine',
          character_dialogue: 'rule_engine',
          character_reasoning: 'rule_engine',
          advisor: 'rule_engine',
          game_director: 'rule_engine',
          hint_generation: 'rule_engine',
          scenario_generation: 'rule_engine',
          conversation_summary: 'rule_engine',
          grounded_narrator: 'rule_engine',
          opponent_reasoning: 'rule_engine',
        },
      });
      return;
    }

    if (target === 'custom_openai') {
      onUpdateConfig({
        ...config,
        defaultProvider: 'custom_openai',
        roleRoutes: {
          action_parsing: 'custom_openai',
          character_dialogue: 'custom_openai',
          character_reasoning: 'custom_openai',
          advisor: 'custom_openai',
          game_director: 'custom_openai',
          hint_generation: 'custom_openai',
          scenario_generation: 'custom_openai',
          conversation_summary: 'rule_engine',
          grounded_narrator: 'custom_openai',
          opponent_reasoning: 'custom_openai',
        },
      });
      return;
    }

    onUpdateConfig({
      ...config,
      defaultProvider: 'gemini_lite',
      roleRoutes: {
        action_parsing: 'gemini_lite',
        character_dialogue: 'gemini_lite',
        character_reasoning: 'gemini_lite',
        advisor: 'gemini_lite',
        game_director: 'gemini_lite',
        hint_generation: 'rule_engine',
        scenario_generation: 'gemini_balanced',
        conversation_summary: 'rule_engine',
        grounded_narrator: 'gemini_lite',
        opponent_reasoning: 'gemini_lite',
      },
    });
  };

  const handleSelectPreset = (presetId: CustomProviderPresetId) => {
    const preset = CLINE_PROVIDER_PRESETS.find((p) => p.id === presetId) ?? CLINE_PROVIDER_PRESETS[0];
    onUpdateConfig({
      ...config,
      customProvider: {
        ...config.customProvider,
        providerPreset: preset.id,
        name: preset.name,
        protocol: preset.protocol,
        endpoint: preset.endpoint,
        modelName: preset.defaultModel,
      },
    });
  };

  const runTestConnection = async (provider: AIProviderType) => {
    if (provider === 'rule_engine') {
      setTestState({
        loading: false,
        ok: true,
        message: 'موتور قوانین داخلی همیشه فعال است و هیچ سهمیه‌ای مصرف نمی‌کند.',
      });
      return;
    }
    setTestState({ loading: true });
    try {
      const resp = await fetch('/api/ai/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          customProvider: config.customProvider,
        }),
      });
      const rawText = await resp.text();
      let data: {
        ok?: boolean;
        sample?: string;
        error?: string;
        diagnostics?: Record<string, unknown>;
      } = {};
      try {
        data = rawText
          ? (JSON.parse(rawText) as {
              ok?: boolean;
              sample?: string;
              error?: string;
              diagnostics?: Record<string, unknown>;
            })
          : {};
      } catch {
        setTestState({
          loading: false,
          ok: false,
          message: `خطای سرور (${resp.status}): ${rawText.slice(0, 140) || 'پاسخ غیرقابل خواندن از سرور دریافت شد.'}`,
        });
        return;
      }
      if (data.diagnostics) {
        const statusNum = Number(data.diagnostics.httpStatus ?? 0);
        if (!resp.ok || !data.ok) {
          if (statusNum >= 400 && statusNum < 500) {
            console.warn('[ai-test-diagnostics]', data.diagnostics);
          } else {
            console.error('[ai-test-diagnostics]', data.diagnostics);
          }
        } else {
          console.info('[ai-test-diagnostics]', data.diagnostics);
        }
      }
      if (!resp.ok || !data.ok) {
        setTestState({
          loading: false,
          ok: false,
          message: data.error ?? `تست اتصال ناموفق بود (کد ${resp.status}).`,
          diagnostics: data.diagnostics,
        });
        return;
      }
      setTestState({
        loading: false,
        ok: true,
        message: `اتصال برقرار است: «${data.sample ?? 'تأیید شد'}»`,
        diagnostics: data.diagnostics,
      });
    } catch {
      setTestState({
        loading: false,
        ok: false,
        message: 'خطای شبکه در ارتباط با سرور داخلی.',
      });
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Primary Active Mode Switcher (Cline-like quick engine choice) */}
      <section className="tone-surface p-4 sm:p-5 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="tone-heading text-xl sm:text-2xl font-bold text-[var(--text-primary)]">
              انتخاب سریع منبع هوش مصنوعی بازی
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              مثل افزونه Cline می‌توانید با کلید API شخصی به هر مدل دلخواه وصل شوید یا از موتور رایگان/جمینی سرور استفاده کنید.
            </p>
          </div>
          <span className="text-xs text-[var(--text-muted)]">
            وضعیت فعال:{' '}
            <strong className="text-[var(--text-primary)]">
              {isCustomActiveAcrossStory
                ? `${activePreset.label} (${config.customProvider.modelName || 'مدل سفارشی'})`
                : isRuleEngineOnly
                  ? 'موتور قوانین داخلی (آفلاین)'
                  : 'جمینی اقتصادی سرور'}
            </strong>
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          <button
            type="button"
            onClick={() => applyGlobalMode('custom_openai')}
            aria-pressed={isCustomActiveAcrossStory}
            className={`p-3 text-right rounded-lg border transition-colors cursor-pointer ${
              isCustomActiveAcrossStory
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                : 'border-[var(--border-hairline)] tone-subtle hover:border-[var(--border-strong)] text-[var(--text-secondary)]'
            }`}
          >
            <div className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
              <KeyRound size={15} />
              <span>API سفارشی (سبک Cline)</span>
            </div>
            <p className="text-[11px] text-[var(--text-secondary)] mt-1">
              اتصال با کلید شخصی به OpenRouter، OpenAI، DeepSeek، TokenHarbor، Gemini یا Ollama
            </p>
          </button>

          <button
            type="button"
            onClick={() => applyGlobalMode('gemini_lite')}
            aria-pressed={!isCustomActiveAcrossStory && !isRuleEngineOnly}
            className={`p-3 text-right rounded-lg border transition-colors cursor-pointer ${
              !isCustomActiveAcrossStory && !isRuleEngineOnly
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                : 'border-[var(--border-hairline)] tone-subtle hover:border-[var(--border-strong)] text-[var(--text-secondary)]'
            }`}
          >
            <div className="text-sm font-semibold text-[var(--text-primary)]">
              جمینی اقتصادی سرور
            </div>
            <p className="text-[11px] text-[var(--text-secondary)] mt-1">
              استفاده خودکار از مدل سبک <span className="font-mono">gemini-3.5-flash-lite</span> برای حفظ سهمیه
            </p>
          </button>

          <button
            type="button"
            onClick={() => applyGlobalMode('rule_engine')}
            aria-pressed={isRuleEngineOnly}
            className={`p-3 text-right rounded-lg border transition-colors cursor-pointer ${
              isRuleEngineOnly
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                : 'border-[var(--border-hairline)] tone-subtle hover:border-[var(--border-strong)] text-[var(--text-secondary)]'
            }`}
          >
            <div className="text-sm font-semibold text-[var(--text-primary)]">
              موتور قوانین داخلی (صفر سهمیه)
            </div>
            <p className="text-[11px] text-[var(--text-secondary)] mt-1">
              اجرای کاملاً آفلاین و فوری بدون نیاز به کلید API یا اینترنت
            </p>
          </button>
        </div>
      </section>

      {/* Main Two-Column Configuration: Cline-Style API Key Panel + Server Gemini / Quota */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Part 1: Cline-Style Provider + API Key Configurator */}
        <section className="lg:col-span-7 tone-surface p-5 flex flex-col gap-4">
          <div className="pb-3 border-b border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="tone-heading text-2xl font-bold text-[var(--text-primary)]">
                تنظیم اتصال AI (ساختار Cline)
              </h2>
              <p className="text-xs text-[var(--text-secondary)] mt-1">
                {activePreset.note}
              </p>
            </div>
            <span className="text-[11px] text-[var(--positive)] flex items-center gap-1">
              <ShieldCheck size={14} />
              <span>ذخیره محلی در مرورگر</span>
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
            {/* API Provider Dropdown (exact Cline pattern) */}
            <label className="flex flex-col gap-1.5 sm:col-span-2">
              <span className="font-medium text-[var(--text-primary)]">API Provider (انتخاب ارائه‌دهنده)</span>
              <select
                value={selectedPresetId}
                onChange={(e) => handleSelectPreset(e.target.value as CustomProviderPresetId)}
                className="px-3 py-2.5 bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded-md text-[var(--text-primary)] text-sm"
              >
                {CLINE_PROVIDER_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.label}
                  </option>
                ))}
              </select>
            </label>

            {/* API Key Input with Reveal Toggle + Clear */}
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="cline-api-key-input" className="font-medium text-[var(--text-primary)]">
                  API Key (کلید دسترسی)
                </label>
                {config.customProvider.apiKey ? (
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)]">
                      {config.customProvider.apiKey.trim().length} کاراکتر
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateConfig({
                          ...config,
                          customProvider: { ...config.customProvider, apiKey: '' },
                        })
                      }
                      className="text-[11px] text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                    >
                      پاک کردن کلید
                    </button>
                  </div>
                ) : (
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {serverStatus?.customKeyConfigured
                      ? 'خالی بماند از کلید سرور استفاده می‌شود'
                      : activePreset.requiresKey
                        ? 'برای اتصال مستقیم کلید خود را وارد کنید'
                        : 'اختیاری برای سرور محلی'}
                  </span>
                )}
              </div>

              <div className="flex items-stretch gap-2">
                <input
                  id="cline-api-key-input"
                  type={showApiKey ? 'text' : 'password'}
                  dir="ltr"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={activePreset.keyPlaceholder}
                  value={config.customProvider.apiKey ?? ''}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) =>
                    onUpdateConfig({
                      ...config,
                      customProvider: { ...config.customProvider, apiKey: e.target.value },
                    })
                  }
                  className="flex-1 px-3 py-2 font-mono text-sm bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded-md text-[var(--text-primary)]"
                />
                <button
                  type="button"
                  onClick={() => setShowApiKey((v) => !v)}
                  aria-label={showApiKey ? 'مخفی کردن API Key' : 'نمایش API Key'}
                  className="px-3 py-2 tone-subtle hover:border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center cursor-pointer"
                >
                  {showApiKey ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              {(() => {
                const rawKey = config.customProvider.apiKey ?? '';
                const trimmed = rawKey.trim();
                const isTokenHarbor =
                  selectedPresetId === 'tokenharbor' ||
                  config.customProvider.endpoint.toLowerCase().includes('tokenharbor');
                if (isTokenHarbor && trimmed && (trimmed.length > 80 || !trimmed.startsWith('thk_live_'))) {
                  return (
                    <p className="text-[11px] text-[var(--warning)] leading-5">
                      هشدار: کلید فعلی {trimmed.length} کاراکتر است و با الگوی معمول کلیدهای TokenHarbor همخوانی ندارد؛ احتمالاً روی کلید قبلی چسبانده شده است. روی «پاک کردن کلید» بزنید و کلید را دوباره وارد کنید.
                    </p>
                  );
                }
                return null;
              })()}
              <p className="text-[11px] text-[var(--text-muted)] leading-5">
                این کلید فقط روی مرورگر خودتان (<span className="font-mono">localStorage</span>) ذخیره می‌شود و از طریق پروکسی <span className="font-mono">/api/ai/*</span> به ارائه‌دهنده انتخابی ارسال می‌گردد.
              </p>
            </div>

            {/* Base URL / Endpoint */}
            <label className="flex flex-col gap-1.5 sm:col-span-2">
              <span className="font-medium text-[var(--text-primary)]">
                Base URL / Endpoint (آدرس سرویس)
              </span>
              <input
                type="url"
                dir="ltr"
                placeholder="https://openrouter.ai/api/v1"
                value={config.customProvider.endpoint}
                onChange={(e) =>
                  onUpdateConfig({
                    ...config,
                    customProvider: { ...config.customProvider, endpoint: e.target.value },
                  })
                }
                className="px-3 py-2 font-mono bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded-md text-[var(--text-primary)]"
              />
              {config.customProvider.endpoint && (
                <span dir="ltr" className="text-[10px] font-mono text-[var(--text-muted)] truncate">
                  → {previewNormalizedEndpoint(config.customProvider.endpoint)}
                </span>
              )}
            </label>

            {/* Model ID + Quick Model Chips */}
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <label htmlFor="cline-model-id-input" className="font-medium text-[var(--text-primary)]">
                Model ID (شناسه مدل)
              </label>
              <input
                id="cline-model-id-input"
                type="text"
                dir="ltr"
                list="cline-suggested-models"
                placeholder={activePreset.defaultModel}
                value={config.customProvider.modelName}
                onChange={(e) =>
                  onUpdateConfig({
                    ...config,
                    customProvider: { ...config.customProvider, modelName: e.target.value },
                  })
                }
                className="px-3 py-2 font-mono bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded-md text-[var(--text-primary)]"
              />
              <datalist id="cline-suggested-models">
                {activePreset.suggestedModels.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <span className="text-[11px] text-[var(--text-muted)]">پیشنهاد سریع:</span>
                {activePreset.suggestedModels.map((modelId) => {
                  const chosen = config.customProvider.modelName === modelId;
                  return (
                    <button
                      key={modelId}
                      type="button"
                      dir="ltr"
                      onClick={() =>
                        onUpdateConfig({
                          ...config,
                          customProvider: { ...config.customProvider, modelName: modelId },
                        })
                      }
                      className={`px-2 py-0.5 text-[11px] font-mono rounded border cursor-pointer transition-colors ${
                        chosen
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                          : 'border-[var(--border-hairline)] tone-subtle text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      {modelId}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Advanced Parameters Disclosure */}
          <details className="tone-subtle p-3 text-xs">
            <summary className="cursor-pointer font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
              تنظیمات پیشرفته مدل (حداکثر توکن، دما، JSON و مهلت پاسخ)
            </summary>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-3 pt-3 border-t border-[var(--border-hairline)]">
              <label className="flex flex-col gap-1">
                <span className="text-[var(--text-secondary)]">حداکثر توکن</span>
                <input
                  type="number"
                  min={64}
                  max={1600}
                  value={config.customProvider.maxTokens}
                  onChange={(e) =>
                    onUpdateConfig({
                      ...config,
                      customProvider: {
                        ...config.customProvider,
                        maxTokens: Number(e.target.value),
                      },
                    })
                  }
                  className="px-2.5 py-1.5 font-mono tabular-nums bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)]"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[var(--text-secondary)]">دما (Temperature)</span>
                <input
                  type="number"
                  min={0}
                  max={1.5}
                  step={0.1}
                  value={config.customProvider.temperature}
                  onChange={(e) =>
                    onUpdateConfig({
                      ...config,
                      customProvider: {
                        ...config.customProvider,
                        temperature: Number(e.target.value),
                      },
                    })
                  }
                  className="px-2.5 py-1.5 font-mono tabular-nums bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)]"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[var(--text-secondary)]">مهلت پاسخ (ms)</span>
                <input
                  type="number"
                  min={3000}
                  max={30000}
                  step={1000}
                  value={config.customProvider.timeoutMs}
                  onChange={(e) =>
                    onUpdateConfig({
                      ...config,
                      customProvider: {
                        ...config.customProvider,
                        timeoutMs: Number(e.target.value),
                      },
                    })
                  }
                  className="px-2.5 py-1.5 font-mono tabular-nums bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)]"
                />
              </label>
            </div>
            <label className="inline-flex items-center gap-2 mt-3 cursor-pointer text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={config.customProvider.jsonMode}
                onChange={(e) =>
                  onUpdateConfig({
                    ...config,
                    customProvider: { ...config.customProvider, jsonMode: e.target.checked },
                  })
                }
              />
              <span>ارسال حالت JSON برای تحلیل دستور و ساخت سناریو</span>
            </label>
          </details>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={() => applyGlobalMode('custom_openai')}
              className="px-4 py-2 text-xs font-semibold tone-elevated hover:border-[var(--border-strong)] text-[var(--text-primary)] cursor-pointer"
            >
              تأیید و فعال‌سازی برای بازی
            </button>
            <button
              type="button"
              disabled={testState.loading}
              onClick={() => void runTestConnection('custom_openai')}
              className="px-4 py-2 text-xs font-semibold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-ink)] rounded-md flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <PlugZap size={14} />
              <span>{testState.loading ? 'در حال تست...' : 'تست اتصال ارائه‌دهنده'}</span>
            </button>
          </div>

          {testState.message && (
            <div
              role="status"
              className={`p-3 text-xs rounded-md border flex flex-col gap-2 ${
                testState.ok
                  ? 'border-[var(--positive)]/50 text-[var(--text-primary)]'
                  : 'border-[var(--danger)]/50 text-[var(--text-primary)]'
              }`}
            >
              <div className="flex items-start gap-2">
                {testState.ok ? (
                  <CheckCircle2 size={15} className="text-[var(--positive)] shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle size={15} className="text-[var(--danger)] shrink-0 mt-0.5" />
                )}
                <span>{testState.message}</span>
              </div>
              {testState.diagnostics && (
                <div
                  dir="ltr"
                  className="pt-2 border-t border-[var(--border-hairline)] font-mono text-[10px] leading-5 text-[var(--text-secondary)] break-all"
                >
                  <div>
                    req={String(testState.diagnostics.requestId ?? '-')} | status=
                    {String(testState.diagnostics.httpStatus ?? '-')} | {String(testState.diagnostics.elapsedMs ?? 0)}ms
                    {testState.diagnostics.providerRequestId
                      ? ` | providerReq=${String(testState.diagnostics.providerRequestId)}`
                      : ''}
                  </div>
                  <div>
                    url={String(testState.diagnostics.resolvedEndpoint ?? '-')} | model=
                    {String(testState.diagnostics.modelName ?? '-')} | ip=
                    {String(testState.diagnostics.pinnedIp ?? '-')} (IPv
                    {String(testState.diagnostics.pinnedFamily ?? '?')})
                  </div>
                  <div>
                    keySource={String(testState.diagnostics.keySource ?? '-')} | len=
                    {String(testState.diagnostics.keyLength ?? 0)} | prefix=
                    {String(testState.diagnostics.keyPrefix ?? '')} | sha=
                    {String(testState.diagnostics.keyFingerprint ?? '-')} | ws=
                    {String(Boolean(testState.diagnostics.keyHasWhitespace))} | nonAscii=
                    {String(Boolean(testState.diagnostics.keyHasNonAscii))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Part 2: Built-in Gemini Quota-Saver & Telemetry */}
        <section className="lg:col-span-5 tone-surface p-5 flex flex-col gap-4 justify-between">
          <div className="flex flex-col gap-4">
            <div className="pb-3 border-b border-[var(--border-hairline)]">
              <h2 className="tone-heading text-2xl font-bold text-[var(--text-primary)]">
                بخش دوم: جمینی اقتصادی سرور
              </h2>
              <p className="text-xs text-[var(--text-secondary)] mt-1 leading-6">
                اگر کلید شخصی وارد نکنید، برای حفظ سهمیه از مدل سبک{' '}
                <span className="font-mono">gemini-3.5-flash-lite</span> (یا موتور قوانین آفلاین) استفاده می‌شود.
              </p>
            </div>

            <div className="text-xs flex flex-col gap-2 text-[var(--text-secondary)]">
              <p>
                وضعیت کلید سرور جمینی:{' '}
                <strong
                  className={
                    serverStatus?.geminiConfigured
                      ? 'text-[var(--positive)]'
                      : 'text-[var(--warning)]'
                  }
                >
                  {serverStatus?.geminiConfigured
                    ? 'متصل روی سرور'
                    : 'تنظیم نشده — جایگزینی خودکار با موتور قوانین یا کلید شخصی شما'}
                </strong>
              </p>
              <p>
                کلید پیش‌فرض سرور سفارشی (<span className="font-mono">CUSTOM_AI_API_KEY</span>):{' '}
                <strong className={serverStatus?.customKeyConfigured ? 'text-[var(--positive)]' : 'text-[var(--text-muted)]'}>
                  {serverStatus?.customKeyConfigured ? 'فعال' : 'تنظیم نشده'}
                </strong>
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={testState.loading}
                onClick={() => void runTestConnection('gemini_lite')}
                className="px-3.5 py-2 text-xs font-semibold tone-elevated hover:border-[var(--border-strong)] text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
              >
                تست جمینی سرور
              </button>
              <button
                type="button"
                onClick={() => applyGlobalMode('rule_engine')}
                className="px-3.5 py-2 text-xs tone-subtle hover:border-[var(--border-strong)] cursor-pointer"
              >
                حالت آفلاین (صفر سهمیه)
              </button>
            </div>

            {/* Live Quota Usage */}
            <div className="pt-3 border-t border-[var(--border-hairline)] grid grid-cols-3 gap-2.5 text-center">
              <div className="tone-subtle p-2.5">
                <div className="font-mono tabular-nums text-base font-semibold text-[var(--text-primary)]">
                  {usage.customCalls}
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">فراخوانی سفارشی</div>
              </div>
              <div className="tone-subtle p-2.5">
                <div className="font-mono tabular-nums text-base font-semibold text-[var(--text-primary)]">
                  {usage.geminiLiteCalls}
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">فراخوانی سبک</div>
              </div>
              <div className="tone-subtle p-2.5">
                <div className="font-mono tabular-nums text-base font-semibold text-[var(--positive)]">
                  ~{usage.estimatedTokensSaved}
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">توکن صرفه‌جویی</div>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2 pt-3 border-t border-[var(--border-hairline)]">
            <div className="tone-subtle p-3 text-[11px] leading-6 text-[var(--text-secondary)]">
              <p className="font-semibold text-[var(--text-primary)] mb-1">
                پشتیبانی استقرار Vercel:
              </p>
              <p>
                بازیکنان هم می‌توانند از کلید شخصی خودشان در کادر سمت راست (سبک Cline) استفاده کنند و هم در صورت ثبت <span className="font-mono text-[var(--text-primary)]">GEMINI_API_KEY</span> در Vercel، جمینی اقتصادی به‌طور خودکار فعال می‌شود.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void onResetUsage()}
              className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] self-start cursor-pointer"
            >
              بازنشانی شمارنده مصرف
            </button>
          </div>
        </section>
      </div>

      {/* Role Routing Matrix (Collapsible when opened in compact Title modal so screen stays tidy) */}
      {compactOnTitle ? (
        <details className="tone-surface p-4">
          <summary className="cursor-pointer font-semibold text-sm text-[var(--text-primary)]">
            ماتریس پیشرفته مسیریابی نقش‌ها (تخصیص مدل مجزا برای هر بخش داستان)
          </summary>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 mt-4">
            {(Object.keys(ROLE_LABELS) as AIRole[]).map((role) => (
              <label key={role} className="tone-subtle p-3 flex flex-col gap-1.5 text-xs">
                <span className="font-medium text-[var(--text-primary)]">{ROLE_LABELS[role]}</span>
                <select
                  value={config.roleRoutes[role]}
                  onChange={(e) =>
                    onUpdateConfig({
                      ...config,
                      roleRoutes: {
                        ...config.roleRoutes,
                        [role]: e.target.value as AIProviderType,
                      },
                    })
                  }
                  className="px-2.5 py-1.5 bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)]"
                >
                  {(Object.keys(PROVIDER_LABELS) as AIProviderType[]).map((pt) => (
                    <option key={pt} value={pt}>
                      {PROVIDER_LABELS[pt]}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </details>
      ) : (
        <section className="tone-surface p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 mb-4 border-b border-[var(--border-hairline)]">
            <h3 className="tone-heading text-xl font-bold text-[var(--text-primary)]">
              ماتریس مسیریابی مدل‌ها بر اساس نقش
            </h3>
            <span className="text-xs text-[var(--text-muted)]">
              هر وظیفه می‌تواند به ارائه‌دهنده سفارشی (Cline)، جمینی سبک یا موتور قوانین داخلی سپرده شود
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            {(Object.keys(ROLE_LABELS) as AIRole[]).map((role) => (
              <label key={role} className="tone-subtle p-3 flex flex-col gap-1.5 text-xs">
                <span className="font-medium text-[var(--text-primary)]">{ROLE_LABELS[role]}</span>
                <select
                  value={config.roleRoutes[role]}
                  onChange={(e) =>
                    onUpdateConfig({
                      ...config,
                      roleRoutes: {
                        ...config.roleRoutes,
                        [role]: e.target.value as AIProviderType,
                      },
                    })
                  }
                  className="px-2.5 py-1.5 bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded text-[var(--text-primary)]"
                >
                  {(Object.keys(PROVIDER_LABELS) as AIProviderType[]).map((pt) => (
                    <option key={pt} value={pt}>
                      {PROVIDER_LABELS[pt]}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </section>
      )}

      {/* Local Save / Load Manager (Only rendered when active inside a session) */}
      {session && onSaveToSlot && onLoadSlot && onDeleteSlot && onDownloadJson && onImportJsonFile && (
        <section className="tone-surface p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-[var(--border-hairline)]">
            <h3 className="tone-heading text-xl font-bold text-[var(--text-primary)]">
              مدیریت ذخیره و بارگذاری محلی (بدون دیتابیس)
            </h3>
            <span className="text-xs text-[var(--text-muted)]">
              ذخیره خودکار در مرورگر فعال است · امکان خروجی و بازیابی فایل JSON
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <input
              type="text"
              value={slotName}
              onChange={(e) => setSlotName(e.target.value)}
              placeholder={`نام اسلات ذخیره (پیش‌فرض: نوبت ${session.turn})`}
              className="flex-1 min-w-[200px] px-3 py-2 text-sm bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded-md text-[var(--text-primary)]"
            />
            <button
              type="button"
              onClick={() => {
                onSaveToSlot(slotName);
                setSlotName('');
              }}
              className="px-4 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-ink)] rounded-md flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Save size={14} />
              <span>ذخیره در اسلات</span>
            </button>
            <button
              type="button"
              onClick={onDownloadJson}
              className="px-4 py-2 text-xs tone-subtle hover:border-[var(--border-strong)] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Download size={14} />
              <span>دانلود فایل JSON</span>
            </button>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="px-4 py-2 text-xs tone-subtle hover:border-[var(--border-strong)] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Upload size={14} />
              <span>بازیابی از JSON</span>
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onImportJsonFile(f);
                e.target.value = '';
              }}
            />
          </div>

          {saveFeedback && (
            <p role="status" className="text-xs text-[var(--positive)]">
              {saveFeedback}
            </p>
          )}

          {saveSlots.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              هنوز ذخیره نام‌گذاری‌شده‌ای ثبت نشده است. ذخیره خودکار همیشه آخرین نوبت را نگه می‌دارد.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {saveSlots.map((slot) => (
                <div key={slot.id} className="tone-subtle p-3.5 flex flex-col gap-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <strong className="text-sm text-[var(--text-primary)]">{slot.name}</strong>
                    <span className="text-xs text-[var(--text-muted)] tabular-nums">
                      نوبت {slot.turn}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-muted)]">
                    {slot.scenarioTitle} · فصل {slot.chapter}
                  </p>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onLoadSlot(slot)}
                      className="flex-1 py-1.5 text-xs font-medium tone-surface hover:border-[var(--border-strong)] cursor-pointer"
                    >
                      بارگذاری
                    </button>
                    <button
                      type="button"
                      aria-label={`حذف ذخیره ${slot.name}`}
                      onClick={() => onDeleteSlot(slot.id)}
                      className="p-1.5 text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
