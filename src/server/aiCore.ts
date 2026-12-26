import crypto from 'node:crypto';
import { lookup } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';
import type { IncomingMessage, ServerResponse } from 'http';
import { GoogleGenAI } from '@google/genai';
import { checkTemporalEraText, normalizePersianCritic } from '../engine/consistencyCritic.js';

export interface VercelLikeRequest extends IncomingMessage {
  body?: unknown;
}

export interface VercelLikeResponse extends ServerResponse {
  status?: (code: number) => VercelLikeResponse;
  json?: (payload: unknown) => void;
}

// Lightweight in-memory usage tracker
export const serverUsage = {
  geminiLiteCalls: 0,
  geminiBalancedCalls: 0,
  customCalls: 0,
  errors: 0,
  estimatedTokensUsed: 0,
};

export function resetServerUsage() {
  serverUsage.geminiLiteCalls = 0;
  serverUsage.geminiBalancedCalls = 0;
  serverUsage.customCalls = 0;
  serverUsage.errors = 0;
  serverUsage.estimatedTokensUsed = 0;
  return serverUsage;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

/**
 * Normalizes OpenAI-compatible gateway URLs (e.g. TokenHarbor, OpenRouter, Groq, Ollama).
 * If the user pastes a base URL like `https://api.tokenharbor.com/v1` or `https://api.tokenharbor.com`,
 * this resolves it to `.../v1/chat/completions`.
 */
export function normalizeOpenAIEndpoint(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    if (
      cleanPath.endsWith('/chat/completions') ||
      cleanPath.endsWith('/completions') ||
      cleanPath.endsWith('/responses') ||
      cleanPath.endsWith('/api/chat') ||
      cleanPath.endsWith('/api/generate')
    ) {
      return parsed.toString();
    }
    if (!cleanPath || cleanPath === '') {
      parsed.pathname = '/v1/chat/completions';
    } else if (cleanPath.endsWith('/v1') || cleanPath.endsWith('/openai/v1')) {
      parsed.pathname = `${cleanPath}/chat/completions`;
    } else {
      parsed.pathname = `${cleanPath}/chat/completions`;
    }
    return parsed.toString();
  } catch {
    return trimmed;
  }
}

function normalizeHostIp(rawHost: string): string {
  const unbracketed = rawHost.trim().replace(/^\[|\]$/g, '').toLowerCase();
  const zoneIdx = unbracketed.indexOf('%');
  return zoneIdx >= 0 ? unbracketed.slice(0, zoneIdx) : unbracketed;
}

