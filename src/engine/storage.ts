import type {
  AIRouterConfig,
  GameEvent,
  GameSession,
  SaveSlotRecord,
  ScenarioBlueprint,
} from './types';
import { ensureAllActorDeepProfiles } from './actors';
import { ensureAllActorsCognitiveStack } from './cognitiveStack';
import { ensureSessionCapacityAndClock } from './processEngine';
import { ensureActorPresenceDefaults } from './readOnlyQueries';
import { ensureSessionTruthGraph } from './truthGraph';
import type { ScenarioWizardDraft } from './scenarioBuilder';

const STORAGE_KEYS = {
  AUTO_SAVE: 'aier_autosave_v2',
  SAVE_SLOTS: 'aier_save_slots_v2',
  CUSTOM_SCENARIOS: 'aier_custom_scenarios_v2',
  WIZARD_DRAFT: 'aier_scenario_wizard_draft_v1',
  AI_CONFIG: 'aier_ai_config_v2',
  AUDIO_MUTED: 'aier_audio_muted_v2',
};

export const DEFAULT_AI_ROUTER_CONFIG: AIRouterConfig = {
  defaultProvider: 'gemini_lite',
  toneLocked: false,
  quotaGuard: true,
  maxCallsPerSession: 40,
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
  customProvider: {
    id: 'custom_openai_1',
    name: 'TokenHarbor Gateway',
    providerPreset: 'tokenharbor',
    protocol: 'openai_compatible',
    endpoint: 'https://tokenharbor.ai/v1/chat/completions',
    modelName: 'deepseek-v4.1-flash:free',
    apiKey: '',
    contextWindow: 16384,
    maxTokens: 512,
    temperature: 0.7,
    topP: 0.9,
    timeoutMs: 15000,
    retryCount: 1,
    jsonMode: true,
    envKeyName: 'CUSTOM_AI_API_KEY',
  },
};

function safeRead<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWrite(key: string, value: unknown): boolean {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function saveAutoSession(
  session: GameSession,
  readOnlyEntries?: GameEvent[]
): boolean {
  const payload =
    readOnlyEntries !== undefined
      ? { ...session, readOnlyHistory: readOnlyEntries }
      : session;
  return safeWrite(STORAGE_KEYS.AUTO_SAVE, payload);
}

function normalizeLoadedSession(session: GameSession | null): GameSession | null {
  if (!session) return null;
  const hydrated: GameSession = {
    ...session,
    storyYear: session.storyYear ?? 2026,
    eraLabel: session.eraLabel ?? `${session.storyYear ?? 2026}`,
    stateVersion: typeof session.stateVersion === 'number' ? session.stateVersion : 1,
    commandHistory: Array.isArray(session.commandHistory) ? session.commandHistory : [],
    summaryLog: Array.isArray(session.summaryLog) ? session.summaryLog : [],
    pendingAftermaths: Array.isArray(session.pendingAftermaths) ? session.pendingAftermaths : [],
    readOnlyHistory: Array.isArray(session.readOnlyHistory) ? session.readOnlyHistory : [],
    directives: Array.isArray(session.directives)
      ? session.directives.map((d) => ({
          ...d,
          progressPercent:
            typeof d.progressPercent === 'number'
              ? d.progressPercent
              : d.status === 'COMPLETED'
                ? 100
                : d.status === 'IN_PROGRESS'
                  ? 45
                  : d.status === 'PRELIMINARY'
                    ? 30
                    : 0,
        }))
      : [],
  };
  if (Array.isArray(hydrated.actors)) {
    ensureAllActorDeepProfiles(hydrated);
    ensureAllActorsCognitiveStack(hydrated);
    ensureActorPresenceDefaults(hydrated);
  }
  if (Array.isArray(hydrated.canon)) {
    ensureSessionTruthGraph(hydrated);
  }
  if (Array.isArray(hydrated.locations)) {
    ensureSessionCapacityAndClock(hydrated);
  }
  return hydrated;
}

export function loadAutoSession(): GameSession | null {
  return normalizeLoadedSession(safeRead<GameSession | null>(STORAGE_KEYS.AUTO_SAVE, null));
}

export function clearAutoSession(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEYS.AUTO_SAVE);
  } catch {
    // ignore storage errors
  }
}

export function listSaveSlots(): SaveSlotRecord[] {
  return safeRead<SaveSlotRecord[]>(STORAGE_KEYS.SAVE_SLOTS, []).map((slot) => ({
    ...slot,
    session: normalizeLoadedSession(slot.session) ?? slot.session,
  }));
}

export function saveToNamedSlot(
  name: string,
  session: GameSession,
  readOnlyEntries?: GameEvent[]
): SaveSlotRecord[] {
  const slots = listSaveSlots();
  const record: SaveSlotRecord = {
    id: `slot_${Date.now().toString(36)}`,
    name: name.trim() || `ذخیره نوبت ${session.turn}`,
    scenarioTitle: session.scenarioTitle,
    tone: session.tone,
    turn: session.turn,
    chapter: session.chapter,
    savedAtIso: new Date().toISOString(),
    session: {
      ...session,
      readOnlyHistory: readOnlyEntries ?? session.readOnlyHistory ?? [],
      lastSavedAtIso: new Date().toISOString(),
    },
  };
  const updated = [record, ...slots].slice(0, 12);
  safeWrite(STORAGE_KEYS.SAVE_SLOTS, updated);
  return updated;
}

export function deleteSaveSlot(slotId: string): SaveSlotRecord[] {
  const updated = listSaveSlots().filter((s) => s.id !== slotId);
  safeWrite(STORAGE_KEYS.SAVE_SLOTS, updated);
  return updated;
}

