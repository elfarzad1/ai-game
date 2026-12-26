import { useCallback, useEffect, useMemo, useState } from 'react';
import { Volume2, VolumeX, Pause, Save } from 'lucide-react';
import {
  createSessionFromScenario,
  parseActionCommand,
} from './engine/actionResolver';
import { resolveSequence } from './engine/commandSequence';
import { resolveCommandEnvelope } from './engine/actionPlanner';
import { extractProhibitions } from './engine/constraintGate';
import {
  generateDeterministicAdvisorReply,
  requestDynamicHint,
} from './engine/advisorHints';
import {
  buildScopedKnowledgePayload,
  getVisibleActorsForPlayer,
  transferKnowledge,
} from './engine/knowledge';
import {
  buildForbiddenSpoilerTerms,
  sanitizeAiNarration,
} from './engine/commandDecomposer';
import { markDirectiveSeen } from './engine/directives';
import {
  buildScopedOpponentContext,
  isKeyStrategicOpponentTurn,
  validateOpponentLlmProposal,
  type ProposedOpponentAction,
} from './engine/aiOpponent';
import {
  buildActorCognitiveContext,
  validateCharacterReactionProposal,
} from './engine/cognitiveStack';
import { buildGroundedNarratorPacket } from './engine/truthGraph';
import {
  releaseResourceReservation,
  reserveResource,
  transferResource,
} from './engine/resources';
import { BUILT_IN_SCENARIOS } from './engine/scenarios';
import {
  clearWizardDraft,
  DEFAULT_AI_ROUTER_CONFIG,
  deleteCustomScenario,
  deleteSaveSlot,
  exportSessionAsJson,
  loadAIRouterConfig,
  loadAutoSession,
  loadCustomScenarios,
  loadWizardDraft,
  parseImportedJsonArtifact,
  saveAIRouterConfig,
  saveAutoSession,
  saveCustomScenario,
  saveToNamedSlot,
  saveWizardDraft,
  listSaveSlots,
} from './engine/storage';
import {
  createEmptyWizardDraft,
  draftFromScenarioBlueprint,
  type ScenarioWizardDraft,
} from './engine/scenarioBuilder';
import { createDynamicTask } from './engine/tasks';
import { TONE_LIST, TONE_META } from './engine/tone';
import type {
  AIProviderType,
  AIRole,
  AIRouterConfig,
  AIUsageStats,
  CharacterReactionProposal,
  GameEvent,
  GameSession,
  HintLevel,
  ParsedActionIntent,
  SaveSlotRecord,
  ScenarioBlueprint,
  StoryTone,
  TaskDef,
  VisibilityScope,
} from './engine/types';
import { playToneFeedback } from './utils/sound';
import { AISettingsPanel } from './components/AISettingsPanel';
import { AdvisorHintsPanel } from './components/AdvisorHintsPanel';
import { CharacterReferenceModal } from './components/CharacterReferenceModal';
import { EndingModal } from './components/EndingModal';
import { GameMasterPanel } from './components/GameMasterPanel';
import { KnowledgeActorsPanel } from './components/KnowledgeActorsPanel';
import { ResourcesTasksPanel } from './components/ResourcesTasksPanel';
import { ScenarioStudioView, type StudioAICallResult } from './components/ScenarioStudioView';
import { StoryPanel } from './components/StoryPanel';
import { TitleScreen } from './components/TitleScreen';
import { ToneEmblem } from './components/ToneEmblem';

type TabId =
  | 'story'
  | 'resources'
  | 'knowledge'
  | 'advisor'
  | 'gamemaster'
  | 'ai';

const TAB_ITEMS: Array<{ id: TabId; label: string }> = [
  { id: 'story', label: 'داستان' },
  { id: 'resources', label: 'منابع و مأموریت' },
  { id: 'knowledge', label: 'پرونده و دانایی' },
  { id: 'advisor', label: 'مشاور و سرنخ' },
  { id: 'gamemaster', label: 'مدیر بازی' },
  { id: 'ai', label: 'هوش مصنوعی و ذخیره' },
];

const PROVIDER_SHORT_LABEL: Record<AIProviderType, string> = {
  rule_engine: 'موتور قوانین داخلی',
  gemini_lite: 'جمینی اقتصادی',
  gemini_balanced: 'جمینی متعادل',
  custom_openai: 'API قابل تنظیم',
};