function extractMappedIpv4(ip: string): string | null {
  if (!ip.startsWith('::ffff:')) return null;
  const tail = ip.slice('::ffff:'.length);
  if (isIP(tail) === 4) return tail;
  const hexParts = tail.split(':');
  if (hexParts.length === 2 && /^[0-9a-f]{1,4}$/i.test(hexParts[0]) && /^[0-9a-f]{1,4}$/i.test(hexParts[1])) {
    const hi = parseInt(hexParts[0], 16);
    const lo = parseInt(hexParts[1], 16);
    return `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
  }
  return null;
}

export function isForbiddenIpAddress(
  rawIpOrHost: string,
  allowLocal: boolean
): { forbidden: boolean; metadata: boolean } {
  const host = normalizeHostIp(rawIpOrHost);
  if (!host) return { forbidden: true, metadata: false };

  if (
    host === '169.254.169.254' ||
    host === 'fd00:ec2::254' ||
    host === 'metadata.google.internal' ||
    host === 'metadata.goog'
  ) {
    return { forbidden: true, metadata: true };
  }

  const mappedIpv4 = extractMappedIpv4(host);
  const ipv4Candidate = mappedIpv4 ?? (isIP(host) === 4 ? host : null);
  if (ipv4Candidate) {
    const octets = ipv4Candidate.split('.').map((n) => Number(n));
    if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return { forbidden: true, metadata: false };
    }
    const [a, b] = octets;
    // Link-local 169.254.0.0/16 is always blocked
    if (a === 169 && b === 254) {
      return { forbidden: true, metadata: b === 254 && octets[2] === 169 && octets[3] === 254 };
    }
    if (allowLocal) return { forbidden: false, metadata: false };
    const isLocalOrPrivateV4 =
      a === 0 || // 0.0.0.0/8
      a === 10 || // 10.0.0.0/8
      a === 127 || // 127.0.0.0/8 loopback
      (a === 100 && b >= 64 && b <= 127) || // 100.64.0.0/10 CGNAT
      (a === 172 && b >= 16 && b <= 31) || // 172.16.0.0/12
      (a === 192 && b === 168) || // 192.168.0.0/16
      a >= 224; // multicast/reserved
    return { forbidden: isLocalOrPrivateV4, metadata: false };
  }

  if (isIP(host) === 6) {
    if (allowLocal) return { forbidden: false, metadata: false };
    const compact = host.toLowerCase();
    const isLoopbackOrPrivateV6 =
      compact === '::1' ||
      compact === '::' ||
      compact.startsWith('fc') ||
      compact.startsWith('fd') ||
      /^fe[89ab]/.test(compact) ||
      compact.startsWith('ff');
    return { forbidden: isLoopbackOrPrivateV6, metadata: false };
  }

  if (!allowLocal) {
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return { forbidden: true, metadata: false };
    }
  }
  return { forbidden: false, metadata: false };
}

// Validate external custom endpoint URL against SSRF (syntactic pass)
export function validateCustomEndpoint(rawUrl: string): { ok: boolean; url?: URL; error?: string } {
  const normalized = normalizeOpenAIEndpoint(rawUrl);
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return { ok: false, error: 'آدرس endpoint نامعتبر است.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'فقط پروتکل‌های http و https مجاز هستند.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'استفاده از اطلاعات کاربری در آدرس endpoint مجاز نیست.' };
  }

  const allowLocal = process.env.ALLOW_LOCAL_AI_PROXY === 'true';
  const check = isForbiddenIpAddress(parsed.hostname, allowLocal);

  if (check.metadata) {
    return { ok: false, error: 'اتصال به آدرس متادیتای داخلی مجاز نیست.' };
  }
  if (check.forbidden) {
    return {
      ok: false,
      error:
        'اتصال سرور به آدرس محلی/خصوصی مسدود است. برای اتصال محلی مانند Ollama، مقدار ALLOW_LOCAL_AI_PROXY="true" را در تنظیمات سرور قرار دهید.',
    };
  }
  return { ok: true, url: parsed };
}

export type PinnedDnsCandidate = { ip: string; family: 4 | 6 };

export function sortDnsCandidatesIpv4First(
  records: Array<{ address: string; family?: number }>
): PinnedDnsCandidate[] {
  const mapped: PinnedDnsCandidate[] = records.map((rec) => ({
    ip: rec.address,
    family: rec.family === 6 ? 6 : 4,
  }));
  // Prefer IPv4 first because serverless runtimes (e.g., Vercel/AWS Lambda) are commonly IPv4-only outbound
  return mapped.sort((a, b) => a.family - b.family);
}

// Async validation with DNS resolution check returning validated IPv4-first pinned candidates to prevent DNS rebinding TOCTOU
export async function validateCustomEndpointAsync(
  rawUrl: string
): Promise<{
  ok: boolean;
  url?: URL;
  pinnedIp?: string;
  pinnedFamily?: 4 | 6;
  pinnedCandidates?: PinnedDnsCandidate[];
  error?: string;
}> {
  const baseCheck = validateCustomEndpoint(rawUrl);
  if (!baseCheck.ok || !baseCheck.url) {
    return baseCheck;
  }

  const host = normalizeHostIp(baseCheck.url.hostname);
  const allowLocal = process.env.ALLOW_LOCAL_AI_PROXY === 'true';
  const ipVer = isIP(host);
  if (ipVer === 0) {
    try {
      const records = await lookup(host, { all: true });
      if (!records || records.length === 0) {
        return { ok: false, error: 'آدرس IP معتبری برای دامنه مقصد یافت نشد.' };
      }
      for (const rec of records) {
        const ipCheck = isForbiddenIpAddress(rec.address, allowLocal);
        if (ipCheck.metadata) {
          return { ok: false, error: 'دامنه مقصد به آدرس متادیتای داخلی اشاره دارد و مسدود شد.' };
        }
        if (ipCheck.forbidden) {
          return {
            ok: false,
            error:
              'دامنه مقصد به یک آدرس خصوصی یا محلی اشاره دارد و مسدود است.',
          };
        }
      }
      const candidates = sortDnsCandidatesIpv4First(records);
      const chosen = candidates[0];
      return {
        ...baseCheck,
        pinnedIp: chosen.ip,
        pinnedFamily: chosen.family,
        pinnedCandidates: candidates,
      };
    } catch {
      return { ok: false, error: 'تطبیق نام دامنه مقصد ممکن نشد.' };
    }
  }
  const singleFamily: 4 | 6 = ipVer === 6 ? 6 : 4;
  return {
    ...baseCheck,
    pinnedIp: host,
    pinnedFamily: singleFamily,
    pinnedCandidates: [{ ip: host, family: singleFamily }],
  };
}

export function extractCustomText(data: unknown): string {
  if (!data || typeof data !== 'object') return '';
  const obj = data as {
    choices?: Array<{
      message?: { content?: string | Array<{ type?: string; text?: string }> };
      text?: string;
    }>;
    message?: { content?: string | Array<{ type?: string; text?: string }> };
    output_text?: string;
    response?: string;
  };

  const flattenContent = (
    content: string | Array<{ type?: string; text?: string }> | undefined
  ): string => {
    if (typeof content === 'string') return content.trim();
    if (Array.isArray(content)) {
      return content
        .map((part) => (typeof part?.text === 'string' ? part.text : ''))
        .join('')
        .trim();
    }
    return '';
  };

  return (
    flattenContent(obj.choices?.[0]?.message?.content) ||
    (typeof obj.choices?.[0]?.text === 'string' ? obj.choices[0].text.trim() : '') ||
    flattenContent(obj.message?.content) ||
    (typeof obj.output_text === 'string' ? obj.output_text.trim() : '') ||
    (typeof obj.response === 'string' ? obj.response.trim() : '') ||
    ''
  );
}

const TONE_INSTRUCTIONS: Record<string, string> = {
  horror:
    'لحن روایت: ترسناک، سنگین، پرتنش، رازآلود و اتمسفریک به فارسی روان. سایه‌ها و سکوت را حس‌پذیر توصیف کن، اما از افشای حقایق محرمانه یا نقض قوانین منابع خودداری کن.',
  detective:
    'لحن روایت: پلیسی، نوآر، دقیق، منطقی و پر از جزئیات پرونده به فارسی روان. بر شواهد، تناقض گفته‌ها و زمان‌بندی تأکید کن و قوانین منابع را کاملاً محترم بشمار.',
  comedy:
    'لحن روایت: خنده‌دار، طنز موقعیت، باهوشانه و کمی کنایه‌آمیز به فارسی صمیمی و خوش‌خوان؛ بدون اینکه منطق بازی، سرنخ‌ها یا محدودیت‌های منابع خراب شود.',
};

const ROLE_INSTRUCTIONS: Record<string, string> = {
  action_parsing:
    'متن بازیکن را تحلیل کن، بندها را به چهار دسته action (اقدام واقعی)، constraint (محدودیت)، context (زمینه) و expected_outcome (نتیجه مورد انتظار) تفکیک کن، و primaryObjective و constraints و stepهای اجرایی واقعی را استخراج کن. هرگز عبارت‌های غیرعملیاتی را به‌عنوان اقدام تکمیل‌شده برنگردان.',
  character_dialogue:
    'به‌عنوان یک شخصیت داخل جهان بازی کوتاه و طبیعی پاسخ بده. لحن و تصمیم تو باید با ویژگی‌های شناختی، نیازها، روابط و خاطرات شخصیت در cognitiveProfile هم‌راستا باشد. هرگز خارج از اطلاعاتی که به تو داده شده حرف نزن و نام اتاق یا سرنخ کشف‌نشده را نیاور.',
  character_reasoning:
    'استدلال داخلی شخصیت را در ۲ تا ۳ جمله کوتاه بر اساس لایه‌های شناختی (L1 شخصیت پایه، L2 منافع و نیازها، L3 حالت روانی، L4 روابط، L5 باورها، L6 خاطرات و L7 اهداف) و فقط بر پایه اطلاعات مجاز بیان کن.',
  advisor:
    'به‌عنوان مشاور نزدیک بازیکن (غیر همه‌چیزدان!) در ۲ تا ۴ جمله پیشنهاد محتاطانه، طبیعی و متناسب با لحن داستان بده.',
  game_director:
    'به‌عنوان مدیر داستان، فقط همان نتیجه قطعی موتور بازی را در ۲ تا ۳ جمله جذاب بازنویسی کن. هرگز سرنخ قفل‌نشده، اسم ابزار کشف‌نشده یا اتاق متفاوتی خارج از context اضافه نکن.',
  hint_generation:
    'یک راهنمایی غیرمستقیم و طبیعی ارائه بده که بدون لو دادن جواب نهایی، توجه بازیکن را به سرنخ بعدی جلب کند.',
  scenario_generation:
    'یک ایده سناریوی کوتاه و ساختاریافته با عنوان، مکان، تضاد اصلی و دو سرنخ پیشنهاد بده.',
  conversation_summary:
    'تاریخچه کوتاه‌شده را در ۲ تا ۳ جمله دقیق و فارسی خلاصه کن.',
  grounded_narrator:
    'تو راوی مستند و ضداسپویل هستی. روایت را دقیقاً بر پایه factsAllowed، causalReasoning، reliabilityTags و moodDeltas بنویس. هرگز هیچ موردی از forbiddenSpoilers یا نتیجه‌گیری بدون مدرک را وارد متن نکن.',
  opponent_reasoning:
    'تو مغز راهبردی مستقل جناح حریف هستی. فقط بر پایه context ایزوله جناح خودت (منابع، شواهد خودت، شخصیت‌های شناخته‌شده، اتاق‌های مجاور و رویدادهای قابل‌مشاهده) بهترین اقدام تاکتیکی را در قالب JSON معتبر انتخاب کن.',
};

function estimateTokens(text: string): number {
  return Math.max(1, Math.round(text.length / 3.5));
}

function compactValueDepth(value: unknown, maxArrayLen: number, maxStrLen: number, depth = 0): unknown {
  if (value === null || value === undefined || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'string') {
    return value.length > maxStrLen ? `${value.slice(0, maxStrLen)}…` : value;
  }
  if (depth >= 4) {
    return Array.isArray(value) ? `[${value.length} items]` : '[object]';
  }
  if (Array.isArray(value)) {
    return value
      .slice(0, maxArrayLen)
      .map((item) => compactValueDepth(item, maxArrayLen, maxStrLen, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = compactValueDepth(v, maxArrayLen, maxStrLen, depth + 1);
    }
    return out;
  }
  return String(value);
}

/**
 * Structured token-budgeted JSON compactor (P1-02):
 * Always returns valid, complete JSON within `maxChars` by prioritizing critical keys
 * and progressively trimming nested arrays/strings instead of slicing mid-JSON.
 */
export function compactContextForTokenBudget(
  context: Record<string, unknown>,
  maxChars: number
): string {
  const full = JSON.stringify(context ?? {});
  if (full.length <= maxChars) return full;

  const priorityKeys = [
    'currentLocation',
    'intent',
    'npcName',
    'targetActorName',
    'storyYear',
    'eraLabel',
    'chapter',
    'turn',
    'forbiddenTerms',
    'forbiddenSpoilers',
    'cognitiveProfile',
    'allowedKnowledge',
    'consequences',
    'resolvedStepEffects',
    'locations',
    'actors',
    'wizardPhase',
    'scenario',
  ];

  const orderedKeys = [
    ...priorityKeys.filter((k) => k in context),
    ...Object.keys(context).filter((k) => !priorityKeys.includes(k)),
  ];

  const tiers: Array<{ maxArr: number; maxStr: number }> = [
    { maxArr: 8, maxStr: 240 },
    { maxArr: 5, maxStr: 160 },
    { maxArr: 3, maxStr: 110 },
    { maxArr: 2, maxStr: 70 },
    { maxArr: 1, maxStr: 45 },
  ];

  for (const tier of tiers) {
    const packed: Record<string, unknown> = {};
    for (const key of orderedKeys) {
      const compacted = compactValueDepth(context[key], tier.maxArr, tier.maxStr, 0);
      const candidate = { ...packed, [key]: compacted };
      const serialized = JSON.stringify(candidate);
      if (serialized.length <= maxChars) {
        packed[key] = compacted;
      } else if (key === 'cognitiveProfile' && compacted && typeof compacted === 'object') {
        // Keep highest-priority cognitive layers if full profile is slightly over budget
        const cog = compacted as Record<string, unknown>;
        const cogOrder = ['identity', 'L1', 'L4', 'L3', 'L5', 'L6', 'L7', 'L2', 'taskFocus'];
        const trimmedCog: Record<string, unknown> = {};
        for (const ck of [...cogOrder.filter((x) => x in cog), ...Object.keys(cog).filter((x) => !cogOrder.includes(x))]) {
          const nextCog = { ...trimmedCog, [ck]: cog[ck] };
          if (JSON.stringify({ ...packed, [key]: nextCog }).length <= maxChars) {
            trimmedCog[ck] = cog[ck];
          }
        }
        if (Object.keys(trimmedCog).length > 0) {
          packed[key] = trimmedCog;
        }
      }
    }
    const result = JSON.stringify(packed);
    if (result.length <= maxChars && Object.keys(packed).length > 0) {
      return result;
    }
  }

  return JSON.stringify({
    truncated: true,
    storyYear: typeof context.storyYear === 'number' ? context.storyYear : undefined,
    currentLocation:
      typeof context.currentLocation === 'string'
        ? context.currentLocation.slice(0, 60)
        : undefined,
  });
}

export function extractJsonObject(rawText: string): Record<string, unknown> | null {
  const cleaned = rawText.replace(/```json|```/gi, '').trim();
  const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return null;
  try {
    const parsed = JSON.parse(jsonMatch[0]);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export function buildScenarioWizardInstruction(
  wizardPhase: string,
  tone: string,
  storyYear: number
): string {
  const eraRule = `سال قطعی وقوع داستان ${storyYear} است. فقط فناوری، اسناد و ابزارهای واقعی موجود در سال ${storyYear} استفاده شوند. نام شخصیت‌ها اصالت انگلیسی داشته باشند اما حتماً به خط فارسی نوشته شوند (مثل آرتور فینچ، کلارا ونس) و تمام متن‌ها فارسی روان باشند.`;
  const toneRule = TONE_INSTRUCTIONS[tone] ?? TONE_INSTRUCTIONS.detective;

  if (wizardPhase === 'plot' || wizardPhase === 'parse_text') {
    return [
      'تو معمار طراحی سناریوی بازی تعاملی هستی. فقط یک شیء JSON خام و معتبر بدون هیچ توضیح اضافه یا markdown برگردان.',
      eraRule,
      toneRule,
      'ساختار JSON مورد انتظار:',
      '{"title":"عنوان کوتاه","subtitle":"خلاصه یک‌خطی","setting":"محیط داستان","canon":[{"id":"can_1","category":"culprit|motive|timeline|false_lead","title":"عنوان حقیقت","truth":"حقیقت پنهان فارسی"}],"locations":[{"id":"loc_1","name":"نام اتاق یا بخش","description":"توضیح کوتاه","securityLevel":1,"environmentalCondition":"شرایط محیط","connectedTo":["loc_2"]}],"evidence":[{"id":"ev_1","title":"نام مدرک","summary":"توضیح مدرک","kind":"direct|physical|indirect|witness|false_lead","locationId":"loc_1"}],"chapters":[{"number":1,"title":"عنوان فصل","summary":"خلاصه فصل","startTurn":0}],"tasks":[{"id":"task_1","title":"عنوان مأموریت","description":"توضیح","type":"MAIN|OPTIONAL","durationMinutes":35,"dependsOnTaskIds":[]}]}',
      'حداقل ۳ اتاق متصل و ۳ مدرک (حداقل ۲ مدرک واقعی در اتاق‌ها + ۱ سرنخ انحرافی) و ۳ حقیقت Canon و ۳ فصل بساز.',
    ].join('\n');
  }

  if (wizardPhase === 'characters') {
    return [
      'تو طراح شخصیت‌های سناریوی بازی تعاملی هستی. فقط یک شیء JSON خام و معتبر بدون markdown برگردان.',
      eraRule,
      toneRule,
      'همه نام‌های شخصیت‌ها اصالت انگلیسی داشته باشند اما با نگارش فارسی نوشته شوند (مثل آرتور فینچ، کلارا ونس). فقط ۱ شخصیت با kind="player" باشد.',
      'ساختار JSON مورد انتظار:',
      '{"actors":[{"id":"act_player","name":"نام انگلیسی با نگارش فارسی مثل آرتور ونس","roleTitle":"سمت به فارسی","kind":"player|npc|hidden_npc|ai_opponent","locationId":"loc_1","backstory":"پیشینه کوتاه فارسی","primaryGoal":"هدف اصلی فارسی","hiddenAgenda":"هدف پنهان اختیاری","activationChapter":2,"activationConditionLabel":"شرط ظهور فقط برای hidden_npc"}]}',
      'فقط از شناسه‌های locationId که در context آمده استفاده کن.',
    ].join('\n');
  }

  return [
    'تو طراح ماتریس محدودیت‌های دانایی در موتور بازی هستی. فقط یک شیء JSON خام و معتبر بدون markdown برگردان.',
    eraRule,
    'برای هر اطلاعات مشخص کن هر کاراکتر در چه سطحی است: knows_start (از ابتدا می‌داند) | conditional (مشروط به مدرک یا بازجویی) | blind_spot (نقطه کور / ناآگاه). حقیقت عامل اصلی را برای بازیکن (player) در blind_spot بگذار تا بازی اسپویل نشود!',
    'ساختار JSON مورد انتظار:',
    '{"knowledge":[{"id":"kn_1","title":"عنوان دانش","content":"متن دقیق فارسی","isTrue":true,"locationId":"loc_1","revealCondition":"شرط افشا فارسی","actorAccess":{"act_player":"blind_spot"}}]}',
    '۴ تا ۶ ردیف دانایی متنوع شامل حقیقت پنهان و حداقل ۱ باور غلط (isTrue=false) بساز.',
  ].join('\n');
}

async function callGemini(params: {
  model: string;
  thinkingLevel: 'minimal' | 'low';
  systemInstruction: string;
  userInput: string;
  jsonMode?: boolean;
}): Promise<{ text: string; tokens: number }> {
  const ai = getGeminiClient();
  if (!ai) {
    throw new Error(
      'کلید سرور جمینی (GEMINI_API_KEY) در این سرور تنظیم نشده است. اگر پروژه را روی Vercel مستقر کرده‌اید، متغیر GEMINI_API_KEY را در Vercel Environment Variables اضافه کنید یا از «موتور قوانین داخلی» / «API قابل تنظیم» استفاده نمایید.'
    );
  }

  const interaction = await ai.interactions.create({
    model: params.model,
    input: params.userInput,
    system_instruction: params.systemInstruction,
    ...(params.jsonMode
      ? {
          response_format: {
            type: 'text' as const,
            mime_type: 'application/json',
          },
        }
      : {}),
    generation_config: {
      thinking_level: params.thinkingLevel,
    },
    store: false,
  });

  const text = interaction.output_text?.trim() ?? '';
  if (!text) {
    throw new Error('پاسخ متنی خالی از سرویس جمینی دریافت شد.');
  }

  const tokens = estimateTokens(params.systemInstruction + params.userInput + text);
  return { text, tokens };
}

export function resolveCustomApiKey(
  providedKey?: string,
  envKey = process.env.CUSTOM_AI_API_KEY,
  targetEndpoint?: string,
  envEndpoint = process.env.CUSTOM_AI_ENDPOINT
): string {
  const trimmedProvided = typeof providedKey === 'string' ? providedKey.trim() : '';
  if (trimmedProvided) return trimmedProvided;

  const trimmedEnvKey = typeof envKey === 'string' ? envKey.trim() : '';
  if (!trimmedEnvKey) return '';

  // Never send server-side CUSTOM_AI_API_KEY to an arbitrary user-supplied origin
  const cleanTarget = typeof targetEndpoint === 'string' ? targetEndpoint.trim() : '';
  if (cleanTarget) {
    const cleanEnvEndpoint = typeof envEndpoint === 'string' ? envEndpoint.trim() : '';
    if (!cleanEnvEndpoint) return '';
    try {
      const targetOrigin = new URL(normalizeOpenAIEndpoint(cleanTarget)).origin;
      const envOrigin = new URL(normalizeOpenAIEndpoint(cleanEnvEndpoint)).origin;
      if (targetOrigin !== envOrigin) return '';
    } catch {
      return '';
    }
  }
  return trimmedEnvKey;
}

export function extractClientIp(req: {
  headers?: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
}): string {
  if (process.env.TRUST_PROXY === 'true') {
    const fwd = req.headers?.['x-forwarded-for'];
    const rawFwd = Array.isArray(fwd) ? fwd[0] : fwd;
    if (typeof rawFwd === 'string' && rawFwd.trim()) {
      return rawFwd.split(',')[0].trim();
    }
  }
  return req.socket?.remoteAddress || 'unknown';
}

export function checkApiAuth(
  headers: Record<string, string | string[] | undefined> | undefined,
  secret = process.env.API_AUTH_SECRET
): { ok: boolean; error?: string } {
  const expected = typeof secret === 'string' ? secret.trim() : '';
  const mustRequire = process.env.REQUIRE_API_AUTH === 'true';
  if (!expected) {
    if (mustRequire) {
      return { ok: false, error: 'احراز هویت سرور پیکربندی نشده است.' };
    }
    return { ok: true };
  }

  const authHeaderRaw = headers?.authorization ?? headers?.Authorization;
  const authHeader = Array.isArray(authHeaderRaw) ? authHeaderRaw[0] : authHeaderRaw;
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return { ok: false, error: 'احراز هویت سرور لازم است.' };
  }
  const provided = authHeader.slice('Bearer '.length).trim();
  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  if (
    expectedBuf.length !== providedBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, providedBuf)
  ) {
    return { ok: false, error: 'کلید دسترسی سرور نامعتبر است.' };
  }
  return { ok: true };
}

const rateBuckets = new Map<string, number[]>();

export function resetRateLimitsForTest(): void {
  rateBuckets.clear();
}

export function checkRateLimit(
  ip: string,
  bucket: 'ai_route' | 'ai_test' | 'ai_reset',
  maxPerMinute?: number
): { ok: boolean; retryAfterSec?: number } {
  const limit =
    maxPerMinute ?? (bucket === 'ai_reset' ? 10 : bucket === 'ai_test' ? 20 : 60);
  const key = `${bucket}:${ip || 'unknown'}`;
  const now = Date.now();
  const windowMs = 60_000;
  const timestamps = (rateBuckets.get(key) ?? []).filter((ts) => now - ts < windowMs);
  if (timestamps.length >= limit) {
    const oldest = timestamps[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
    rateBuckets.set(key, timestamps);
    return { ok: false, retryAfterSec };
  }
  timestamps.push(now);
  rateBuckets.set(key, timestamps);
  if (rateBuckets.size > 1000) {
    for (const [k, vals] of rateBuckets.entries()) {
      if (vals.every((ts) => now - ts >= windowMs)) rateBuckets.delete(k);
    }
  }
  return { ok: true };
}

export function sanitizeProviderErrorMessage(message: string, secretKey?: string): string {
  let clean = message;
  const trimmedSecret = typeof secretKey === 'string' ? secretKey.trim() : '';
  if (trimmedSecret && trimmedSecret.length >= 4) {
    clean = clean.split(trimmedSecret).join('[REDACTED]');
  }
  return clean.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]');
}

export interface CustomProviderDiagnostics {
  requestId: string;
  endpointInput: string;
  resolvedEndpoint: string;
  modelName: string;
  pinnedIp?: string;
  pinnedFamily?: 4 | 6;
  keySource: 'browser_input' | 'server_env' | 'none';
  keyLength: number;
  keyPrefix: string;
  keyHasWhitespace: boolean;
  keyHasNonAscii: boolean;
  keyFingerprint: string;
  httpStatus?: number;
  elapsedMs: number;
  providerRequestId?: string;
  errorSummary?: string;
}

export class CustomProviderError extends Error {
  diagnostics: CustomProviderDiagnostics;
  constructor(message: string, diagnostics: CustomProviderDiagnostics) {
    super(message);
    this.name = 'CustomProviderError';
    this.diagnostics = diagnostics;
  }
}

export function buildSafeKeyDiagnostics(
  rawProvidedKey: string | undefined,
  effectiveKey: string,
  envKeyPresent: boolean
): Pick<
  CustomProviderDiagnostics,
  'keySource' | 'keyLength' | 'keyPrefix' | 'keyHasWhitespace' | 'keyHasNonAscii' | 'keyFingerprint'
> {
  const hasRawProvided = typeof rawProvidedKey === 'string' && rawProvidedKey.length > 0;
  const trimmedProvided = typeof rawProvidedKey === 'string' ? rawProvidedKey.trim() : '';
  const keySource: 'browser_input' | 'server_env' | 'none' = trimmedProvided
    ? 'browser_input'
    : effectiveKey && envKeyPresent
      ? 'server_env'
      : 'none';
  const inspected = hasRawProvided ? rawProvidedKey : effectiveKey;
  const keyHasWhitespace = /\s/.test(inspected);
  const keyHasNonAscii = /[^\x20-\x7E]/.test(effectiveKey);
  const keyLength = effectiveKey.length;
  const keyPrefix = keyLength >= 12 ? `${effectiveKey.slice(0, 4)}…` : keyLength > 0 ? '[short]' : '';
  const keyFingerprint = effectiveKey
    ? crypto.createHash('sha256').update(effectiveKey).digest('hex').slice(0, 8)
    : 'none';

  return {
    keySource,
    keyLength,
    keyPrefix,
    keyHasWhitespace,
    keyHasNonAscii,
    keyFingerprint,
  };
}

async function postJsonPinned(
  targetUrl: URL,
  pinnedIp: string,
  pinnedFamily: 4 | 6,
  headers: Record<string, string>,
  body: string,
  timeoutMs: number
): Promise<{ status: number; body: string; providerRequestId?: string }> {
  const isHttps = targetUrl.protocol === 'https:';
  const transport = isHttps ? https : http;
  const bodyBuf = Buffer.from(body, 'utf8');
  const reqHeaders: Record<string, string | number> = {
    ...headers,
    Host: targetUrl.host,
    'Content-Length': bodyBuf.byteLength,
  };
  const port = targetUrl.port ? Number(targetUrl.port) : isHttps ? 443 : 80;
  const pathWithQuery = `${targetUrl.pathname}${targetUrl.search}`;

  return new Promise((resolve, reject) => {
    const req = transport.request(
      {
        hostname: pinnedIp,
        family: pinnedFamily,
        port,
        path: pathWithQuery,
        method: 'POST',
        headers: reqHeaders,
        timeout: timeoutMs,
        ...(isHttps ? { servername: normalizeHostIp(targetUrl.hostname) } : {}),
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          res.resume();
          reject(new Error('تغییر مسیر (redirect) به آدرس دیگر مجاز نیست.'));
          return;
        }
        const chunks: Buffer[] = [];
        let total = 0;
        const maxBytes = 2 * 1024 * 1024;
        res.on('data', (chunk: Buffer) => {
          total += chunk.length;
          if (total <= maxBytes) chunks.push(chunk);
        });
        res.on('end', () => {
          const reqIdRaw =
            res.headers['x-th-request-id'] ??
            res.headers['x-request-id'] ??
            res.headers['cf-ray'];
          const providerRequestId = Array.isArray(reqIdRaw) ? reqIdRaw[0] : reqIdRaw;
          resolve({
            status,
            body: Buffer.concat(chunks).toString('utf8'),
            providerRequestId: typeof providerRequestId === 'string' ? providerRequestId : undefined,
          });
        });
        res.on('error', reject);
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error('زمان انتظار پاسخ از ارائه‌دهنده به پایان رسید.'));
    });
    req.on('error', reject);
    req.write(bodyBuf);
    req.end();
  });
}

async function callCustomProvider(params: {
  endpoint: string;
  modelName: string;
  apiKey?: string;
  maxTokens: number;
  temperature: number;
  topP?: number;
  retryCount?: number;
  jsonMode?: boolean;
  timeoutMs: number;
  systemInstruction: string;
  userInput: string;
}): Promise<{
  text: string;
  tokens: number;
  resolvedEndpoint: string;
  diagnostics: CustomProviderDiagnostics;
}> {
  const startedAt = Date.now();
  const requestId = crypto.randomBytes(4).toString('hex');
  const resolvedInput = params.endpoint.trim() || process.env.CUSTOM_AI_ENDPOINT || '';
  const resolvedModel = params.modelName.trim() || process.env.CUSTOM_AI_MODEL || 'gpt-4o-mini';

  const customKey = resolveCustomApiKey(
    params.apiKey,
    process.env.CUSTOM_AI_API_KEY,
    resolvedInput,
    process.env.CUSTOM_AI_ENDPOINT
  );
  const keyDiag = buildSafeKeyDiagnostics(
    params.apiKey,
    customKey,
    Boolean(process.env.CUSTOM_AI_API_KEY?.trim())
  );

  const baseDiag: CustomProviderDiagnostics = {
    requestId,
    endpointInput: resolvedInput,
    resolvedEndpoint: normalizeOpenAIEndpoint(resolvedInput),
    modelName: resolvedModel,
    ...keyDiag,
    elapsedMs: 0,
  };

  const validation = await validateCustomEndpointAsync(resolvedInput);
  if (!validation.ok || !validation.url || !validation.pinnedIp) {
    baseDiag.elapsedMs = Date.now() - startedAt;
    baseDiag.errorSummary = validation.error ?? 'آدرس ارائه‌دهنده نامعتبر است.';
    console.error('[ai-custom]', JSON.stringify(baseDiag));
    throw new CustomProviderError(baseDiag.errorSummary, baseDiag);
  }

  baseDiag.resolvedEndpoint = validation.url.toString();
  baseDiag.pinnedIp = validation.pinnedIp;
  baseDiag.pinnedFamily = validation.pinnedFamily ?? 4;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (customKey) {
    headers['Authorization'] = `Bearer ${customKey}`;
  }

  const maxAttempts = Math.min(Math.max(1, (params.retryCount ?? 1) + 1), 3);
  let includeJsonFormat = Boolean(params.jsonMode);
  let lastError: Error | null = null;
  const effectiveTimeoutMs = Math.min(Math.max(3000, params.timeoutMs || 15000), 30000);

  const candidates: PinnedDnsCandidate[] =
    validation.pinnedCandidates && validation.pinnedCandidates.length > 0
      ? validation.pinnedCandidates
      : [{ ip: validation.pinnedIp, family: validation.pinnedFamily ?? 4 }];

  const isConnectLevelError = (err: unknown): boolean => {
    const code = (err as { code?: string } | null)?.code;
    return (
      code === 'ENETUNREACH' ||
      code === 'EHOSTUNREACH' ||
      code === 'ECONNREFUSED' ||
      code === 'ETIMEDOUT' ||
      code === 'ECONNRESET'
    );
  };

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const payload: Record<string, unknown> = {
        model: resolvedModel,
        messages: [
          { role: 'system', content: params.systemInstruction },
          { role: 'user', content: params.userInput },
        ],
        max_tokens: Math.min(Math.max(64, params.maxTokens || 400), 1600),
        temperature: typeof params.temperature === 'number' ? params.temperature : 0.7,
      };
      if (typeof params.topP === 'number' && params.topP > 0 && params.topP <= 1) {
        payload.top_p = params.topP;
      }
      if (includeJsonFormat) {
        payload.response_format = { type: 'json_object' };
      }

      const bodyString = JSON.stringify(payload);
      let resp: { status: number; body: string; providerRequestId?: string } | null = null;
      let connectErr: unknown = null;
      for (const candidate of candidates) {
        baseDiag.pinnedIp = candidate.ip;
        baseDiag.pinnedFamily = candidate.family;
        try {
          resp = await postJsonPinned(
            validation.url,
            candidate.ip,
            candidate.family,
            headers,
            bodyString,
            effectiveTimeoutMs
          );
          connectErr = null;
          break;
        } catch (err) {
          connectErr = err;
          if (!isConnectLevelError(err)) {
            throw err;
          }
        }
      }
      if (!resp) {
        throw connectErr ?? new Error('اتصال به آدرس ارائه‌دهنده ممکن نشد.');
      }

      baseDiag.httpStatus = resp.status;
      baseDiag.providerRequestId = resp.providerRequestId;

      if (resp.status < 200 || resp.status >= 300) {
        // Some OpenAI-compatible gateways/models reject response_format: json_object — retry without it
        if (includeJsonFormat && (resp.status === 400 || resp.status === 422)) {
          includeJsonFormat = false;
          continue;
        }
        const safeBody = resp.body.slice(0, 220);
        const isTokenHarbor401 =
          resp.status === 401 && validation.url.hostname.toLowerCase().includes('tokenharbor');
        const keyHint =
          resp.status === 401 && keyDiag.keySource === 'browser_input'
            ? isTokenHarbor401 && keyDiag.keyLength > 80
              ? ` | راهنما: کلید ذخیره‌شده در مرورگر ${keyDiag.keyLength} کاراکتر است (احتمالاً هنگام چسباندن کلید جدید روی کلید قبلی، کاراکتر اضافه باقی مانده). روی «پاک کردن کلید» بزنید و کلید را دوباره وارد کنید.`
              : ` | راهنما: روی «پاک کردن کلید» بزنید و کلید فعال خود را دوباره وارد کنید.`
            : '';
        const safeErr = sanitizeProviderErrorMessage(
          `خطای ارائه‌دهنده سفارشی (${resp.status}): ${safeBody}${keyHint}`,
          customKey
        );
        throw new Error(safeErr);
      }

      const data = JSON.parse(resp.body) as unknown;
      const text = extractCustomText(data);
      if (!text) {
        throw new Error('پاسخ متنی قابل خواندن از ارائه‌دهنده سفارشی دریافت نشد.');
      }

      baseDiag.elapsedMs = Date.now() - startedAt;
      console.info('[ai-custom]', JSON.stringify(baseDiag));

      return {
        text,
        tokens: estimateTokens(params.systemInstruction + params.userInput + text),
        resolvedEndpoint: validation.url.toString(),
        diagnostics: baseDiag,
      };
    } catch (err) {
      const msg =
        err instanceof Error
          ? sanitizeProviderErrorMessage(err.message, customKey)
          : 'خطای ناشناخته در ارتباط با ارائه‌دهنده سفارشی';
      lastError = new Error(msg);
    }
  }

  baseDiag.elapsedMs = Date.now() - startedAt;
  baseDiag.errorSummary = lastError?.message ?? 'اتصال به ارائه‌دهنده سفارشی برقرار نشد.';
  if (baseDiag.httpStatus && baseDiag.httpStatus >= 400 && baseDiag.httpStatus < 500) {
    console.warn('[ai-custom]', JSON.stringify(baseDiag));
  } else {
    console.error('[ai-custom]', JSON.stringify(baseDiag));
  }
  throw new CustomProviderError(baseDiag.errorSummary, baseDiag);
}

export function getAiStatusPayload() {
  const geminiConfigured = Boolean(
    process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
  );
  const customKeyConfigured = Boolean(process.env.CUSTOM_AI_API_KEY);
  const localProxyAllowed = process.env.ALLOW_LOCAL_AI_PROXY === 'true';

  return {
    geminiConfigured,
    geminiDefaultModel: 'gemini-3.5-flash-lite',
    geminiBalancedModel: 'gemini-helium',
    customKeyConfigured,
    customDefaultEndpoint: process.env.CUSTOM_AI_ENDPOINT || '',
    customDefaultModel: process.env.CUSTOM_AI_MODEL || '',
    localProxyAllowed,
    usage: serverUsage,
  };
}

export function getAiModelsPayload() {
  return {
    models: [
      {
        id: 'rule_engine',
        label: 'موتور قوانین داخلی (صفر سهمیه)',
        provider: 'local',
        thinkingLevel: 'none',
        quotaNote: 'کاملاً آفلاین و بدون مصرف API',
      },
      {
        id: 'gemini_lite',
        model: 'gemini-3.5-flash-lite',
        label: 'جمینی اقتصادی (gemini-3.5-flash-lite)',
        provider: 'gemini',
        thinkingLevel: 'minimal',
        quotaNote: 'پیشنهادی برای حفظ سهمیه در جریان بازی',
      },
      {
        id: 'gemini_balanced',
        model: 'gemini-helium',
        label: 'جمینی متعادل (gemini-helium)',
        provider: 'gemini',
        thinkingLevel: 'low',
        quotaNote: 'مناسب برای ساخت سناریو یا صحنه‌های کلیدی',
      },
      {
        id: 'custom_openai',
        label: 'ارائه‌دهنده قابل تنظیم (OpenAI-Compatible / TokenHarbor)',
        provider: 'custom',
        thinkingLevel: 'custom',
        quotaNote: 'متصل به آدرس و مدل دلخواه شما',
      },
    ],
  };
}

export async function handleAiTest(body: Record<string, unknown>): Promise<{
  status: number;
  payload: Record<string, unknown>;
}> {
  try {
    const provider = String(body?.provider ?? 'gemini_lite');
    const customProvider = (body?.customProvider ?? {}) as Record<string, unknown>;

    if (provider === 'custom_openai') {
      const result = await callCustomProvider({
        endpoint: String(customProvider?.endpoint ?? ''),
        modelName: String(customProvider?.modelName ?? ''),
        apiKey: typeof customProvider?.apiKey === 'string' ? customProvider.apiKey : undefined,
        maxTokens: 90,
        temperature: 0.3,
        topP: typeof customProvider?.topP === 'number' ? customProvider.topP : 0.9,
        retryCount: 0,
        jsonMode: false,
        timeoutMs: Number(customProvider?.timeoutMs ?? 15000),
        systemInstruction: 'پاسخ کوتاه و یک‌جمله‌ای به فارسی بده.',
        userInput: 'سلام، تست اتصال انجام شد؟',
      });
      serverUsage.customCalls += 1;
      serverUsage.estimatedTokensUsed += result.tokens;
      return {
        status: 200,
        payload: {
          ok: true,
          provider: 'custom_openai',
          resolvedEndpoint: result.resolvedEndpoint,
          sample: result.text,
          diagnostics: result.diagnostics,
        },
      };
    }

    const model = provider === 'gemini_balanced' ? 'gemini-helium' : 'gemini-3.5-flash-lite';
    const thinkingLevel = provider === 'gemini_balanced' ? 'low' : 'minimal';
    const result = await callGemini({
      model,
      thinkingLevel,
      systemInstruction: 'پاسخ بسیار کوتاه یک‌جمله‌ای به فارسی بده.',
      userInput: 'سلام، فقط تأیید کن اتصال هوش مصنوعی بازی برقرار است.',
    });
    if (provider === 'gemini_balanced') serverUsage.geminiBalancedCalls += 1;
    else serverUsage.geminiLiteCalls += 1;
    serverUsage.estimatedTokensUsed += result.tokens;
    return {
      status: 200,
      payload: { ok: true, provider: model, sample: result.text },
    };
  } catch (err) {
    serverUsage.errors += 1;
    const message = err instanceof Error ? err.message : 'خطای ناشناخته در تست اتصال.';
    const diagnostics = err instanceof CustomProviderError ? err.diagnostics : undefined;
    return {
      status: 502,
      payload: {
        ok: false,
        error: message,
        ...(diagnostics ? { diagnostics } : {}),
      },
    };
  }
}

export function applyServerNarrationCritic(
  rawText: string,
  context: Record<string, unknown>,
  skipForJson: boolean
): { text: string; filtered: boolean; reason?: string } {
  const clean = rawText.trim();
  if (skipForJson || !clean) {
    return { text: clean, filtered: false };
  }

  const storyYear = typeof context?.storyYear === 'number' ? context.storyYear : 2026;
  const eraViolations = checkTemporalEraText(clean, storyYear);
  if (eraViolations.length > 0) {
    const safeLoc =
      typeof context?.currentLocation === 'string' && context.currentLocation
        ? ` در «${context.currentLocation}»`
        : '';
    return {
      text: `گزارش صحنه${safeLoc} مطابق شرایط واقعی دوره (${storyYear}) ثبت شد و جزئیات ناسازگار با زمان پرونده پالایش گردید.`,
      filtered: true,
      reason: eraViolations[0].message,
    };
  }

  const forbiddenList = [
    ...(Array.isArray(context?.forbiddenTerms) ? context.forbiddenTerms : []),
    ...(Array.isArray(context?.forbiddenSpoilers) ? context.forbiddenSpoilers : []),
  ]
    .map((x) => String(x ?? '').trim())
    .filter((x) => x.length >= 4);

  const normClean = normalizePersianCritic(clean);
  for (const term of forbiddenList) {
    const normTerm = normalizePersianCritic(term);
    if (normTerm && normClean.includes(normTerm)) {
      return {
        text: 'اقدام طبق محدوده مجاز فعلی و بدون افشای داده‌های کشف‌نشده ثبت شد.',
        filtered: true,
        reason: `جلوگیری از افشای عبارت ممنوعه («${term}») در سرور`,
      };
    }
  }

  return { text: clean, filtered: false };
}

export async function handleAiRoute(body: Record<string, unknown>): Promise<{
  status: number;
  payload: Record<string, unknown>;
}> {
  try {
    const role = String(body?.role ?? 'game_director');
    const provider = String(body?.provider ?? 'gemini_lite');
    const tone = String(body?.tone ?? 'detective');
    const prompt = body?.prompt;
    const context = (body?.context ?? {}) as Record<string, unknown>;
    const customProvider = (body?.customProvider ?? {}) as Record<string, unknown>;

    if (typeof prompt !== 'string' || !prompt.trim()) {
      return { status: 400, payload: { ok: false, error: 'متن ورودی خالی است.' } };
    }

    const safeTone = TONE_INSTRUCTIONS[tone] ?? TONE_INSTRUCTIONS.detective;
    const safeRole = ROLE_INSTRUCTIONS[role] ?? ROLE_INSTRUCTIONS.game_director;
    const isIntentParse = role === 'action_parsing';
    const isOpponentReasoning = role === 'opponent_reasoning';
    const isCharacterReasoning = role === 'character_reasoning';
    const wizardPhase =
      role === 'scenario_generation' && typeof context?.wizardPhase === 'string'
        ? context.wizardPhase
        : '';
    const isWizardJson = Boolean(wizardPhase);
    const expectJsonOutput =
      isIntentParse || isWizardJson || isOpponentReasoning || isCharacterReasoning;
    const contextYear =
      typeof context?.storyYear === 'number' ? context.storyYear : 2026;

    const storyYearNote =
      typeof context?.storyYear === 'number'
        ? `زمینه تاریخی قطعی: داستان در سال ${context.storyYear} (${String(context.eraLabel ?? context.storyYear)}) رخ می‌دهد. هرگز ابزار یا فناوری خارج از آن دوره زمانی (مثلاً موبایل/دوربین مداربسته/اینترنت در دهه ۸۰ میلادی) را وارد روایت نکن.`
        : '';

    const requestPlan = isIntentParse && Boolean(context?.requestPlan);
    const systemInstruction = wizardPhase === 'simple_story'
      ? `داستان کاربر را به JSON تبدیل کن. فقط JSON خام، دقیقاً با همین ساختار نمونه و همه مقادیر رشته: ${JSON.stringify(context.example).slice(0, 3000)}. type یکی از player (دقیقاً یک نفر)، npc، enemy است. location و group باید عین نام تعریف‌شده باشند.`
      : isIntentParse
      ? [
          'تو مفسر هوشمند دستورات آزاد فارسی در موتور بازی «اتاق فرار هوش مصنوعی» هستی.',
          'فقط یک شیء JSON خام و معتبر بدون markdown برگردان با کلیدهای زیر:',
          requestPlan
            ? '{"intent":"INVESTIGATE|MOVE|NEGOTIATE|SUMMON_ACTOR|TEAM_BRIEF|ALLOCATE_RESOURCE|SHARE_KNOWLEDGE|STEALTH_ACT|REQUEST_APPROVAL|CONSULT_ADVISOR|CREATE_TASK|REST_RECOVER|ACCUSE|SABOTAGE_BETRAY|CUSTOM","mode":"READ_ONLY|OBSERVE_EXTERNAL|DIALOGUE|ACTION|COMPOUND|CLARIFICATION_REQUIRED","primaryObjective":"هدف اصلی کوتاه فارسی","targetActorId":null یا رشته,"targetLocationId":null یا رشته,"requestedManpower":null یا عدد,"visibility":"ACTOR_ONLY|TEAM_ONLY|PUBLIC","confidence":0 تا 1,"reasoning":"توضیح کوتاه فارسی","dialogueUtterance":"اگر بازیکن خطاب مستقیم یا سؤالی برای گفت‌وگو با یک شخصیت دارد متن خالص آن، وگرنه null","prohibitions":[{"type":"read_only|no_summon|no_report_request|no_new_task|no_npc_activation|no_npc_movement|no_new_event|no_time_advance|no_search|no_enter|no_touch_evidence|no_allocate_crew|no_resource_spend|no_threat_or_pressure|no_unverified_assumption","rawClause":"بند ممنوعیت فارسی"}],"softConstraints":["قیود نحوه اجرا یا قالب خروجی مثل با لحن آرام یا تفکیک مشاهده از حدس"],"expectedOutputShape":["اگر قالب مشخصی خواسته شده مثلاً direct_observations,inferences,unknowns"],"contexts":["توضیحات پس‌زمینه بدون اثر اجرایی"],"unparsedFragments":["فقط قطعات اجرایی واقعاً نامفهوم"],"steps":[{"order":1,"label":"عنوان کوتاه زیرمأموریت","rawClause":"عبارت دقیق فعل مثبت بازیکن","actionType":"social_approach|interrogate_question|pressure_tactic|forensic_check|scene_search|recruit_specialist|summon_move|intel_synthesis","subTaskKind":"scene_search|camera_map|keyholders|last_seen_witness|alibi_timeline|forensic_lock_fingerprint|entry_routes_ducts|document_motive|psych_pressure|summon_actor|interrogate|psychologist_eval|profile_lookup|team_brief|move|allocate_crew|stealth_act|share_knowledge|request_approval|accuse|create_task|sabotage|rest_recover|evidence_check|general","leverageChannel":"psychological_pressure|intimidation_threat|empathy_safety|logical_evidence|bribery_incentive|flattery_ego|social_intoxication|bluff_deception|peer_pressure|authority_order|null","targetActorRefs":[],"intensity":60,"isPersistenceAttempt":false,"desiredGoal":"هدف دقیق","estimatedTurns":1,"specialistRole":null}]}'
            : '{"intent":"INVESTIGATE|MOVE|NEGOTIATE|SUMMON_ACTOR|TEAM_BRIEF|ALLOCATE_RESOURCE|SHARE_KNOWLEDGE|STEALTH_ACT|REQUEST_APPROVAL|CONSULT_ADVISOR|CREATE_TASK|REST_RECOVER|ACCUSE|SABOTAGE_BETRAY|CUSTOM","targetActorId":null یا رشته,"targetLocationId":null یا رشته,"requestedManpower":null یا عدد,"visibility":"ACTOR_ONLY|TEAM_ONLY|PUBLIC","confidence":0 تا 1,"reasoning":"توضیح کوتاه فارسی"}',
          'تمایز حالت‌ها (mode): READ_ONLY (گزارش وضعیت/eventLog بدون تغییر جهان)، OBSERVE_EXTERNAL (مشاهده بیرونی یک اتاق بدون ورود/تماس)، DIALOGUE (فقط گفت‌وگو با یک شخصیت بدون جست‌وجو یا احضار)، ACTION (تک‌عملیات تغییر جهان)، COMPOUND (چند عملیات هم‌زمان).',
          'راهنما: اگر کاربر خلاصه اتفاقات یا اطلاعات/سوابق یک شخصیت را خواست، TEAM_BRIEF بگذار. اگر خواست کسی را احضار کنند یا بیاورند، SUMMON_ACTOR بگذار. فقط اگر صریحاً خواست با مشاور کل حرف بزند CONSULT_ADVISOR بگذار.',
          requestPlan
            ? 'قانون قطعی CommandEnvelope: جملات نفی‌شده یا ممنوعیت‌ها (مثل احضار نکن، بازرسی نکن، وارد نشو) را هرگز در آرایه steps قرار نده؛ آن‌ها را در prohibitions بنویس. قیدهای نحوه پاسخ و تفکیک مشاهده/حدس را در softConstraints بگذار (و از انتهای آن عبارت «پیشنهاد» نبُر). فقط افعال مثبت و درخواستی بازیکن در steps بیایند و خودت روایت یا سرنخ نساز.'
            : '',
          'فقط از شناسه‌هایی استفاده کن که در context آمده‌اند. هیچ چیز دیگری خارج از JSON ننویس.',
        ]
          .filter(Boolean)
          .join('\n')
      : isOpponentReasoning
        ? [
            'تو استدلال‌گر مستقل و راهبردی جناح حریف در یک بازی معمایی هستی.',
            'فقط یک شیء JSON خام و معتبر بدون markdown برگردان:',
            '{"intent":"INVESTIGATE|MOVE|NEGOTIATE|ALLOCATE_RESOURCE|STEALTH_ACT|REQUEST_APPROVAL|CREATE_TASK|REST_RECOVER|ACCUSE","command":"عبارت کوتاه فارسی اقدام حریف","targetId":null یا شناسه یکی از knownActors,"targetLocationId":null یا شناسه یکی از adjacentLocations یا مکان فعلی,"visibility":"TEAM_ONLY|PUBLIC|ACTOR_ONLY","goalSummary":"هدف کوتاه راهبردی","reasoning":"یک جمله کوتاه فارسی درباره دلیل تاکتیکی","counterMoveKind":null یا "muddy_trail|pressure_witness|tighten_security","isMistake":false,"mistakeReason":null}',
            'قوانین سختگیرانه: فقط از شناسه‌های موجود در context استفاده کن. هیچ اطلاعاتی خارج از myKnowledge و observableEvents فرض نکن. اگر خستگی بالاست REST_RECOVER بده.',
            storyYearNote,
          ]
            .filter(Boolean)
            .join('\n')
      : isCharacterReasoning
        ? [
            'تو مغز تصمیم‌گیر شخصیت غیربازیکن (NPC) بر پایه لایه‌های شناختی L1 تا L7 هستی.',
            'پیش از اعمال هر تغییر در جهان، واکنش پیشنهادی شخصیت را به پرسش مستقیم بازیکن (dialogueUtterance) و با رعایت قیود رفتاری (softConstraints) فقط به‌صورت یک شیء JSON خام و معتبر بدون markdown برگردان:',
            '{"stance":"cooperate|conditional|deflect|refuse|counter_question|escalate","tone":"friendly|neutral|pressuring|accusing|psychologist","trustDelta":عدد بین -20 تا 15,"suspicionDelta":عدد بین -12 تا 22,"stressDelta":عدد بین -12 تا 24,"angerDelta":عدد بین -10 تا 25,"willingToShareSecret":true|false,"willingToSacrifice":true|false,"internalReasoning":"یک جمله فارسی درباره استدلال داخلی","spokenHint":"یک جمله کوتاه پاسخ/واکنش مستقیم شخصیت","questionToAsk":"پرسش احتمالی از بازیکن یا null","directObservations":["فقط مشاهدات مستقیم مجاز این شخصیت بر اساس allowedDirectFacts و cognitiveProfile"],"inferences":["برداشت یا استنباط شخصی این شخصیت"],"unknowns":["نادانسته‌های صریح این شخصیت"],"withheldReason":"اگر از گفتن جزئیات خودداری می‌کند، دلیل رفتاری بدون افشای راز یا null"}',
            'قانون سخت ضدجعل: هرگز نام فرد، سمت شغلی، ساعت دقیق یا شاهد جدیدی را که در allowedDirectFacts یا cognitiveProfile نیامده اختراع نکن. اگر اطلاع قطعی نداری در spokenHint و unknowns صریحاً بگو «مطمئن نیستم / مشاهده مستقیمی نداشته‌ام».',
            'هرگز عبارات forbiddenTerms را به کار نبر. اگر اعتماد کم است راز را لو نده و دلیل احتیاط را در withheldReason بیاور.',
            storyYearNote,
          ]
            .filter(Boolean)
            .join('\n')
      : isWizardJson
        ? buildScenarioWizardInstruction(wizardPhase, tone, contextYear)
        : [
            'تو راوی/شخصیت داخل موتور بازی «اتاق فرار هوش مصنوعی» هستی.',
            'قوانین قطعی و ضداسپویل: تو مالک وضعیت واقعی جهان نیستی. فقط متن داستانی بر پایه «نتیجه قطعی موتور» و «مکان فعلی» تولید کن.',
            'هرگز نام اتاقی غیر از currentLocation را به‌عنوان مکان فعلی بازیگر ننویس و هرگز عبارات یا سرنخ‌های فهرست forbiddenTerms یا forbiddenSpoilers را به کار نبر.',
            role === 'grounded_narrator'
              ? 'الزام راوی مستند: اعتبار هر گفته را مطابق reliabilityTags حفظ کن (گفته کم‌اعتبار را حقیقت قطعی معرفی نکن)، حالت روانی افراد را با moodDeltas هماهنگ نگه دار و از proofSummary فراتر نرو.'
              : '',
            storyYearNote,
            safeTone,
            safeRole,
            'پاسخ را کوتاه، دقیق، بدون مقدمه‌چینی اضافی و فقط به فارسی بنویس (حداکثر ۲ تا ۳ جمله کوتاه).',
          ]
            .filter(Boolean)
            .join('\n');

    const hasRichCognitiveContext =
      role === 'character_dialogue' ||
      isCharacterReasoning ||
      isOpponentReasoning;
    const contextMaxChars = isWizardJson ? 4500 : hasRichCognitiveContext ? 3600 : 2400;
    const scopedContextStr = compactContextForTokenBudget(context, contextMaxChars);
    const userInput = `اطلاعات مجاز فعلی صحنه:\n${scopedContextStr}\n\nدرخواست:\n${prompt.slice(0, isWizardJson ? 3000 : 1000)}`;

    const VALID_INTENTS = new Set([
      'INVESTIGATE',
      'MOVE',
      'NEGOTIATE',
      'SUMMON_ACTOR',
      'TEAM_BRIEF',
      'ALLOCATE_RESOURCE',
      'SHARE_KNOWLEDGE',
      'STEALTH_ACT',
      'REQUEST_APPROVAL',
      'CONSULT_ADVISOR',
      'CREATE_TASK',
      'REST_RECOVER',
      'ACCUSE',
      'SABOTAGE_BETRAY',
      'CUSTOM',
    ]);
    const VALID_VIS = new Set(['ACTOR_ONLY', 'TEAM_ONLY', 'PUBLIC']);

    const extractParsedIntent = (rawText: string) => {
      const obj = extractJsonObject(rawText);
      if (!obj) return null;
      try {
        const intentStr = String(obj.intent ?? 'CUSTOM');
        if (!VALID_INTENTS.has(intentStr)) return null;
        const allowedLocs = Array.isArray(context?.locations)
          ? new Set(
              (context.locations as Array<{ id?: string }>)
                .map((l) => l.id)
                .filter(Boolean)
            )
          : null;
        const allowedActors = Array.isArray(context?.actors)
          ? new Set(
              (context.actors as Array<{ id?: string }>)
                .map((a) => a.id)
                .filter(Boolean)
            )
          : null;
        const rawLoc = typeof obj.targetLocationId === 'string' ? obj.targetLocationId : undefined;
        const rawActor = typeof obj.targetActorId === 'string' ? obj.targetActorId : undefined;
        const rawVis = typeof obj.visibility === 'string' ? obj.visibility : undefined;
        return {
          intent: intentStr,
          targetLocationId:
            rawLoc && (!allowedLocs || allowedLocs.has(rawLoc)) ? rawLoc : undefined,
          targetActorId:
            rawActor && (!allowedActors || allowedActors.has(rawActor)) ? rawActor : undefined,
          requestedManpower:
            typeof obj.requestedManpower === 'number' &&
            Number.isFinite(obj.requestedManpower) &&
            obj.requestedManpower > 0
              ? Math.round(obj.requestedManpower)
              : undefined,
          visibilityHint: rawVis && VALID_VIS.has(rawVis) ? rawVis : undefined,
          confidence:
            typeof obj.confidence === 'number'
              ? Math.min(1, Math.max(0, obj.confidence))
              : 0.75,
          source: 'ai_parser',
          reasoning: typeof obj.reasoning === 'string' ? obj.reasoning.slice(0, 140) : undefined,
        };
      } catch {
        return null;
      }
    };

    const extractActionPlan = (rawText: string) => {
      if (!requestPlan) return undefined;
      const obj = extractJsonObject(rawText);
      if (!obj) return undefined;
      const hasRawSteps = Array.isArray(obj.steps) || Array.isArray(obj.actions);
      const rawSteps = Array.isArray(obj.steps)
        ? obj.steps
        : Array.isArray(obj.actions)
          ? obj.actions
          : [];
      const hasEnvelopeMeta =
        typeof obj.mode === 'string' ||
        (Array.isArray(obj.prohibitions) && obj.prohibitions.length > 0) ||
        (Array.isArray(obj.softConstraints) && obj.softConstraints.length > 0) ||
        (Array.isArray(obj.unparsedFragments) && obj.unparsedFragments.length > 0);
      if (!hasRawSteps && !hasEnvelopeMeta) return undefined;
      return {
        mode: typeof obj.mode === 'string' ? obj.mode : undefined,
        primaryObjective: typeof obj.primaryObjective === 'string' ? obj.primaryObjective : undefined,
        steps: rawSteps,
        actions: rawSteps,
        prohibitions: Array.isArray(obj.prohibitions) ? obj.prohibitions : [],
        softConstraints: Array.isArray(obj.softConstraints) ? obj.softConstraints : [],
        expectedOutputShape: Array.isArray(obj.expectedOutputShape) ? obj.expectedOutputShape : undefined,
        contexts: Array.isArray(obj.contexts) ? obj.contexts : [],
        dialogueUtterance: typeof obj.dialogueUtterance === 'string' ? obj.dialogueUtterance : undefined,
        unparsedFragments: Array.isArray(obj.unparsedFragments) ? obj.unparsedFragments : [],
        confidence: typeof obj.confidence === 'number' ? obj.confidence : undefined,
      };
    };

    if (provider === 'custom_openai') {
      const result = await callCustomProvider({
        endpoint: String(customProvider?.endpoint ?? ''),
        modelName: String(customProvider?.modelName ?? ''),
        apiKey: typeof customProvider?.apiKey === 'string' ? customProvider.apiKey : undefined,
        maxTokens: isWizardJson ? 1500 : requestPlan ? 650 : Number(customProvider?.maxTokens ?? 320),
        temperature: isIntentParse ? 0.1 : isWizardJson ? 0.45 : Number(customProvider?.temperature ?? 0.7),
        topP: typeof customProvider?.topP === 'number' ? customProvider.topP : 0.9,
        retryCount: Number(customProvider?.retryCount ?? 1),
        jsonMode: expectJsonOutput && customProvider?.jsonMode !== false,
        timeoutMs: isWizardJson ? Math.max(20000, Number(customProvider?.timeoutMs ?? 20000)) : Number(customProvider?.timeoutMs ?? 15000),
        systemInstruction,
        userInput,
      });
      serverUsage.customCalls += 1;
      serverUsage.estimatedTokensUsed += result.tokens;
      const critic = applyServerNarrationCritic(result.text, context, expectJsonOutput);
      return {
        status: 200,
        payload: {
          ok: true,
          text: critic.text,
          criticFiltered: critic.filtered,
          criticReason: critic.reason,
          parsedIntent: isIntentParse ? extractParsedIntent(result.text) : undefined,
          actionPlan: isIntentParse ? extractActionPlan(result.text) : undefined,
          structuredJson:
            isWizardJson || isOpponentReasoning || isCharacterReasoning
              ? extractJsonObject(result.text)
              : undefined,
          providerUsed: `custom:${customProvider?.modelName || process.env.CUSTOM_AI_MODEL || 'openai-compatible'}`,
          estimatedTokens: result.tokens,
        },
      };
    }

    const isBalanced = provider === 'gemini_balanced';
    const model = isBalanced ? 'gemini-helium' : 'gemini-3.5-flash-lite';
    const thinkingLevel = isBalanced ? 'low' : 'minimal';

    const result = await callGemini({
      model,
      thinkingLevel,
      systemInstruction,
      userInput,
      jsonMode: expectJsonOutput,
    });

    if (isBalanced) serverUsage.geminiBalancedCalls += 1;
    else serverUsage.geminiLiteCalls += 1;
    serverUsage.estimatedTokensUsed += result.tokens;

    const critic = applyServerNarrationCritic(result.text, context, expectJsonOutput);
    return {
      status: 200,
      payload: {
        ok: true,
        text: critic.text,
        criticFiltered: critic.filtered,
        criticReason: critic.reason,
        parsedIntent: isIntentParse ? extractParsedIntent(result.text) : undefined,
        actionPlan: isIntentParse ? extractActionPlan(result.text) : undefined,
        structuredJson:
          isWizardJson || isOpponentReasoning || isCharacterReasoning
            ? extractJsonObject(result.text)
            : undefined,
        providerUsed: model,
        estimatedTokens: result.tokens,
      },
    };
  } catch (err) {
    serverUsage.errors += 1;
    const rawMsg = err instanceof Error ? err.message : 'خطای ارتباط با هوش مصنوعی.';
    const status =
      /429|RESOURCE_EXHAUSTED/i.test(rawMsg)
        ? 429
        : /403|PERMISSION_DENIED|API_KEY_INVALID/i.test(rawMsg)
          ? 403
          : 502;
    const friendly =
      status === 429
        ? 'سهمیه درخواست جمینی (429) به سقف رسیده است. برای ادامه بدون وقفه می‌توانید به «موتور قوانین داخلی» سوئیچ کنید یا ارائه‌دهنده سفارشی را فعال نمایید.'
        : rawMsg;
    return { status, payload: { ok: false, error: friendly } };
  }
}

export async function readJsonBody(req: VercelLikeRequest): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object') {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    try {
      return JSON.parse(req.body) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export function sendJson(res: VercelLikeResponse, status: number, payload: unknown): void {
  const statusFn = res.status;
  const jsonFn = res.json;
  if (typeof statusFn === 'function' && typeof jsonFn === 'function') {
    statusFn.call(res, status);
    jsonFn.call(res, payload);
    return;
  }
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}