export function loadCustomScenarios(): ScenarioBlueprint[] {
  return safeRead<ScenarioBlueprint[]>(STORAGE_KEYS.CUSTOM_SCENARIOS, []);
}

export function saveCustomScenario(scenario: ScenarioBlueprint): ScenarioBlueprint[] {
  const current = loadCustomScenarios().filter((s) => s.id !== scenario.id);
  const updated = [scenario, ...current];
  safeWrite(STORAGE_KEYS.CUSTOM_SCENARIOS, updated);
  return updated;
}

export function deleteCustomScenario(scenarioId: string): ScenarioBlueprint[] {
  const updated = loadCustomScenarios().filter((s) => s.id !== scenarioId);
  safeWrite(STORAGE_KEYS.CUSTOM_SCENARIOS, updated);
  return updated;
}

export function loadWizardDraft(): ScenarioWizardDraft | null {
  return safeRead<ScenarioWizardDraft | null>(STORAGE_KEYS.WIZARD_DRAFT, null);
}

export function saveWizardDraft(draft: ScenarioWizardDraft): boolean {
  return safeWrite(STORAGE_KEYS.WIZARD_DRAFT, draft);
}

export function clearWizardDraft(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEYS.WIZARD_DRAFT);
  } catch {
    // ignore storage errors
  }
}

export function loadAIRouterConfig(): AIRouterConfig {
  const saved = safeRead<Partial<AIRouterConfig> | null>(STORAGE_KEYS.AI_CONFIG, null);
  if (!saved) return DEFAULT_AI_ROUTER_CONFIG;
  return {
    ...DEFAULT_AI_ROUTER_CONFIG,
    ...saved,
    roleRoutes: {
      ...DEFAULT_AI_ROUTER_CONFIG.roleRoutes,
      ...(saved.roleRoutes ?? {}),
    },
    customProvider: {
      ...DEFAULT_AI_ROUTER_CONFIG.customProvider,
      ...(saved.customProvider ?? {}),
    },
  };
}

export function saveAIRouterConfig(config: AIRouterConfig): boolean {
  return safeWrite(STORAGE_KEYS.AI_CONFIG, config);
}

export function exportSessionAsJson(
  session: GameSession,
  readOnlyEntries?: GameEvent[]
): string {
  const payload =
    readOnlyEntries !== undefined
      ? { ...session, readOnlyHistory: readOnlyEntries }
      : session;
  return JSON.stringify(
    {
      format: 'ai_escape_room_v2_save',
      exportedAt: new Date().toISOString(),
      session: payload,
    },
    null,
    2
  );
}

export function exportScenarioBlueprintAsJson(scenario: ScenarioBlueprint): string {
  return JSON.stringify(
    {
      format: 'ai_escape_room_scenario_v2',
      exportedAt: new Date().toISOString(),
      scenario,
    },
    null,
    2
  );
}

export function parseImportedSessionJson(rawJson: string): {
  ok: boolean;
  session?: GameSession;
  error?: string;
} {
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    const candidate = (parsed.session ?? parsed) as Partial<GameSession>;
    if (
      !candidate ||
      typeof candidate.id !== 'string' ||
      typeof candidate.scenarioId !== 'string' ||
      !Array.isArray(candidate.eventLog) ||
      !Array.isArray(candidate.resources)
    ) {
      return {
        ok: false,
        error: 'ساختار فایل JSON با قالب ذخیره اتاق فرار نسخه ۲ سازگار نیست.',
      };
    }
    return { ok: true, session: normalizeLoadedSession(candidate as GameSession) ?? (candidate as GameSession) };
  } catch {
    return {
      ok: false,
      error: 'فایل انتخابی یک JSON معتبر نیست.',
    };
  }
}

export function parseImportedJsonArtifact(rawJson: string): {
  ok: boolean;
  kind?: 'session' | 'scenario';
  session?: GameSession;
  scenario?: ScenarioBlueprint;
  error?: string;
} {
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    const scenarioCandidate = (parsed.scenario ?? parsed) as Partial<ScenarioBlueprint>;
    const sessionCandidate = (parsed.session ?? parsed) as Partial<GameSession>;
    if (
      scenarioCandidate &&
      typeof scenarioCandidate.title === 'string' &&
      Array.isArray(scenarioCandidate.locations) &&
      Array.isArray(scenarioCandidate.actors) &&
      Array.isArray(scenarioCandidate.tasks) &&
      !Array.isArray(sessionCandidate.eventLog)
    ) {
      const normalized: ScenarioBlueprint = {
        ...(scenarioCandidate as ScenarioBlueprint),
        id:
          typeof scenarioCandidate.id === 'string' && scenarioCandidate.id.trim()
            ? scenarioCandidate.id
            : `custom_imp_${Date.now().toString(36)}`,
        version: scenarioCandidate.version ?? '2.0',
        storyYear: scenarioCandidate.storyYear ?? 2026,
        eraLabel: scenarioCandidate.eraLabel ?? `${scenarioCandidate.storyYear ?? 2026}`,
      };
      return { ok: true, kind: 'scenario', scenario: normalized };
    }

    const sessionRes = parseImportedSessionJson(rawJson);
    if (sessionRes.ok && sessionRes.session) {
      return { ok: true, kind: 'session', session: sessionRes.session };
    }

    return {
      ok: false,
      error: 'فایل JSON نه یک فایل ذخیره نوبت بازی است و نه یک طرح معتبر سناریو.',
    };
  } catch {
    return {
      ok: false,
      error: 'فایل انتخابی یک JSON معتبر نیست.',
    };
  }
}