export default function App() {
  const [customScenarios, setCustomScenarios] = useState<ScenarioBlueprint[]>(() =>
    typeof window !== 'undefined' ? loadCustomScenarios() : []
  );
  const allScenarios = useMemo(
    () => [...BUILT_IN_SCENARIOS, ...customScenarios],
    [customScenarios]
  );

  const [selectedScenarioId, setSelectedScenarioId] = useState(BUILT_IN_SCENARIOS[0].id);
  const [tone, setTone] = useState<StoryTone>(BUILT_IN_SCENARIOS[0].defaultTone);
  const [screen, setScreen] = useState<'title' | 'playing' | 'paused' | 'studio'>('title');
  const [wizardDraft, setWizardDraft] = useState<ScenarioWizardDraft | null>(() =>
    typeof window !== 'undefined' ? loadWizardDraft() : null
  );
  const [studioReturnScreen, setStudioReturnScreen] = useState<'title' | 'playing'>('title');
  const [activeTab, setActiveTab] = useState<TabId>('story');
  const [session, setSession] = useState<GameSession | null>(null);
  const [savedAutoSession, setSavedAutoSession] = useState<GameSession | null>(() =>
    typeof window !== 'undefined' ? loadAutoSession() : null
  );
  const [saveSlots, setSaveSlots] = useState<SaveSlotRecord[]>(() =>
    typeof window !== 'undefined' ? listSaveSlots() : []
  );
  const [aiConfig, setAiConfig] = useState<AIRouterConfig>(() =>
    typeof window !== 'undefined' ? loadAIRouterConfig() : DEFAULT_AI_ROUTER_CONFIG
  );
  const [usage, setUsage] = useState<AIUsageStats>({
    totalCalls: 0,
    ruleEngineCalls: 0,
    geminiLiteCalls: 0,
    geminiBalancedCalls: 0,
    customCalls: 0,
    estimatedTokensUsed: 0,
    estimatedTokensSaved: 0,
    errors: 0,
  });
  const [serverStatus, setServerStatus] = useState<{
    geminiConfigured: boolean;
    geminiDefaultModel: string;
    geminiBalancedModel: string;
    customKeyConfigured: boolean;
    customDefaultEndpoint?: string;
    customDefaultModel?: string;
    localProxyAllowed: boolean;
  } | null>(null);

  const [muted, setMuted] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [aiError, setAiError] = useState<string | undefined>();
  const [importError, setImportError] = useState<string | undefined>();
  const [saveFeedback, setSaveFeedback] = useState<string | undefined>();
  const [toastMsg, setToastMsg] = useState<string | undefined>();
  const [showCharacterRef, setShowCharacterRef] = useState(false);
  const [focusedCharacterId, setFocusedCharacterId] = useState<string | undefined>(undefined);
  const [readOnlyEntries, setReadOnlyEntries] = useState<GameEvent[]>([]);

  // Sync HTML data-tone attribute for live atmosphere transformation
  useEffect(() => {
    document.documentElement.dataset.tone = tone;
  }, [tone]);

  // Sync body data-state for game state machine visibility
  useEffect(() => {
    if (screen === 'title' || screen === 'studio') document.body.dataset.state = 'title';
    else if (screen === 'paused') document.body.dataset.state = 'paused';
    else if (session?.status === 'ended') document.body.dataset.state = 'gameover';
    else document.body.dataset.state = 'playing';
  }, [screen, session?.status]);

  // Fetch server-side AI status (no secrets returned)
  useEffect(() => {
    fetch('/api/ai/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data) return;
        setServerStatus(data);
        if (data.customDefaultEndpoint || data.customDefaultModel) {
          setAiConfig((prev) => {
            const isDefaultPlaceholder =
              prev.customProvider.endpoint === DEFAULT_AI_ROUTER_CONFIG.customProvider.endpoint;
            if (!isDefaultPlaceholder) return prev;
            const next: AIRouterConfig = {
              ...prev,
              customProvider: {
                ...prev.customProvider,
                endpoint: data.customDefaultEndpoint || prev.customProvider.endpoint,
                modelName: data.customDefaultModel || prev.customProvider.modelName,
              },
            };
            saveAIRouterConfig(next);
            return next;
          });
        }
      })
      .catch(() => {});
  }, []);

  // Honor ?autostart=1 for immediate play entry
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1' && !session) {
      const fresh = createSessionFromScenario(BUILT_IN_SCENARIOS[0], tone);
      setSession(fresh);
      setScreen('playing');
      saveAutoSession(fresh);
      setSavedAutoSession(fresh);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-persist session + read-only audit timeline to localStorage
  useEffect(() => {
    if (session) {
      const persistedSnapshot =
        readOnlyEntries.length > 0
          ? { ...session, readOnlyHistory: readOnlyEntries }
          : session;
      saveAutoSession(persistedSnapshot);
      setSavedAutoSession(persistedSnapshot);
    }
  }, [session, readOnlyEntries]);

  // Pause shortcut (Escape / P)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        screen === 'title' ||
        screen === 'studio' ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.key === 'Escape' || e.key.toLowerCase() === 'p') {
        if (session?.status !== 'ended') {
          setScreen((prev) => (prev === 'paused' ? 'playing' : 'paused'));
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [screen, session?.status]);

  const showQuickNotice = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((cur) => (cur === msg ? undefined : cur));
    }, 3200);
  }, []);

  const handleSelectTone = useCallback((nextTone: StoryTone) => {
    setTone(nextTone);
    setSession((prev) => (prev ? { ...prev, tone: nextTone } : prev));
  }, []);

  const handleStartScenario = useCallback(
    (
      scenarioId: string,
      playerCharacterProfile?: import('./engine/types').PlayerCharacterProfile
    ) => {
      const chosen =
        allScenarios.find((s) => s.id === scenarioId) ?? allScenarios[0];
      setSelectedScenarioId(chosen.id);
      const fresh = createSessionFromScenario(chosen, tone, playerCharacterProfile);
      setSession(fresh);
      setReadOnlyEntries([]);
      setActiveTab('story');
      setScreen('playing');
      setAiError(undefined);
      playToneFeedback(tone, 'start', muted);
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    },
    [allScenarios, tone, muted]
  );

  const handleStartNew = useCallback(() => {
    handleStartScenario(selectedScenarioId);
  }, [handleStartScenario, selectedScenarioId]);

  const handleResumeAuto = useCallback(() => {
    if (!savedAutoSession) return;
    setSession(savedAutoSession);
    setReadOnlyEntries(savedAutoSession.readOnlyHistory ?? []);
    setTone(savedAutoSession.tone);
    setActiveTab('story');
    setScreen('playing');
    playToneFeedback(savedAutoSession.tone, 'start', muted);
  }, [savedAutoSession, muted]);

  const handleUpdateAiConfig = useCallback((next: AIRouterConfig) => {
    setAiConfig(next);
    saveAIRouterConfig(next);
  }, []);

  const switchToRuleEngine = useCallback(() => {
    const next: AIRouterConfig = {
      ...aiConfig,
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
    };
    handleUpdateAiConfig(next);
    setAiError(undefined);
    showQuickNotice('موتور قوانین داخلی (بدون مصرف سهمیه) فعال شد.');
  }, [aiConfig, handleUpdateAiConfig, showQuickNotice]);

  // Calls the server-side AI Router if role is routed to an AI provider
  const callAIRouterIfEnabled = useCallback(
    async (
      role: AIRole,
      prompt: string,
      context: Record<string, unknown>,
      toneOverride?: StoryTone
    ): Promise<{
      text?: string;
      parsedIntent?: ParsedActionIntent;
      actionPlan?: unknown;
      structuredJson?: Record<string, unknown>;
      providerUsed: string;
      error?: string;
    }> => {
      const provider = aiConfig.roleRoutes[role] ?? aiConfig.defaultProvider;
      const effectiveTone = toneOverride ?? tone;

      const isGeminiProvider = provider === 'gemini_lite' || provider === 'gemini_balanced';
      const geminiMissingOnServer = Boolean(serverStatus && !serverStatus.geminiConfigured);

      if (provider === 'rule_engine' || (isGeminiProvider && geminiMissingOnServer)) {
        setUsage((u) => ({
          ...u,
          totalCalls: u.totalCalls + 1,
          ruleEngineCalls: u.ruleEngineCalls + 1,
          estimatedTokensSaved: u.estimatedTokensSaved + 260,
          lastProvider: 'rule_engine',
        }));
        return { providerUsed: 'rule_engine' };
      }

      if (
        aiConfig.quotaGuard &&
        usage.geminiLiteCalls + usage.geminiBalancedCalls >= aiConfig.maxCallsPerSession
      ) {
        return {
          providerUsed: 'rule_engine',
          error: `سقف محافظ سهمیه جلسه (${aiConfig.maxCallsPerSession} فراخوانی) پر شده است.`,
        };
      }

      try {
        const resp = await fetch('/api/ai/route', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            role,
            provider,
            tone: effectiveTone,
            prompt,
            context,
            customProvider: aiConfig.customProvider,
          }),
        });
        const data = (await resp.json()) as {
          ok?: boolean;
          text?: string;
          parsedIntent?: ParsedActionIntent;
          actionPlan?: unknown;
          structuredJson?: Record<string, unknown>;
          providerUsed?: string;
          estimatedTokens?: number;
          error?: string;
        };

        if (!resp.ok || !data.ok || !data.text) {
          setUsage((u) => ({ ...u, errors: u.errors + 1, lastError: data.error }));
          return {
            providerUsed: provider,
            error: data.error ?? 'ارتباط با سرویس هوش مصنوعی با خطا مواجه شد.',
          };
        }

        const est = data.estimatedTokens ?? 180;
        setUsage((u) => ({
          ...u,
          totalCalls: u.totalCalls + 1,
          geminiLiteCalls:
            provider === 'gemini_lite' ? u.geminiLiteCalls + 1 : u.geminiLiteCalls,
          geminiBalancedCalls:
            provider === 'gemini_balanced'
              ? u.geminiBalancedCalls + 1
              : u.geminiBalancedCalls,
          customCalls: provider === 'custom_openai' ? u.customCalls + 1 : u.customCalls,
          estimatedTokensUsed: u.estimatedTokensUsed + est,
          estimatedTokensSaved:
            provider === 'gemini_lite'
              ? u.estimatedTokensSaved + Math.round(est * 1.4)
              : u.estimatedTokensSaved,
          lastProvider: data.providerUsed ?? provider,
        }));

        return {
          text: data.text,
          parsedIntent: data.parsedIntent ?? undefined,
          actionPlan: data.actionPlan ?? undefined,
          structuredJson: data.structuredJson ?? undefined,
          providerUsed: data.providerUsed ?? provider,
        };
      } catch {
        setUsage((u) => ({ ...u, errors: u.errors + 1 }));
        return {
          providerUsed: provider,
          error: 'خطای شبکه در اتصال به مسیر داخلی /api/ai/route.',
        };
      }
    },
    [aiConfig, serverStatus, tone, usage.geminiLiteCalls, usage.geminiBalancedCalls]
  );

  const callAIForStudio = useCallback(
    async (
      wizardPhase: 'plot' | 'characters' | 'knowledge' | 'parse_text',
      prompt: string,
      context: Record<string, unknown>
    ): Promise<StudioAICallResult> => {
      const targetTone = (context.tone as StoryTone | undefined) ?? tone;
      const res = await callAIRouterIfEnabled(
        'scenario_generation',
        prompt,
        { ...context, wizardPhase },
        targetTone
      );
      return {
        text: res.text,
        structuredJson: res.structuredJson,
        providerUsed: res.providerUsed,
        error: res.error,
      };
    },
    [callAIRouterIfEnabled, tone]
  );

  // Core Action Submission (Engine ALWAYS executes rules first; AI only narrates valid outcomes!)
  const handleSubmitAction = useCallback(
    async (params: {
      rawCommand: string;
      targetId?: string;
      targetLocationId?: string;
      visibility: VisibilityScope;
    }) => {
      if (!session) return;
      setIsBusy(true);
      setAiError(undefined);

      // Step 1: Optional real AI-assisted natural language intent & semantic plan parsing (falls back cleanly to deterministic planner)
      let parsedIntentOverride: ParsedActionIntent | undefined;
      let actionPlanOverride: unknown;
      let aiParserModelLabel: string | undefined = 'rule_engine';
      let aiFallbackReason: string | undefined;
      if (aiConfig.roleRoutes.action_parsing !== 'rule_engine' && params.rawCommand.trim().length > 2) {
        const parseRes = await callAIRouterIfEnabled('action_parsing', params.rawCommand, {
          requestPlan: true,
          storyYear: session.storyYear,
          eraLabel: session.eraLabel,
          locations: session.locations.map((l) => ({ id: l.id, name: l.name })),
          actors: getVisibleActorsForPlayer(session)
            .map((a) => ({ id: a.id, name: a.name, role: a.roleTitle })),
        });
        if (parseRes.parsedIntent) {
          parsedIntentOverride = parseRes.parsedIntent;
          aiParserModelLabel = parseRes.providerUsed;
        } else if (parseRes.error) {
          aiFallbackReason = parseRes.error;
          aiParserModelLabel = `rule_engine_fallback (${parseRes.providerUsed})`;
          setAiError(`${parseRes.error} (مفسر داخلی برای این نوبت استفاده شد)`);
        } else if (parseRes.providerUsed && parseRes.providerUsed !== 'rule_engine') {
          aiFallbackReason = 'پاسخ مفسر هوش مصنوعی بدون نیت معتبر بازگشت.';
          aiParserModelLabel = `rule_engine_fallback (${parseRes.providerUsed})`;
        }
        if (parseRes.actionPlan) {
          actionPlanOverride = parseRes.actionPlan;
          if (!aiFallbackReason && parseRes.providerUsed) {
            aiParserModelLabel = parseRes.providerUsed;
          }
        }
      }

      // Step 1b: Hybrid LLM Opponent Reasoning (invoked ONLY on key strategic turns; falls back locally on error/invalid output)
      const opponentProposalOverrides: Record<string, ProposedOpponentAction> = {};
      const opponentFallbackFactions: Record<string, boolean> = {};
      if (aiConfig.roleRoutes.opponent_reasoning !== 'rule_engine' && session.status === 'active') {
        const aiFactions = session.factions.filter((f) => f.controller === 'ai');
        for (const oppFaction of aiFactions) {
          const keyCheck = isKeyStrategicOpponentTurn(session, oppFaction.id);
          if (!keyCheck.isKeyTurn) continue;
          const oppCtx = buildScopedOpponentContext(session, oppFaction.id);
          if (!oppCtx) continue;
          const oppAiRes = await callAIRouterIfEnabled(
            'opponent_reasoning',
            `نقطه عطف (${keyCheck.reason}) در نوبت ${session.turn}: بهترین حرکت راهبردی بعدی را انتخاب کن.`,
            oppCtx
          );
          const validated = validateOpponentLlmProposal(
            oppAiRes.structuredJson,
            session,
            oppFaction.id,
            0
          );
          if (validated) {
            const cleanCommand = sanitizeAiNarration(
              validated.command,
              session,
              validated.actorId,
              oppFaction.id,
              validated.command
            ).text;
            const cleanReasoning = sanitizeAiNarration(
              validated.reasoning,
              session,
              validated.actorId,
              oppFaction.id,
              validated.reasoning
            ).text;
            opponentProposalOverrides[oppFaction.id] = {
              ...validated,
              command: cleanCommand,
              reasoning: cleanReasoning,
            };
          } else {
            opponentFallbackFactions[oppFaction.id] = true;
          }
        }
      }

      // Step 1c: Pre-Action Character Reasoning (P0-01 / Phase 5) — runs BEFORE resolveAction on dialogue, interrogation, negotiation, accusation, or betrayal
      const preActiveActor =
        session.actors.find((a) => a.id === session.activeActorId) ?? session.actors[0];
      const preParsed = parseActionCommand(params.rawCommand, session, preActiveActor.id);
      const effectivePreIntent = parsedIntentOverride?.intent ?? preParsed.intent;
      const preProhibitions = extractProhibitions(params.rawCommand, session).prohibitions;
      const preEnvelope = resolveCommandEnvelope({
        rawCommand: params.rawCommand,
        aiPlanRaw: actionPlanOverride,
        session,
        excludeActorId: preActiveActor.id,
        localProhibitions: preProhibitions,
      });
      const envelopeTargetActorId = preEnvelope.actions
        .flatMap((a) => a.targetActorRefs)
        .find((id) => Boolean(id) && id !== preActiveActor.id);
      const preTargetActorId =
        params.targetId ??
        parsedIntentOverride?.targetActorId ??
        preParsed.targetActorId ??
        envelopeTargetActorId;
      const preNpcTarget = preTargetActorId
        ? session.actors.find(
            (a) => a.id === preTargetActorId && a.active && a.id !== preActiveActor.id
          )
        : undefined;
      const hasDialogueAction =
        effectivePreIntent === 'NEGOTIATE' ||
        effectivePreIntent === 'ACCUSE' ||
        effectivePreIntent === 'SABOTAGE_BETRAY' ||
        preEnvelope.mode === 'DIALOGUE' ||
        preEnvelope.actions.some(
          (a) => a.subTaskKind === 'interrogate' || a.actionType === 'interrogate_question'
        );
      const characterProposalOverrides: Record<string, CharacterReactionProposal> = {};
      let preNpcInternalReasoning: string | undefined;
      let pendingCharacterReasoningLog: GameSession['aiDecisionLog'][number] | undefined;
      if (
        preNpcTarget &&
        hasDialogueAction &&
        preEnvelope.mode !== 'READ_ONLY' &&
        preEnvelope.mode !== 'OBSERVE_EXTERNAL' &&
        aiConfig.roleRoutes.character_reasoning !== 'rule_engine' &&
        session.status === 'active'
      ) {
        const preLocObj = session.locations.find((l) => l.id === preActiveActor.locationId);
        const preForbiddenTerms = buildForbiddenSpoilerTerms(
          session,
          preActiveActor.factionId,
          preActiveActor.id
        );
        const preCogProfile = buildActorCognitiveContext(
          session,
          preNpcTarget.id,
          preActiveActor.id,
          effectivePreIntent === 'NEGOTIATE' || preEnvelope.mode === 'DIALOGUE'
            ? 'negotiation'
            : 'general'
        );
        const allowedDirectFacts = [
          ...(session.registries?.npcTestimonies ?? [])
            .filter((t) => t.actorId === preNpcTarget.id && t.revealed)
            .map((t) => `اظهارات ثبت‌شده (${t.title}): ${t.statement}`),
          ...(preNpcTarget.statements ?? []).slice(-3).map((s) => `گفته قبلی: ${s.text}`),
          ...session.knowledge
            .filter(
              (k) =>
                k.discoveredBy.includes(preNpcTarget.id) &&
                (k.type === 'PUBLIC' ||
                  k.ownerIds.includes(preActiveActor.id) ||
                  k.allowedRecipients.includes(preActiveActor.id))
            )
            .slice(0, 4)
            .map((k) => `${k.title}: ${k.content}`),
        ].slice(0, 8);
        const cleanDialogueUtterance = preEnvelope.dialogueUtterance ?? params.rawCommand;
        const preReasoningRes = await callAIRouterIfEnabled(
          'character_reasoning',
          `بازیکن («${preActiveActor.name}») خطاب به ${preNpcTarget.name} در «${preLocObj?.name ?? 'نامشخص'}» می‌گوید/می‌پرسد: «${cleanDialogueUtterance}». پیش از تغییر وضعیت جهان، واکنش پیشنهادی ${preNpcTarget.name} را صرفاً بر پایه allowedDirectFacts و لایه‌های شناختی (L1-L7) و با رعایت قیود نرم به‌صورت JSON معتبر پیشنهاد بده. هیچ نام، سمت یا ساعت جدیدی خارج از allowedDirectFacts اختراع نکن.`,
          {
            scenario: session.scenarioTitle,
            storyYear: session.storyYear,
            eraLabel: session.eraLabel,
            chapter: session.chapter,
            turn: session.turn,
            currentLocation: preLocObj?.name ?? 'نامشخص',
            npcName: preNpcTarget.name,
            targetActorName: preActiveActor.name,
            intent: effectivePreIntent,
            dialogueUtterance: cleanDialogueUtterance,
            softConstraints: preEnvelope.softConstraints,
            forbiddenTerms: preForbiddenTerms,
            allowedDirectFacts,
            cognitiveProfile: preCogProfile,
          }
        );
        const validatedProposal = validateCharacterReactionProposal(
          preReasoningRes.structuredJson,
          session,
          preNpcTarget.id
        );
        if (validatedProposal) {
          const sanitizeField = (val: string): string =>
            sanitizeAiNarration(val, session, preActiveActor.id, preActiveActor.factionId, '')
              .text;
          const sanitizeList = (items?: string[]): string[] | undefined =>
            items
              ? items
                  .map((item) => sanitizeField(item).trim())
                  .filter(Boolean)
              : undefined;
          const cleanReasoning = sanitizeField(validatedProposal.internalReasoning);
          const cleanHint = validatedProposal.spokenHint
            ? sanitizeField(validatedProposal.spokenHint)
            : undefined;
          const cleanQuestion = validatedProposal.questionToAsk
            ? sanitizeField(validatedProposal.questionToAsk)
            : undefined;
          const cleanWithheldReason = validatedProposal.withheldReason
            ? sanitizeField(validatedProposal.withheldReason)
            : undefined;
          const cleanProposal: CharacterReactionProposal = {
            ...validatedProposal,
            internalReasoning: cleanReasoning,
            spokenHint: cleanHint || undefined,
            questionToAsk: cleanQuestion || undefined,
            directObservations: sanitizeList(validatedProposal.directObservations),
            inferences: sanitizeList(validatedProposal.inferences),
            unknowns: sanitizeList(validatedProposal.unknowns),
            withheldReason: cleanWithheldReason || undefined,
          };
          characterProposalOverrides[preNpcTarget.id] = cleanProposal;
          preNpcInternalReasoning = cleanReasoning || undefined;
          pendingCharacterReasoningLog = {
            id: `ailog_cr_${Date.now().toString(36)}`,
            turn: session.turn,
            role: 'character_reasoning',
            provider: preReasoningRes.providerUsed,
            tone,
            summary: `${preNpcTarget.name} (${cleanProposal.stance}): ${(cleanReasoning || params.rawCommand).slice(0, 46)}`,
            estimatedTokens: 130,
            timestamp: new Date().toISOString(),
          };
        }
      }

      const sessionForResolve =
        readOnlyEntries.length > 0
          ? { ...session, readOnlyHistory: readOnlyEntries }
          : session;
      const sequence = resolveSequence(sessionForResolve, {
        rawCommand: params.rawCommand,
        targetId: params.targetId,
        targetLocationId: params.targetLocationId,
        visibility: params.visibility,
        parsedIntentOverride,
        actionPlanOverride,
        opponentProposalOverrides:
          Object.keys(opponentProposalOverrides).length > 0
            ? opponentProposalOverrides
            : undefined,
        opponentFallbackFactions:
          Object.keys(opponentFallbackFactions).length > 0
            ? opponentFallbackFactions
            : undefined,
        characterProposalOverrides:
          Object.keys(characterProposalOverrides).length > 0
            ? characterProposalOverrides
            : undefined,
        aiParserModelLabel,
        aiFallbackReason,
      });
      if (sequence.readOnly.length) setReadOnlyEntries((prev) => [...prev, ...sequence.readOnly]);
      if (sequence.unknown.length) {
        setAiError(`این بخش‌ها را متوجه نشدم و اجرا نشد: ${sequence.unknown.join(' | ')}`);
      }
      const resolved = sequence.result;
      if (!resolved) {
        setIsBusy(false);
        return;
      }

      const isZeroMutationReadOnlyOrGate =
        resolved.event.decisionTrace?.detectedMode === 'READ_ONLY' ||
        resolved.event.decisionTrace?.detectedMode === 'OBSERVE_EXTERNAL' ||
        resolved.event.decisionTrace?.detectedMode === 'CLARIFICATION_REQUIRED' ||
        (resolved.event.id.startsWith('ev_gate_') &&
          !resolved.session.eventLog.some((e) => e.id === resolved.event.id));
      if (isZeroMutationReadOnlyOrGate) {
        // Strict zero-mutation guarantee: keep session untouched, show read-only or gate-blocked card in timeline
        setReadOnlyEntries((prev) => [...prev, resolved.event]);
        playToneFeedback(
          tone,
          resolved.event.decisionTrace?.detectedMode === 'CLARIFICATION_REQUIRED'
            ? 'blocked'
            : 'hint',
          muted
        );
        setIsBusy(false);
        return;
      }

      const activeActor =
        resolved.session.actors.find((a) => a.id === resolved.session.activeActorId) ??
        resolved.session.actors[0];
      const scopedKnowledge = buildScopedKnowledgePayload(
        resolved.session,
        activeActor.id,
        activeActor.factionId
      );

      let finalSession = resolved.session;
      if (pendingCharacterReasoningLog) {
        finalSession = {
          ...finalSession,
          aiDecisionLog: [
            ...finalSession.aiDecisionLog,
            { ...pendingCharacterReasoningLog, turn: finalSession.turn },
          ],
        };
      }
      // Commit deterministic engine state immediately so resources, tasks, and turn advance with zero lag
      setSession(finalSession);
      playToneFeedback(
        tone,
        resolved.event.resultStatus === 'BLOCKED' || resolved.event.resultStatus === 'FAILURE'
          ? 'blocked'
          : 'success',
        muted
      );

      const roleForAction: AIRole =
        resolved.event.intent === 'NEGOTIATE' ? 'character_dialogue' : 'grounded_narrator';
      const configuredProvider =
        aiConfig.roleRoutes[roleForAction] ?? aiConfig.roleRoutes.game_director;

      // Key negotiation/interrogation NPC target (if any) for L1-L7 character_reasoning + dialogue
      const negotiationTargetId =
        resolved.event.targetId ??
        resolved.event.resolvedStepEffects?.find(
          (s) => s.targetId && s.targetId !== activeActor.id
        )?.targetId;
      const npcTarget = negotiationTargetId
        ? finalSession.actors.find(
            (a) => a.id === negotiationTargetId && a.active && a.id !== activeActor.id
          )
        : undefined;

      const currentLocObj = finalSession.locations.find((l) => l.id === activeActor.locationId);
      const forbiddenTerms = buildForbiddenSpoilerTerms(
        finalSession,
        activeActor.factionId,
        activeActor.id
      );

      const npcInternalReasoning = preNpcInternalReasoning;

      // Never let AI rewrite erase concrete multi-part / registry / forensic / testimony / structured-NPC answers!
      const isStructuredEngineAnswer =
        resolved.event.intent === 'TEAM_BRIEF' ||
        resolved.event.intent === 'SUMMON_ACTOR' ||
        resolved.event.resultStatus === 'NEEDS_CLARIFICATION' ||
        Boolean(resolved.event.decisionTrace?.vetoedSteps?.length) ||
        Boolean(resolved.event.structuredNpcResponse?.directObservations?.length) ||
        resolved.event.narrativeText.includes('مشاهدات مستقیم') ||
        resolved.event.narrativeText.includes('• ') ||
        resolved.event.narrativeText.includes('۱.') ||
        resolved.event.narrativeText.includes('\n\n') ||
        (resolved.session.directives?.filter(
          (d) => d.lastUpdatedTurn === resolved.session.turn
        ).length ?? 0) >= 2;
      if (
        configuredProvider !== 'rule_engine' &&
        !isStructuredEngineAnswer &&
        resolved.event.resultStatus !== 'NEEDS_CLARIFICATION' &&
        resolved.event.resultStatus !== 'BLOCKED'
      ) {
        const narratorPacket = buildGroundedNarratorPacket(
          finalSession,
          resolved.event,
          activeActor,
          activeActor.factionId
        );
        const cognitiveTargetId =
          roleForAction === 'character_dialogue' && npcTarget ? npcTarget.id : activeActor.id;
        const cognitivePeerId =
          roleForAction === 'character_dialogue' && npcTarget
            ? activeActor.id
            : resolved.event.targetId;
        const cognitiveProfile = buildActorCognitiveContext(
          finalSession,
          cognitiveTargetId,
          cognitivePeerId
        );

        const aiRes = await callAIRouterIfEnabled(
          roleForAction,
          `نتیجه قطعی موتور بازی برای دستور «${params.rawCommand}» این بوده است: ${resolved.event.resultStatus}. مکان فعلی قطعی بازیکن: «${currentLocObj?.name ?? 'نامشخص'}». توضیح واقعی موتور: ${resolved.event.narrativeText}. آن را دقیقاً در لحن ${TONE_META[tone].shortLabel} کوتاه و جذاب بازنویسی کن بدون تغییر دادن مکان، اعداد، یا قوانین.`,
          {
            scenario: finalSession.scenarioTitle,
            eraLabel: finalSession.eraLabel,
            chapter: finalSession.chapter,
            turn: finalSession.turn,
            actorName: activeActor.name,
            forbiddenTerms,
            allowedKnowledge: scopedKnowledge.slice(0, 5),
            consequences: resolved.event.consequences,
            cognitiveProfile,
            npcInternalReasoning,
            resolvedStepEffects: resolved.event.resolvedStepEffects?.slice(0, 5),
            ...narratorPacket,
          }
        );

        if (aiRes.error) {
          setAiError(aiRes.error);
        } else if (aiRes.text) {
          const checked = sanitizeAiNarration(
            aiRes.text,
            finalSession,
            activeActor.id,
            activeActor.factionId,
            resolved.event.narrativeText
          );
          setSession((prev) => {
            if (!prev) return prev;
            const next = JSON.parse(JSON.stringify(prev)) as GameSession;
            const targetEv = next.eventLog.find((ev) => ev.id === resolved.event.id);
            if (targetEv) {
              targetEv.narrativeText = checked.text;
              targetEv.aiProviderUsed = checked.sanitized
                ? 'rule_engine_guarded'
                : aiRes.providerUsed;
            }
            const cmdRec = next.commandHistory?.find((c) => c.eventId === resolved.event.id);
            if (cmdRec && !checked.sanitized) {
              cmdRec.preliminaryResult = checked.text;
              if (cmdRec.status === 'COMPLETED') cmdRec.finalResult = checked.text;
            }
            next.aiDecisionLog.push({
              id: `ailog_${Date.now().toString(36)}`,
              turn: next.turn,
              role: roleForAction,
              provider: checked.sanitized ? 'anti_spoiler_guard' : aiRes.providerUsed,
              tone,
              summary: checked.sanitized
                ? `${params.rawCommand.slice(0, 34)} (${checked.reason ?? 'پالایش شد'})`
                : params.rawCommand.slice(0, 50),
              estimatedTokens: 160,
              timestamp: new Date().toISOString(),
            });
            return next;
          });
        }
      }

      setIsBusy(false);
    },
    [session, readOnlyEntries, aiConfig.roleRoutes, callAIRouterIfEnabled, tone, muted]
  );

  const handleSwitchFaction = useCallback((factionId: string) => {
    setSession((prev) => {
      if (!prev) return prev;
      const fac = prev.factions.find((f) => f.id === factionId);
      if (!fac) return prev;
      return {
        ...prev,
        activeFactionId: fac.id,
        activeActorId: fac.playerActorId,
      };
    });
  }, []);

  const handleReserveResource = useCallback((resourceId: string, amount: number) => {
    setSession((prev) => {
      if (!prev) return prev;
      const next = JSON.parse(JSON.stringify(prev)) as GameSession;
      const res = reserveResource(next, resourceId, amount, `manual_rsv_${Date.now()}`, 'رزرو دستی بازیکن');
      showQuickNotice(res.message);
      return next;
    });
  }, [showQuickNotice]);

  const handleReleaseResource = useCallback((resourceId: string, amount: number) => {
    setSession((prev) => {
      if (!prev) return prev;
      const next = JSON.parse(JSON.stringify(prev)) as GameSession;
      const res = releaseResourceReservation(next, resourceId, amount, `manual_rel_${Date.now()}`, 'آزادسازی دستی');
      showQuickNotice(res.message);
      return next;
    });
  }, [showQuickNotice]);

  const handleTransferResource = useCallback((fromId: string, toId: string, amount: number) => {
    setSession((prev) => {
      if (!prev) return prev;
      const next = JSON.parse(JSON.stringify(prev)) as GameSession;
      const res = transferResource(next, fromId, toId, amount, `manual_xfer_${Date.now()}`, 'انتقال بین منابعی');
      showQuickNotice(res.message);
      return next;
    });
  }, [showQuickNotice]);

  const handleCreateTask = useCallback(
    (input: {
      title: string;
      description: string;
      priority: TaskDef['priority'];
      durationMinutes: number;
    }) => {
      setSession((prev) => {
        if (!prev) return prev;
        const next = JSON.parse(JSON.stringify(prev)) as GameSession;
        const t = createDynamicTask(next, {
          ...input,
          ownerFactionId: next.activeFactionId,
          assignedActorId: next.activeActorId,
        });
        showQuickNotice(`مأموریت «${t.title}» ثبت شد.`);
        return next;
      });
    },
    [showQuickNotice]
  );

  const handleShareKnowledge = useCallback(
    (factId: string, toActorId: string) => {
      setSession((prev) => {
        if (!prev) return prev;
        const next = JSON.parse(JSON.stringify(prev)) as GameSession;
        const target = next.actors.find((a) => a.id === toActorId);
        if (!target) return prev;
        const res = transferKnowledge(next, factId, next.activeActorId, target.id, target.factionId);
        showQuickNotice(res.message);
        return next;
      });
    },
    [showQuickNotice]
  );

  const handleSendAdvisorMessage = useCallback(
    async (advisorId: string, message: string) => {
      if (!session) return;
      setIsBusy(true);
      const next = JSON.parse(JSON.stringify(session)) as GameSession;
      const adv = next.advisors.find((a) => a.id === advisorId);
      if (!adv) {
        setIsBusy(false);
        return;
      }
      adv.messages.push({
        id: `msg_p_${Date.now()}`,
        sender: 'player',
        text: message,
        turn: next.turn,
        gameTimeMinutes: next.gameTimeMinutes,
      });

      const scopedFacts = next.knowledge
        .filter(
          (k) => adv.knowledgeScopeIds.includes(k.id) || k.discoveredBy.includes(adv.factionId)
        )
        .map((k) => ({ title: k.title, content: k.content }));

      const advisorForbiddenTerms = buildForbiddenSpoilerTerms(
        next,
        adv.factionId,
        next.activeActorId
      );
      const advisorFallback = generateDeterministicAdvisorReply(next, advisorId, message);
      const activeLocName = next.locations.find(
        (l) => l.id === next.actors.find((a) => a.id === next.activeActorId)?.locationId
      )?.name;

      const aiRes = await callAIRouterIfEnabled('advisor', message, {
        storyYear: next.storyYear,
        eraLabel: next.eraLabel,
        currentLocation: activeLocName,
        forbiddenTerms: advisorForbiddenTerms,
        advisorName: adv.name,
        adviceStyle: adv.adviceStyle,
        loyalty: adv.loyalty,
        allowedFacts: scopedFacts,
        activeTasks: next.tasks
          .filter((t) => t.ownerFactionId === adv.factionId && t.status !== 'COMPLETED')
          .map((t) => t.title),
      });

      if (aiRes.error) {
        setAiError(aiRes.error);
        adv.messages.push({
          ...advisorFallback,
          text: `(پاسخ از موتور قوانین داخلی چون سرویس AI خطا داد) ${advisorFallback.text}`,
        });
      } else if (aiRes.text) {
        const checkedAdvisor = sanitizeAiNarration(
          aiRes.text,
          next,
          next.activeActorId,
          adv.factionId,
          advisorFallback.text
        );
        adv.messages.push({
          id: `msg_a_${Date.now()}`,
          sender: 'advisor',
          text: checkedAdvisor.text,
          turn: next.turn,
          gameTimeMinutes: next.gameTimeMinutes,
          delayed: adv.kind === 'remote' && adv.responseDelayMinutes > 0,
          providerUsed: checkedAdvisor.sanitized
            ? 'anti_spoiler_guard'
            : aiRes.providerUsed,
        });
      } else {
        adv.messages.push(advisorFallback);
      }

      setSession(next);
      playToneFeedback(tone, 'hint', muted);
      setIsBusy(false);
    },
    [session, callAIRouterIfEnabled, tone, muted]
  );

  const handleRequestHint = useCallback(
    async (level?: HintLevel) => {
      if (!session) return;
      setIsBusy(true);
      const next = JSON.parse(JSON.stringify(session)) as GameSession;
      const result = requestDynamicHint(next, next.activeActorId, next.activeFactionId, level);
      showQuickNotice(result.message);
      if (result.ok) {
        setSession(next);
        playToneFeedback(tone, 'hint', muted);
      }
      setIsBusy(false);
    },
    [session, showQuickNotice, tone, muted]
  );

  const handleActivateHiddenActor = useCallback(
    (actorId: string) => {
      setSession((prev) => {
        if (!prev) return prev;
        const next = JSON.parse(JSON.stringify(prev)) as GameSession;
        const target = next.actors.find((a) => a.id === actorId);
        if (!target) return prev;
        target.active = true;
        target.activatedAtTurn = next.turn;
        showQuickNotice(`شخصیت پنهان «${target.name}» به داستان اضافه شد.`);
        return next;
      });
    },
    [showQuickNotice]
  );

  const handleOpenStudioNew = useCallback(
    (returnTo: 'title' | 'playing') => {
      setStudioReturnScreen(returnTo);
      setWizardDraft((prev) => prev ?? createEmptyWizardDraft(tone));
      setScreen('studio');
    },
    [tone]
  );

  const handleOpenStudioForScenario = useCallback(
    (scenario: ScenarioBlueprint, returnTo: 'title' | 'playing') => {
      const converted = draftFromScenarioBlueprint(scenario);
      setStudioReturnScreen(returnTo);
      setWizardDraft(converted);
      saveWizardDraft(converted);
      setScreen('studio');
    },
    []
  );

  const handleDeleteCustomScenario = useCallback(
    (scenarioId: string) => {
      const updated = deleteCustomScenario(scenarioId);
      setCustomScenarios(updated);
      if (selectedScenarioId === scenarioId) {
        setSelectedScenarioId(BUILT_IN_SCENARIOS[0].id);
      }
      showQuickNotice('سناریوی سفارشی از بانک محلی حذف شد.');
    },
    [selectedScenarioId, showQuickNotice]
  );

  const handleSaveStudioScenario = useCallback(
    (scenario: ScenarioBlueprint, startImmediately: boolean) => {
      const updated = saveCustomScenario(scenario);
      setCustomScenarios(updated);
      clearWizardDraft();
      setWizardDraft(null);
      setSelectedScenarioId(scenario.id);
      setTone(scenario.defaultTone);

      if (startImmediately) {
        const fresh = createSessionFromScenario(scenario, scenario.defaultTone);
        setSession(fresh);
        setReadOnlyEntries([]);
        saveAutoSession(fresh);
        setSavedAutoSession(fresh);
        setActiveTab('story');
        setScreen('playing');
        playToneFeedback(scenario.defaultTone, 'start', muted);
        showQuickNotice(`سناریوی «${scenario.title}» ذخیره و بلافاصله آغاز شد.`);
      } else {
        setScreen('title');
        showQuickNotice(`سناریوی «${scenario.title}» در بانک محلی ذخیره شد.`);
      }
    },
    [muted, showQuickNotice]
  );

  const handleSaveToSlot = useCallback(
    (name: string) => {
      if (!session) return;
      const updated = saveToNamedSlot(name, session, readOnlyEntries);
      setSaveSlots(updated);
      setSaveFeedback(`ذخیره «${name || `نوبت ${session.turn}`}» با موفقیت در مرورگر ثبت شد.`);
    },
    [session, readOnlyEntries]
  );

  const handleLoadSlot = useCallback((slot: SaveSlotRecord) => {
    setSession(slot.session);
    setReadOnlyEntries(slot.session.readOnlyHistory ?? []);
    setTone(slot.session.tone);
    setActiveTab('story');
    setScreen('playing');
    setSaveFeedback(`ذخیره «${slot.name}» بارگذاری شد.`);
  }, []);

  const handleDeleteSlot = useCallback((slotId: string) => {
    setSaveSlots(deleteSaveSlot(slotId));
  }, []);

  const handleDownloadJson = useCallback(() => {
    if (!session) return;
    const blob = new Blob([exportSessionAsJson(session, readOnlyEntries)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${session.scenarioId}-turn-${session.turn}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setSaveFeedback('فایل پشتیبان JSON دانلود شد.');
  }, [session, readOnlyEntries]);

  const handleImportJsonFile = useCallback((file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseImportedJsonArtifact(String(reader.result ?? ''));
      if (!parsed.ok) {
        setImportError(parsed.error);
        setSaveFeedback(parsed.error);
        return;
      }
      setImportError(undefined);
      if (parsed.kind === 'scenario' && parsed.scenario) {
        const updated = saveCustomScenario(parsed.scenario);
        setCustomScenarios(updated);
        setSelectedScenarioId(parsed.scenario.id);
        setTone(parsed.scenario.defaultTone);
        setSaveFeedback(`طرح سناریو «${parsed.scenario.title}» وارد بانک محلی شد.`);
        showQuickNotice(`سناریوی «${parsed.scenario.title}» به بانک محلی اضافه شد.`);
        return;
      }
      if (parsed.kind === 'session' && parsed.session) {
        setSession(parsed.session);
        setReadOnlyEntries(parsed.session.readOnlyHistory ?? []);
        setTone(parsed.session.tone);
        setScreen('playing');
        setActiveTab('story');
        setSaveFeedback('فایل ذخیره با موفقیت بازیابی شد.');
      }
    };
    reader.readAsText(file);
  }, [showQuickNotice]);

  const handleResetUsage = useCallback(async () => {
    setUsage({
      totalCalls: 0,
      ruleEngineCalls: 0,
      geminiLiteCalls: 0,
      geminiBalancedCalls: 0,
      customCalls: 0,
      estimatedTokensUsed: 0,
      estimatedTokensSaved: 0,
      errors: 0,
    });
    await fetch('/api/ai/reset-usage', { method: 'POST' }).catch(() => {});
  }, []);

  const activeScenarioBlueprint = useMemo(
    () =>
      allScenarios.find((s) => s.id === (session?.scenarioId ?? selectedScenarioId)) ??
      allScenarios[0],
    [allScenarios, session?.scenarioId, selectedScenarioId]
  );

  if (screen === 'studio') {
    const draftToEdit = wizardDraft ?? createEmptyWizardDraft(tone);
    return (
      <ScenarioStudioView
        initialDraft={draftToEdit}
        onDraftChange={(next) => {
          setWizardDraft(next);
          saveWizardDraft(next);
        }}
        onSaveScenario={handleSaveStudioScenario}
        onExitStudio={() => setScreen(studioReturnScreen === 'playing' && session ? 'playing' : 'title')}
        onCallAIForStudio={callAIForStudio}
        activeScenarioProviderLabel={PROVIDER_SHORT_LABEL[aiConfig.roleRoutes.scenario_generation]}
      />
    );
  }

  if (screen === 'title' || !session) {
    return (
      <TitleScreen
        scenarios={allScenarios}
        selectedScenarioId={selectedScenarioId}
        onSelectScenario={setSelectedScenarioId}
        tone={tone}
        onSelectTone={handleSelectTone}
        onStartScenario={handleStartScenario}
        savedAutoSession={savedAutoSession}
        onResumeAuto={handleResumeAuto}
        saveSlots={saveSlots}
        onLoadSlot={handleLoadSlot}
        onImportJsonFile={handleImportJsonFile}
        importError={importError}
        onOpenScenarioStudio={() => handleOpenStudioNew('title')}
        hasWizardDraft={Boolean(wizardDraft && (wizardDraft.title || wizardDraft.corePremise))}
        onEditCustomScenario={(sc) => handleOpenStudioForScenario(sc, 'title')}
        onDeleteCustomScenario={handleDeleteCustomScenario}
        aiConfig={aiConfig}
        onUpdateAiConfig={handleUpdateAiConfig}
        usage={usage}
        onResetUsage={handleResetUsage}
        serverStatus={serverStatus}
      />
    );
  }

  const remainingMinutes = Math.max(0, session.totalTimeMinutes - session.gameTimeMinutes);

  return (
    <div className="tone-atmosphere min-h-screen flex flex-col relative">
      <div className="tone-vignette fixed inset-0 z-0" aria-hidden="true" />

      {/* Clean Single-Row Top Bar */}
      <header className="sticky top-0 z-30 bg-[var(--bg-canvas)]/95 border-b border-[var(--border-hairline)]">
        <div className="max-w-[1360px] mx-auto px-3 md:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 md:gap-4">
          {/* Zone 1: Brand & Scenario Title */}
          <button
            type="button"
            onClick={() => setScreen('title')}
            className="flex items-center gap-2 text-[var(--text-primary)] whitespace-nowrap shrink-0 cursor-pointer min-w-0"
          >
            <ToneEmblem tone={tone} size={26} />
            <span className="tone-heading text-base sm:text-xl font-bold truncate max-w-[112px] sm:max-w-[200px] lg:max-w-none">
              {session.scenarioTitle}
            </span>
          </button>

          {/* Zone 2: Clean Typography Navigation Tabs */}
          <nav
            aria-label="بخش‌های موتور بازی"
            className="hidden lg:flex items-center gap-5 text-sm font-medium overflow-x-auto"
          >
            {TAB_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`py-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer border-b-2 ${
                    active
                      ? 'text-[var(--text-primary)] border-[var(--accent)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] border-transparent'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Clock, Tone Switcher, Quick Save, Sound, Pause */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <span
              className="hidden sm:inline-block text-xs font-mono tabular-nums text-[var(--text-secondary)] whitespace-nowrap px-2"
              title="زمان باقی‌مانده سناریو"
            >
              {remainingMinutes} دقیقه
            </span>

            <label htmlFor="live-tone-select" className="sr-only">
              تغییر لحن داستان
            </label>
            <select
              id="live-tone-select"
              value={tone}
              onChange={(e) => handleSelectTone(e.target.value as StoryTone)}
              className="pe-2 ps-6 sm:pe-3 sm:ps-7 py-1.5 text-xs bg-[var(--bg-subtle)] text-[var(--text-primary)] border border-[var(--border-hairline)] rounded-md cursor-pointer"
            >
              {TONE_LIST.map((t) => (
                <option key={t} value={t}>
                  {TONE_META[t].shortLabel}
                </option>
              ))}
            </select>

            <button
              type="button"
              aria-label="ذخیره سریع محلی"
              onClick={() => {
                saveAutoSession(session);
                showQuickNotice(`نوبت ${session.turn} در حافظه محلی ذخیره شد.`);
              }}
              className="p-1.5 sm:p-2 rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] cursor-pointer"
            >
              <Save size={16} />
            </button>

            <button
              type="button"
              aria-label={muted ? 'فعال کردن صدا' : 'بی‌صدا کردن'}
              onClick={() => setMuted((m) => !m)}
              className="p-1.5 sm:p-2 rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] cursor-pointer"
            >
              {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
            </button>

            <button
              type="button"
              aria-label="توقف بازی"
              onClick={() => setScreen('paused')}
              className="p-1.5 sm:p-2 rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] cursor-pointer"
            >
              <Pause size={16} />
            </button>
          </div>
        </div>

        {/* Mobile/Tablet Horizontal Tabs */}
        <nav
          aria-label="بخش‌های بازی موبایل"
          className="flex lg:hidden items-center gap-4 px-4 pb-2.5 overflow-x-auto text-xs font-medium"
        >
          {TAB_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`py-1 whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                  active
                    ? 'text-[var(--text-primary)] border-[var(--accent)]'
                    : 'text-[var(--text-muted)] border-transparent'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Viewport */}
      <main className="relative z-10 flex-1 max-w-[1360px] w-full mx-auto px-4 md:px-6 py-6">
        {toastMsg && (
          <div
            role="status"
            className="mb-4 tone-surface border-[var(--border-strong)] px-4 py-2.5 text-xs text-[var(--text-primary)]"
          >
            {toastMsg}
          </div>
        )}

        {activeTab === 'story' && (
          <StoryPanel
            session={session}
            onSubmitAction={handleSubmitAction}
            onSwitchFaction={handleSwitchFaction}
            onGoToAdvisor={() => setActiveTab('advisor')}
            onGoToAI={() => setActiveTab('ai')}
            onOpenCharacterRef={() => {
              setFocusedCharacterId(undefined);
              setShowCharacterRef(true);
            }}
            onSelectCharacter={(actorId) => {
              setFocusedCharacterId(actorId);
              setShowCharacterRef(true);
            }}
            onAcknowledgeDirective={(directiveId) => {
              setSession((prev) => {
                if (!prev) return prev;
                const next = JSON.parse(JSON.stringify(prev)) as GameSession;
                markDirectiveSeen(next, directiveId);
                return next;
              });
            }}
            isSubmitting={isBusy}
            aiError={aiError}
            onDismissAiError={() => setAiError(undefined)}
            onSwitchToRuleEngine={switchToRuleEngine}
            activeDefaultProvider={PROVIDER_SHORT_LABEL[aiConfig.roleRoutes.game_director]}
            readOnlyEntries={readOnlyEntries}
          />
        )}

        {activeTab === 'resources' && (
          <ResourcesTasksPanel
            session={session}
            onReserveResource={handleReserveResource}
            onReleaseResource={handleReleaseResource}
            onTransferResource={handleTransferResource}
            onCreateTask={handleCreateTask}
          />
        )}

        {activeTab === 'knowledge' && (
          <KnowledgeActorsPanel
            session={session}
            onShareKnowledge={handleShareKnowledge}
          />
        )}

        {activeTab === 'advisor' && (
          <AdvisorHintsPanel
            session={session}
            onSendAdvisorMessage={handleSendAdvisorMessage}
            onRequestHint={handleRequestHint}
            isBusy={isBusy}
          />
        )}

        {activeTab === 'gamemaster' && (
          <GameMasterPanel
            session={session}
            activeScenario={activeScenarioBlueprint}
            onActivateHiddenActor={handleActivateHiddenActor}
            onOpenNewScenarioStudio={() => handleOpenStudioNew('playing')}
            onEditActiveScenarioInStudio={(sc) => handleOpenStudioForScenario(sc, 'playing')}
            onToggleHotSeatDebug={(enabled) =>
              setSession((prev) =>
                prev
                  ? {
                      ...prev,
                      gameMode: enabled ? 'hot_seat_debug' : 'single_player',
                      activeFactionId: enabled
                        ? prev.activeFactionId
                        : (prev.factions.find((f) => f.controller !== 'ai') ?? prev.factions[0]).id,
                      activeActorId: enabled
                        ? prev.activeActorId
                        : (prev.factions.find((f) => f.controller !== 'ai') ?? prev.factions[0])
                            .playerActorId,
                    }
                  : prev
              )
            }
            onSwitchFaction={handleSwitchFaction}
          />
        )}

        {activeTab === 'ai' && (
          <AISettingsPanel
            config={aiConfig}
            onUpdateConfig={handleUpdateAiConfig}
            usage={usage}
            onResetUsage={handleResetUsage}
            serverStatus={serverStatus}
            session={session}
            saveSlots={saveSlots}
            onSaveToSlot={handleSaveToSlot}
            onLoadSlot={handleLoadSlot}
            onDeleteSlot={handleDeleteSlot}
            onDownloadJson={handleDownloadJson}
            onImportJsonFile={handleImportJsonFile}
            saveFeedback={saveFeedback}
          />
        )}
      </main>

      {(screen === 'paused' || session.status === 'ended') && (
        <EndingModal
          mode={session.status === 'ended' ? 'ended' : 'paused'}
          session={session}
          onResume={() => setScreen('playing')}
          onRestart={handleStartNew}
          onBackToTitle={() => setScreen('title')}
          onOpenReplay={() => {
            setScreen('playing');
            setActiveTab('gamemaster');
          }}
        />
      )}

      <CharacterReferenceModal
        session={session}
        isOpen={showCharacterRef}
        focusedActorId={focusedCharacterId}
        onClose={() => setShowCharacterRef(false)}
      />
    </div>
  );
}
