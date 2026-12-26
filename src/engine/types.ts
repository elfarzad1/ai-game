export type StoryTone = 'horror' | 'detective' | 'comedy';

export type ScenarioCategory =
  | 'investigation'
  | 'conflict_strategy'
  | 'heist_crime'
  | 'survival_mystery';

export type ResourceCategory =
  | 'human'
  | 'financial'
  | 'material'
  | 'information'
  | 'operational'
  | 'social_political'
  | 'human_condition';

export type ReservationStatus =
  | 'AVAILABLE'
  | 'RESERVED'
  | 'IN_USE'
  | 'UNAVAILABLE'
  | 'MAINTENANCE';

export type KnowledgeType =
  | 'PUBLIC'
  | 'PRIVATE'
  | 'TEAM'
  | 'SECRET'
  | 'UNKNOWN'
  | 'INFERRED'
  | 'MISINFORMATION';

export type BeliefStance =
  | 'knows_truth'
  | 'suspects_truth'
  | 'misinformed'
  | 'wrong_conclusion'
  | 'no_opinion';

export type VisibilityScope =
  | 'ACTOR_ONLY'
  | 'TEAM_ONLY'
  | 'TARGETED'
  | 'PUBLIC'
  | 'GM_ONLY';

export type EvidenceKind =
  | 'direct'
  | 'indirect'
  | 'witness'
  | 'digital'
  | 'physical'
  | 'conflicting'
  | 'false_lead';

export type TaskType =
  | 'MAIN'
  | 'OPTIONAL'
  | 'SECRET'
  | 'PERSONAL'
  | 'TEAM'
  | 'TIME_CRITICAL'
  | 'CONDITIONAL'
  | 'EMERGENT';

export type TaskStatus =
  | 'LOCKED'
  | 'AVAILABLE'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'FAILED';

export type DependencyMode = 'AND' | 'OR' | 'CONDITIONAL';

export type MoodType =
  | 'CALM'
  | 'ANGRY'
  | 'ANXIOUS'
  | 'CONFIDENT'
  | 'SUSPICIOUS'
  | 'DEFENSIVE'
  | 'HOPEFUL'
  | 'CONFUSED';

export type DomainDecision =
  | 'ACCEPTED'
  | 'ACCEPTED_WITH_COST'
  | 'PARTIALLY_ACCEPTED'
  | 'DELAYED'
  | 'REQUIRES_APPROVAL'
  | 'REJECTED';

export type ActionResultStatus =
  | 'SUCCESS'
  | 'PARTIAL_SUCCESS'
  | 'FAILURE'
  | 'BLOCKED'
  | 'DELAYED'
  | 'NEEDS_CLARIFICATION'
  | 'NEEDS_APPROVAL';

export type ActionIntent =
  | 'INVESTIGATE'
  | 'MOVE'
  | 'NEGOTIATE'
  | 'SUMMON_ACTOR'
  | 'TEAM_BRIEF'
  | 'ALLOCATE_RESOURCE'
  | 'SHARE_KNOWLEDGE'
  | 'STEALTH_ACT'
  | 'REQUEST_APPROVAL'
  | 'CONSULT_ADVISOR'
  | 'CREATE_TASK'
  | 'REST_RECOVER'
  | 'ACCUSE'
  | 'SABOTAGE_BETRAY'
  | 'CUSTOM';

export type InterrogationTone =
  | 'friendly'
  | 'neutral'
  | 'pressuring'
  | 'accusing'
  | 'psychologist';

export type RulePackName =
  | 'population'
  | 'economics'
  | 'organization'
  | 'time_logistics'
  | 'social'
  | 'investigation'
  | 'physical_environmental'
  | 'legal_institutional'
  | 'temporal_era';

export type CommandCategoryId =
  | 'investigation_forensic'
  | 'investigation_scene'
  | 'interrogation'
  | 'summon_order'
  | 'team_briefing'
  | 'logistics_staff'
  | 'clearance_permit'
  | 'movement'
  | 'stealth_ops'
  | 'intel_sharing'
  | 'planning_task'
  | 'recovery'
  | 'accusation'
  | 'sabotage'
  | 'advisor_consult'
  | 'custom_directive';

export type DirectiveStatus =
  | 'WAITING'
  | 'IN_PROGRESS'
  | 'PRELIMINARY'
  | 'COMPLETED'
  | 'BLOCKED'
  | 'UNPARSED'
  | 'NEEDS_CLARIFICATION'
  | 'READY'
  | 'FAILED';

export type ExecutionStatus =
  | 'ACCEPTED'
  | 'WAITING_FOR_RESOURCES'
  | 'WAITING_FOR_CAPACITY'
  | 'IN_PROGRESS'
  | 'WAITING_FOR_MINIMUM_TIME'
  | 'PARTIAL_RESULT'
  | 'COMPLETED'
  | 'FAILED'
  | 'BLOCKED'
  | 'CANCELLED'
  | 'EXPIRED';

export type ClauseCategory =
  | 'action'
  | 'constraint'
  | 'context'
  | 'expected_outcome';

export type CommandExecutionMode =
  | 'READ_ONLY'
  | 'OBSERVE_EXTERNAL'
  | 'DIALOGUE'
  | 'ACTION'
  | 'COMPOUND'
  | 'CLARIFICATION_REQUIRED';

export type ProhibitionType =
  | 'read_only'
  | 'no_summon'
  | 'no_report_request'
  | 'no_new_task'
  | 'no_npc_activation'
  | 'no_npc_movement'
  | 'no_new_event'
  | 'no_time_advance'
  | 'no_search'
  | 'no_enter'
  | 'no_touch_evidence'
  | 'no_allocate_crew'
  | 'no_resource_spend'
  | 'no_threat_or_pressure'
  | 'no_unverified_assumption';

export interface ExtractedProhibition {
  type: ProhibitionType;
  rawClause: string;
  matchedPattern: string;
  targetActorId?: string;
}

export interface InterpretedStepOutcome {
  id: string;
  label: string;
  actionKind: string;
  targetLabel?: string;
  channelLabel?: string;
  status: 'COMPLETED' | 'IN_PROGRESS' | 'VETOED' | 'BLOCKED' | 'UNPARSED';
  resultSummary: string;
  vetoRule?: string;
}

export interface TurnDecisionTrace {
  parserSource: 'ai_plan' | 'rule_engine' | 'rule_engine_fallback';
  modelLabel: string;
  aiFallbackReason?: string;
  detectedMode: CommandExecutionMode;
  primaryObjective?: string;
  dialogueUtterance?: string;
  extractedProhibitions: string[];
  prohibitionLabels?: string[];
  softConstraints?: string[];
  acceptedStepIds: string[];
  vetoedSteps: Array<{ stepLabel: string; reason: string; rule: string }>;
  unparsedFragments: string[];
  stepOutcomes?: InterpretedStepOutcome[];
  timeDeltaMinutes: number;
  resourceDeltaCount: number;
  mutatedActorIds: string[];
  preActionReasoningUsed: boolean;
  preActionReasoningActorId?: string;
}

export interface CommandEnvelope {
  mode: CommandExecutionMode;
  primaryObjective: string;
  actions: PlannedActionStep[];
  prohibitions: ExtractedProhibition[];
  softConstraints: string[];
  expectedOutputShape?: string[];
  contexts: string[];
  unparsedFragments: string[];
  dialogueUtterance?: string;
  source: 'ai_plan' | 'rule_engine';
  confidence: number; // 0..100
}

export type EventInitiator =
  | 'player'
  | 'rule_engine'
  | 'autonomous_npc'
  | 'opponent'
  | 'pacing_director'
  | 'scheduler';

export interface EventStateDelta {
  field: string;
  entityId?: string;
  before: string | number | boolean | null;
  after: string | number | boolean | null;
}

export type TestimonySourceKind =
  | 'direct_observation'
  | 'document_read'
  | 'hearsay'
  | 'indirect_report';

export interface StructuredNpcResponse {
  actorId: string;
  actorName: string;
  spokenReply: string;
  directObservations: string[];
  indirectReports?: string[];
  inferences: string[];
  unknowns: string[];
  withheldDueToTrust: boolean;
  withheldReason?: string;
  scoreFactors: Array<{ label: string; delta: number }>;
}

export interface KnowledgeTransferRecord {
  id: string;
  turn: number;
  eventId?: string;
  knowledgeId?: string;
  testimonyId?: string;
  sourceKind?: TestimonySourceKind;
  factSummary: string;
  fromActorId: string;
  fromActorName: string;
  toActorId: string;
  toActorName: string;
  channel: 'dialogue' | 'social_propagation' | 'team_brief' | 'share_knowledge';
  mode?: 'share' | 'distort' | 'warn' | 'collude' | 'testimony' | 'secret_disclosure';
  visibility: VisibilityScope;
  timestamp: string;
}

export type SubTaskKind =
  | 'scene_search'
  | 'camera_map'
  | 'keyholders'
  | 'last_seen_witness'
  | 'alibi_timeline'
  | 'forensic_lock_fingerprint'
  | 'entry_routes_ducts'
  | 'document_motive'
  | 'psych_pressure'
  | 'summon_actor'
  | 'interrogate'
  | 'psychologist_eval'
  | 'profile_lookup'
  | 'team_brief'
  | 'move'
  | 'allocate_crew'
  | 'stealth_act'
  | 'share_knowledge'
  | 'request_approval'
  | 'accuse'
  | 'create_task'
  | 'sabotage'
  | 'rest_recover'
  | 'evidence_check'
  | 'general';

export interface DirectiveUpdateEntry {
  id: string;
  turn: number;
  gameTimeMinutes: number;
  text: string;
  kind: 'preliminary' | 'progress' | 'completed' | 'finding' | 'blocked';
  linkedEventId?: string;
  progressPercent?: number;
  progressDelta?: number;
  isUpdatedThisTurn?: boolean;
}

export interface DirectiveSubCheck {
  id: string;
  label: string;
  done: boolean;
  updatedThisTurn: boolean;
  resultText?: string;
  reliabilityPercent?: number;
}

export interface DirectiveItem {
  id: string;
  number: number;
  parentCommandId?: string;
  title: string;
  rawSnippet: string;
  kind: SubTaskKind;
  category: CommandCategoryId;
  categoryLabel: string;
  status: DirectiveStatus;
  turnIssued: number;
  etaTurn?: number;
  turnsRemaining: number;
  targetActorId?: string;
  targetActorName?: string;
  targetLocationId?: string;
  targetLocationName?: string;
  preliminaryResult?: string;
  finalResult?: string;
  hasNewUpdate: boolean;
  lastUpdatedTurn: number;
  lastUpdatedSeq: number;
  linkedCommandIds: string[];
  linkedEvidenceIds: string[];
  updates: DirectiveUpdateEntry[];
  /** Phase 2: 0–100 progress + turn-level diff highlighting */
  progressPercent?: number;
  lastProgressDelta?: number;
  updatedInCurrentTurn?: boolean;
  lastUpdateKind?:
    | 'new'
    | 'progress'
    | 'completed'
    | 'resisted'
    | 'backfired'
    | 'blocked'
    | 'pending'
    | 'unparsed'
    | 'waiting';
  resolutionGuarantee?: boolean;
  subChecks?: DirectiveSubCheck[];
}

export type ActionStepType =
  | 'social_approach'
  | 'interrogate_question'
  | 'pressure_tactic'
  | 'forensic_check'
  | 'scene_search'
  | 'recruit_specialist'
  | 'summon_move'
  | 'intel_synthesis';

export interface PlannedActionStep {
  id: string;
  order: number;
  label: string;
  rawClause: string;
  actionType: ActionStepType;
  subTaskKind: SubTaskKind;
  leverageChannel?: LeverageChannel;
  targetActorRefs: string[];
  targetLocationRef?: string;
  intensity: number;
  isPersistenceAttempt: boolean;
  desiredGoal: string;
  estimatedTurns: number;
  specialistRole?: string;
  clauseType?: ClauseCategory;
  stepStatus?: DirectiveStatus;
  parentActionId?: string;
  clauseTone?: InterrogationTone;
  requestedManpower?: number;
  stepIntent?: ActionIntent;
  sequenceIndex?: number;
}

export interface ParentActionPlan {
  id: string;
  primaryObjective: string;
  targetActorIds: string[];
  targetLocationId?: string;
  constraints: string[];
  contexts: string[];
  expectedResults: string[];
  resourceRequirements: Record<string, number>;
  timeConstraints?: {
    urgency?: 'normal' | 'urgent';
    maxDurationMinutes?: number;
  };
  visibility: VisibilityScope;
  dependencies: string[];
  priority: 'critical' | 'high' | 'normal' | 'low';
}

export interface ClassifiedClause {
  text: string;
  category: ClauseCategory;
}

export interface StructuredActionPlan {
  steps: PlannedActionStep[];
  source: 'ai_planner' | 'rule_fallback';
  detectedTone: InterrogationTone;
  unparsedFragments: string[];
  parentAction?: ParentActionPlan;
  classifiedClauses?: ClassifiedClause[];
}

export interface CameraCoverageEntry {
  locationId: string;
  locationName: string;
  hasCoverage: boolean;
  status: 'active' | 'blind_spot' | 'limited' | 'external' | 'none_in_era';
  coverageNote: string;
  discovered: boolean;
}

export interface KeyholderEntry {
  id: string;
  name: string;
  roleTitle: string;
  keyType: string;
  status: 'on_site' | 'off_site' | 'summoned' | 'unknown';
  actorId?: string;
  note: string;
  discovered: boolean;
}

export interface LastSeenLogEntry {
  id: string;
  subject: string;
  timeLabel: string;
  actorName: string;
  actorId?: string;
  locationName: string;
  witnessStatus: string;
  note: string;
  discovered: boolean;
}

export interface NpcTestimonyDef {
  id: string;
  actorId: string;
  title: string;
  statement: string;
  sourceKind?: TestimonySourceKind;
  toneTrigger?: InterrogationTone[];
  minTrust?: number;
  minStress?: number;
  requiresPsychologist?: boolean;
  revealsContradiction?: boolean;
  linkedKnowledgeId?: string;
  hasHiddenNote?: boolean;
  revealed: boolean;
  revealedAtTurn?: number;
}

export interface CaseRegistries {
  cameras: CameraCoverageEntry[];
  keyholders: KeyholderEntry[];
  lastSeenLogs: LastSeenLogEntry[];
  npcTestimonies: NpcTestimonyDef[];
}

export interface CommandExecutionRecord {
  id: string;
  eventId: string;
  turnIssued: number;
  completesAtTurn: number;
  turnsTotal: number;
  turnsRemaining: number;
  rawCommand: string;
  intent: ActionIntent;
  category: CommandCategoryId;
  categoryLabel: string;
  status: 'IN_PROGRESS' | 'COMPLETED' | 'BLOCKED' | 'NEEDS_APPROVAL' | 'DELAYED';
  resultStatus: ActionResultStatus;
  preliminaryResult: string;
  finalResult?: string;
  locationId: string;
  locationName: string;
  targetActorId?: string;
  targetActorName?: string;
  pendingEvidenceId?: string;
  pendingKnowledgeId?: string;
  pendingTaskProgress?: number;
  revealedEvidenceIds: string[];
  revealedKnowledgeIds: string[];
  notes: string[];
  targetTaskId?: string;
  processId?: string;
  assignmentIds?: string[];
  executionStatus?: ExecutionStatus;
  minimumCompletionMinute?: number;
}

export interface CaseSummaryEntry {
  id: string;
  turn: number;
  gameTimeMinutes: number;
  kind: 'player' | 'completion' | 'opponent' | 'npc' | 'world';
  categoryLabel: string;
  summary: string;
}

export type HintChannel =
  | 'advisor_chat'
  | 'npc_dialogue'
  | 'unexpected_message'
  | 'object_observation'
  | 'ambient_event'
  | 'new_clue'
  | 'behavior_shift'
  | 'story_event';

export type HintLevel = 0 | 1 | 2 | 3 | 4;

export type HiddenNpcType =
  | 'anonymous_witness'
  | 'insider'
  | 'key_figure'
  | 'informant'
  | 'antagonist'
  | 'neutral'
  | 'independent_agenda';

export type AIRole =
  | 'character_dialogue'
  | 'character_reasoning'
  | 'advisor'
  | 'game_director'
  | 'hint_generation'
  | 'scenario_generation'
  | 'conversation_summary'
  | 'action_parsing'
  | 'grounded_narrator'
  | 'opponent_reasoning';

export type AIProviderType =
  | 'rule_engine'
  | 'gemini_lite'
  | 'gemini_balanced'
  | 'custom_openai';

export type CustomProviderPresetId =
  | 'openrouter'
  | 'openai'
  | 'tokenharbor'
  | 'deepseek'
  | 'groq'
  | 'gemini_openai'
  | 'ollama'
  | 'custom';

export interface CustomProviderConfig {
  id: string;
  name: string;
  providerPreset?: CustomProviderPresetId;
  protocol: 'openai_compatible' | 'ollama_local';
  endpoint: string;
  modelName: string;
  apiKey?: string;
  contextWindow: number;
  maxTokens: number;
  temperature: number;
  topP: number;
  timeoutMs: number;
  retryCount: number;
  jsonMode: boolean;
  envKeyName: string;
}

export interface AIRouterConfig {
  defaultProvider: AIProviderType;
  toneLocked: boolean;
  roleRoutes: Record<AIRole, AIProviderType>;
  customProvider: CustomProviderConfig;
  quotaGuard: boolean;
  maxCallsPerSession: number;
}

export interface AIUsageStats {
  totalCalls: number;
  ruleEngineCalls: number;
  geminiLiteCalls: number;
  geminiBalancedCalls: number;
  customCalls: number;
  estimatedTokensUsed: number;
  estimatedTokensSaved: number;
  errors: number;
  lastProvider?: string;
  lastError?: string;
}

export interface LocationDef {
  id: string;
  name: string;
  description: string;
  population: number;
  deployableCap: number;
  securityLevel: number;
  connectedTo: string[];
  environmentalCondition: string;
  accessible: boolean;
  factionControl?: string;
  maxOccupants?: number;
  maxOperationalCrew?: number;
  maxParallelTeams?: number;
  maxSpecialistSlots?: number;
  environmentalCapacity?: number;
}

export interface LocationCapacityState {
  locationId: string;
  locationName: string;
  maxOccupants: number;
  maxOperationalCrew: number;
  maxParallelTeams: number;
  maxSpecialistSlots: number;
  environmentalCapacity: number;
  currentOccupants: number;
  assignedCrew: number;
  activeTeams: number;
  overcrowdingPenalty: number; // 0–100
  interferenceRisk: number; // 0–100
}

export type CapacityPolicy = 'BLOCK' | 'QUEUE';

export type OperationAssignmentStatus =
  | 'AVAILABLE'
  | 'ASSIGNED'
  | 'ACTIVE'
  | 'WAITING'
  | 'PROMOTED'
  | 'RELEASED'
  | 'RESTING'
  | 'UNAVAILABLE';

export interface OperationAssignment {
  id: string;
  operationId: string;
  taskId?: string;
  factionId: string;
  locationId: string;
  resourceId: string;
  role: string;
  assignmentRole?: 'effective' | 'waiting' | 'overflow';
  crewCount: number;
  status: OperationAssignmentStatus;
  assignedAtMinute: number;
  expectedReleaseMinute: number;
  releasedAtMinute?: number;
  releaseReason?: string;
}

export interface OperationProfile {
  minCrew: number;
  optimalCrew: number;
  maxEffectiveCrew: number;
  workUnitsRequired: number;
  baseWorkDurationMinutes: number;
  minimumElapsedMinutes: number;
  initialResultMinutes: number;
  diminishingReturnFactor: number; // 0.1–1.0
  parallelizable: boolean;
  overcrowdingSensitive: boolean;
  qualityDecayPerHour: number;
  interruptible: boolean;
  requiredSpecialistDomains?: SpecialistDomain[];
  requiredSpecialistCount?: number;
}

export interface PartialResultPayload {
  provisionalFinding: string;
  currentQuality: number;
  confidencePercent: number;
  unverifiedItems: string[];
  methodLimitations: string[];
  nonFinalFacts: string[];
}

export type ProcessGaugeType = 'work' | 'elapsed_time' | 'integrity' | 'capacity';

export interface ProcessGauge {
  type: ProcessGaugeType;
  label: string;
  currentValue: number;
  targetValue: number;
  unit: string;
  percent: number;
}

export interface ProcessRuntime {
  id: string;
  commandRecordId?: string;
  targetTaskId?: string;
  actorId: string;
  factionId: string;
  locationId: string;
  locationName: string;
  title: string;
  intent: ActionIntent;
  status: ExecutionStatus;
  capacityPolicy?: CapacityPolicy;
  startMinute: number;
  actualStartMinute?: number;
  elapsedMinutes: number;
  minimumElapsedMinutes: number;
  workDurationMinutes: number;
  workUnitsRequired?: number;
  completedWorkUnits?: number;
  initialResultMinutes: number;
  finalResultMinute: number;
  deadlineMinute?: number;
  requestedCrew: number;
  assignedCrew: number;
  effectiveCrew: number;
  waitingCrew?: number;
  overflowCrew: number;
  workProgress: number; // 0–100
  qualityScore: number; // 0–100
  rawQualityScore?: number;
  capacityLoadPercent: number; // 0–100
  initialResultReported: boolean;
  partialResultPayload?: PartialResultPayload;
  queueWaitEstimateMinutes?: number;
  qualityDecayPerHour?: number;
  environmentalDecayFactor?: number;
  requiredSpecialistDomains?: SpecialistDomain[];
  requiredSpecialistCount?: number;
  capacitySummary?: {
    occupants: number;
    maxOccupants: number;
    assignedCrew: number;
    maxOperationalCrew: number;
    environmentalCapacity: number;
    activeTeams: number;
    maxParallelTeams: number;
    specialistSlotsUsed: number;
    maxSpecialistSlots: number;
  };
  primaryConstraint: string;
  pendingEvidenceId?: string;
  pendingKnowledgeId?: string;
  assignmentIds: string[];
  gauges: {
    work: ProcessGauge;
    elapsed_time: ProcessGauge;
    integrity: ProcessGauge;
    capacity: ProcessGauge;
  };
}

export interface ActionPreviewReport {
  rawCommand: string;
  targetId?: string;
  targetLocationId?: string;
  targetLocationName: string;
  visibility: VisibilityScope;
  intent: ActionIntent;
  stepCount: number;
  requestedCrew: number;
  allocatableCrew: number;
  effectiveCrew: number;
  overflowCrew: number;
  waitingCrew: number;
  locationMaxCrew: number;
  locationCurrentCrew: number;
  estimatedDurationMinutes: number;
  workDurationMinutes: number;
  minimumElapsedMinutes: number;
  initialResultMinutes: number;
  primaryConstraint: string;
  explanation: string;
  estimatedResourceCosts: Array<{ label: string; amount: number; unit: string }>;
  estimatedClockFinish: string;
  requiresConfirmation: boolean;
}

export interface OutcomeDimensions {
  executionStatus: ExecutionStatus;
  taskStatus?: TaskStatus;
  evidenceQuality?: number; // 0–100
  confidence?: number; // 0–100
}

export interface OrganizationDef {
  id: string;
  name: string;
  factionId: string;
  totalStaff: number;
  activeStaff: number;
  commandCapacity: number;
  authorityLevel: number;
  maintenancePerTurn: number;
}

export interface WorldObjectDef {
  id: string;
  name: string;
  locationId: string;
  ownerId?: string;
  locked: boolean;
  hidden: boolean;
  description: string;
  clueIds: string[];
}

export interface ResourceDef {
  id: string;
  name: string;
  unit: string;
  category: ResourceCategory;
  ownerId: string;
  currentAmount: number;
  maxCapacity: number;
  minRequired: number;
  reservedAmount: number;
  availability: ReservationStatus;
  regenerationRate: number;
  consumptionRate: number;
  maintenanceCost: number;
  transferable: boolean;
  expiresAtTurn?: number;
  visibility: VisibilityScope;
}

export interface ResourceLedgerEntry {
  id: string;
  eventId: string;
  resourceId: string;
  resourceName: string;
  ownerId: string;
  delta: number;
  balanceAfter: number;
  cause: string;
  gameTimeMinutes: number;
  turn: number;
  kind: 'consume' | 'gain' | 'reserve' | 'release' | 'transfer' | 'maintenance';
}

export interface PersonalityTraits {
  confidence: number;
  caution: number;
  boldness: number;
  ambition: number;
  loyalty: number;
  riskTolerance: number;
  cooperation: number;
  deception: number;
  adaptability: number;
}

export interface MotivationProfile {
  primaryGoal: string;
  secondaryGoals: string[];
  interests: string[];
  fears: string[];
  weaknesses: string[];
  redLines: string[];
}

export interface DecisionModel {
  evidenceStyle: 'analytical' | 'intuitive' | 'paranoid' | 'opportunistic';
  sourceTrustThreshold: number;
  failureReaction: 'retreat' | 'double_down' | 'adapt' | 'blame';
  selfInterestWeight: number;
  groupInterestWeight: number;
  timePressureSensitivity: number;
  flexibility: number;
}

export type PsychologicalArchetype =
  | 'anxious_bureaucrat'
  | 'calculating_manipulator'
  | 'predatory_thrillseeker'
  | 'loyal_protector'
  | 'pragmatic_opportunist'
  | 'paranoid_observer'
  | 'honest_dutybound'
  | 'vulnerable_witness';

export type LeverageChannel =
  | 'psychological_pressure'
  | 'intimidation_threat'
  | 'empathy_safety'
  | 'logical_evidence'
  | 'bribery_incentive'
  | 'flattery_ego'
  | 'social_intoxication'
  | 'bluff_deception'
  | 'peer_pressure'
  | 'authority_order';

export interface ChannelSensitivity {
  /** -100 (inverse/immune) to +100 (highly susceptible) */
  susceptibility: number;
  /** 0–100 threshold before action begins to break through */
  resistanceThreshold: number;
  /** 0–100 risk of anger/defiance backfire */
  backfireRisk: number;
  /** 0–100 tendency to distort/lie even when answering */
  distortionBias: number;
}

export interface PhysicalSocialProfile {
  intoxicationTolerance: number;
  disinhibitionLeakRate: number;
  confabulationRisk: number;
  composure: number;
  reputationSensitivity: number;
  socialOpenness: number;
  habits: string[];
  currentCondition: {
    sobriety: number;
    paranoia: number;
    patience: number;
    defiance: number;
    egoSatisfaction: number;
  };
}

export type DistortionMode =
  | 'none'
  | 'omission'
  | 'exaggeration'
  | 'confabulation'
  | 'deliberate_mislead';

export type CausalConsentOutcome =
  | 'accepted'
  | 'conditional'
  | 'resisted'
  | 'backfired'
  | 'walked_out'
  | 'immune_amused';

export interface PendingAftermathSeed {
  kind:
    | 'hangover_reckoning'
    | 'complaint_escalation'
    | 'rumor_ripple'
    | 'retaliation_plan'
    | 'delayed_regret_confess'
    | 'specialist_followup';
  delayMinutes: number;
  targetActorId: string;
  secondaryActorIds?: string[];
  specialistActorId?: string;
  subjectActorId?: string;
  severity: number;
  triggerSummary: string;
  effects: {
    trustDelta?: number;
    suspicionDelta?: number;
    angerDelta?: number;
    fearDelta?: number;
    respectDelta?: number;
    sobrietyRestore?: number;
    reputationCost?: number;
  };
}

export interface PendingAftermathItem extends PendingAftermathSeed {
  id: string;
  sourceEventId: string;
  actorId: string;
  createdAtTurn: number;
  createdAtMinutes: number;
  triggerAtTurn: number;
  triggerAtMinutes: number;
  triggerOnChapterAdvance?: boolean;
  resolved: boolean;
  resolvedAtTurn?: number;
  resolvedSummary?: string;
}

export interface CharacterDeepProfile {
  archetype: PsychologicalArchetype;
  archetypeLabel: string;
  traitsSummary: string;
  moralCode: string;
  communicationStyle:
    | 'guarded'
    | 'verbose'
    | 'sarcastic'
    | 'formal'
    | 'erratic'
    | 'calm_chilling';
  triggers: string[];
  comfortZones: string[];
  channelSensitivities: Record<LeverageChannel, ChannelSensitivity>;
  physicalSocial: PhysicalSocialProfile;
  resistanceState: Record<
    string,
    {
      attempts: number;
      lastTurn: number;
      lastOutcome: 'refused' | 'stalled' | 'conditional' | 'complied' | 'walked_out';
    }
  >;
  revealedTraitsForPlayer: string[];
}

export type SpecialistDomain =
  | 'criminal_psychology'
  | 'locksmith_forensics'
  | 'digital_logs'
  | 'financial_audit'
  | 'legal_counsel'
  | 'medical_toxicology'
  | 'street_informant'
  | 'custom';

export interface SpecialistExpertise {
  domain: SpecialistDomain;
  domainLabel: string;
  skillLevel: number; // 40–95 (allows realistic human fallibility)
  biasNote?: string;
  feeBudgetCost: number;
  feeReputationCost: number;
  activeUntilTurn?: number;
  reportsDelivered?: number;
}

export type EpistemicStatus =
  | 'known_truth'
  | 'heard_from'
  | 'observed'
  | 'inferred'
  | 'false_belief';

export type EpistemicTransferMode = 'ACTOR_TO_ACTOR' | 'ACTOR_TO_TEAM' | 'BROADCAST';

export interface L0GateResult {
  allowed: boolean;
  actorCapabilityOk: boolean;
  accessibilityOk: boolean;
  physicalOk: boolean;
  skillOk: boolean;
  authorityOk: boolean;
  resourceOk: boolean;
  eraOk: boolean;
  informationAccessOk: boolean;
  timeFeasibilityOk: boolean;
  reasons: string[];
  warnings: string[];
  riskModifier: number;
}

export interface L1ImmutablePersonality {
  readonly immutable: true;
  readonly calmness: number;
  readonly irritability: number;
  readonly emotionalStability: number;
  readonly boldness: number;
  readonly caution: number;
  readonly impulsivity: number;
  readonly patience: number;
  readonly empathy: number;
  readonly cooperation: number;
  readonly independence: number;
  readonly dominance: number;
  readonly honesty: number;
  readonly loyalty: number;
  readonly responsibility: number;
  readonly moralCodeStrength: number;
  readonly analytical: number;
  readonly intuition: number;
  readonly curiosity: number;
  readonly cognitiveFlexibility: number;
  readonly ambition: number;
  readonly achievementDrive: number;
  readonly selfInterest: number;
  readonly altruism: number;
  readonly resilience: number;
  readonly selfControl: number;
  readonly ambiguityTolerance: number;
  readonly formality: number;
  readonly verbosity: number;
  readonly sarcasm: number;
  readonly directness: number;
}

export interface CharacterIdentityEvolution {
  id: string;
  turn: number;
  gameTimeMinutes: number;
  traitKey: keyof Omit<L1ImmutablePersonality, 'immutable'>;
  delta: number;
  fromValue: number;
  toValue: number;
  reason: string;
  sourceEventId?: string;
}

export interface L2InterestProfile {
  currentNeeds: string[];
  atRiskAssets: string[];
  potentialGains: string[];
  decisionSwitchCost: number;
  selfVsGroupPriority: number; // 0 = pure group, 100 = pure self
  survivalInstinct: number; // 0..100
}

export interface TargetFeelingState {
  mood: MoodType;
  warmth: number;
  hostility: number;
  caution: number;
  updatedAtTurn: number;
  reason?: string;
}

export interface L3ExtendedState {
  fear: number;
  anger: number;
  calmness: number;
  hope: number;
  injury: number;
  pressureTolerance: number;
  perTargetFeelings: Record<string, TargetFeelingState>;
}

export interface RelationshipPromise {
  id: string;
  summary: string;
  madeByActorId: string;
  toActorId: string;
  turn: number;
  fulfilled: boolean;
}

export interface RelationshipLedger {
  favorsReceived: string[];
  harmsSuffered: string[];
  debtsOwed: string[];
  promisesMade: RelationshipPromise[];
  sharedMemories: string[];
  sharedInterests: string[];
  conflictingInterests: string[];
}

export interface MemoryTierEntry {
  id: string;
  turn: number;
  gameTimeMinutes: number;
  tier: 'short_term' | 'long_term' | 'personal_highlight';
  summary: string;
  actorIds?: string[];
  locationId?: string;
  emotionalImpact: number;
  weight: number;
  pinned?: boolean;
  tags?: string[];
  sourceEventId?: string;
}

export interface CharacterMemoryStore {
  shortTerm: MemoryTierEntry[];
  longTerm: MemoryTierEntry[];
  personalHighlights: MemoryTierEntry[];
  archivedHighlights?: MemoryTierEntry[];
}

export interface ActorQuestionItem {
  id: string;
  targetActorId?: string;
  question: string;
  reason: 'contradiction' | 'epistemic_gap' | 'suspicion' | 'need' | 'goal_blocker' | 'decision_prereq' | 'risk_outcome';
  sourceFactId?: string;
  linkedGoal?: string;
  priority: number;
  createdAtTurn: number;
  askedAtTurn?: number;
  answered?: boolean;
}

export interface CharacterReactionProposal {
  actorId: string;
  stance: 'cooperate' | 'conditional' | 'deflect' | 'refuse' | 'counter_question' | 'escalate';
  tone?: InterrogationTone;
  trustDelta?: number;
  suspicionDelta?: number;
  stressDelta?: number;
  angerDelta?: number;
  willingToShareSecret?: boolean;
  willingToSacrifice?: boolean;
  internalReasoning: string;
  spokenHint?: string;
  questionToAsk?: string;
  directObservations?: string[];
  inferences?: string[];
  unknowns?: string[];
  withheldReason?: string;
  source: 'llm' | 'local';
}

export interface WorldHighlightEntry {
  id: string;
  turn: number;
  gameTimeMinutes: number;
  chapter: number;
  category: 'clue' | 'conflict' | 'betrayal' | 'milestone' | 'social' | 'world';
  summary: string;
  participantActorIds: string[];
  locationId?: string;
  visibility: VisibilityScope;
}

export interface CharacterCognitiveProfile {
  version: number;
  l1Personality: L1ImmutablePersonality;
  l2Interests: L2InterestProfile;
  l3State: L3ExtendedState;
  memoryStore: CharacterMemoryStore;
  activeGoals: string[];
  openQuestions: ActorQuestionItem[];
  lastUpdatedTurn: number;
}

export interface ActorState {
  id: string;
  name: string;
  roleTitle: string;
  factionId: string;
  kind: 'player' | 'ai_opponent' | 'npc' | 'hidden_npc';
  locationId: string;
  backstory: string;
  memory?: Array<{
    turn: number;
    summary: string;
    actorId?: string;
  }>;
  priorLocationId?: string;
  active: boolean;
  isHidden?: boolean;
  discoveredByPlayer?: boolean;
  discoveredAtTurn?: number;
  hiddenType?: HiddenNpcType;
  activationTrigger?: {
    chapter?: number;
    clueId?: string;
    taskId?: string;
    metActorId?: string;
    minTurn?: number;
    conditionLabel: string;
  };
  activatedAtTurn?: number;
  physicalPresenceStatus?: 'on_site' | 'off_site' | 'unknown';
  availabilityStatus?: 'in_person' | 'phone_only' | 'unavailable';
  lastLocationChangeEventId?: string;
  lastLocationChangeTime?: number;
  mood: MoodType;
  moodTargets: Record<string, MoodType>;
  stress: number;
  fatigue: number;
  readiness: number;
  personality: PersonalityTraits;
  motivation: MotivationProfile;
  decisionModel: DecisionModel;
  stateHistory: Array<{
    turn: number;
    field: string;
    delta: string;
    cause: string;
    source: string;
  }>;
  statements?: Array<{
    turn: number;
    text: string;
    mood: MoodType;
    tone: InterrogationTone;
    isContradiction?: boolean;
    reliabilityPercent?: number;
    distortionMode?: DistortionMode;
  }>;
  deepProfile?: CharacterDeepProfile;
  cognitive?: CharacterCognitiveProfile;
  identityEvolution?: CharacterIdentityEvolution[];
  isDynamicallySpawned?: boolean;
  expertise?: SpecialistExpertise;
  hiddenAgenda?: string;
}

export interface RelationshipRecord {
  fromId: string;
  toId: string;
  trust: number;
  suspicion: number;
  loyalty: number;
  respect: number;
  fear: number;
  anger: number;
  affinity: number;
  resentment: number;
  gratitude?: number;
  attachment?: number;
  dependence?: number;
  protectiveness?: number;
  rivalry?: number;
  jealousy?: number;
  obligation?: number;
  ledger?: RelationshipLedger;
  historyNotes: string[];
}

export interface KnowledgeRecord {
  id: string;
  title: string;
  content: string;
  type: KnowledgeType;
  source: string;
  reliability: number;
  ownerIds: string[];
  allowedRecipients: string[];
  discoveredBy: string[];
  discoveryTime?: number;
  locationId?: string;
  expiresAtTurn?: number;
  sharingCondition?: string;
  linkedCanonTruthId?: string;
  isTrue: boolean;
  distortionMode?: DistortionMode;
}

export interface BeliefRevisionEntry {
  turn: number;
  gameTimeMinutes: number;
  previousStance: BeliefStance;
  nextStance: BeliefStance;
  previousConfidence: number;
  nextConfidence: number;
  reason: string;
  sourceLabel?: string;
}

export interface BeliefRecord {
  actorId: string;
  factId: string;
  stance: BeliefStance;
  confidence: number;
  note: string;
  epistemicStatus?: EpistemicStatus;
  sourceActorId?: string;
  sourceLabel?: string;
  channel?: string;
  reliability?: number;
  receivedAtTurn?: number;
  receivedAtMinutes?: number;
  revisionHistory?: BeliefRevisionEntry[];
}

export interface EvidenceRecord {
  id: string;
  title: string;
  summary: string;
  kind: EvidenceKind;
  credibility: number;
  locationId: string;
  linkedKnowledgeId?: string;
  discoveredBy: string[];
  verified: boolean;
  contradictsId?: string;
}

export interface TaskDependency {
  taskIds: string[];
  mode: DependencyMode;
  requiredClueIds?: string[];
  minTurn?: number;
  conditionNote?: string;
}

export interface TaskSuccessCriteria {
  requiredEvidenceIds?: string[];
  requiredKnowledgeIds?: string[];
  minEvidenceQuality?: number;
  requiredCompletedProcessIds?: string[];
  requireTestimonyFromActorIds?: string[];
  testimonyKeywords?: string[];
  requireApproval?: boolean;
  requiredApprovalActorIds?: string[];
  allowSimpleCompletion?: boolean;
}

export interface TaskDef {
  id: string;
  title: string;
  description: string;
  type: TaskType;
  ownerFactionId: string;
  assignedActorId?: string;
  priority: 'critical' | 'high' | 'normal' | 'low';
  status: TaskStatus;
  dependencies: TaskDependency;
  requiredResources: Record<string, number>;
  durationMinutes: number;
  deadlineMinutes?: number;
  progress: number;
  successCondition: string;
  failureCondition: string;
  visibility: VisibilityScope;
  rewards: {
    knowledgeIds?: string[];
    evidenceIds?: string[];
    resourceDeltas?: Record<string, number>;
    unlockChapter?: number;
  };
  nextTaskIds: string[];
  isDynamic?: boolean;
  createdAtTurn?: number;
  operationProfile?: OperationProfile;
  taskDeadlineGameMinute?: number;
  successCriteria?: TaskSuccessCriteria;
  reservedResourceAmounts?: Record<string, number>;
}

export interface ChapterDef {
  number: number;
  title: string;
  summary: string;
  startTurn: number;
  toneOverrides?: Partial<Record<StoryTone, string>>;
}

export interface FactionDef {
  id: string;
  name: string;
  goal: string;
  hiddenGoal: string;
  colorHint: string;
  memberActorIds: string[];
  playerActorId: string;
  controller?: 'human' | 'ai';
  aiPersona?: 'cautious' | 'balanced' | 'aggressive' | 'opportunistic';
}

export interface AdvisorProfile {
  id: string;
  actorId: string;
  factionId: string;
  name: string;
  relationLabel: string;
  kind: 'near' | 'remote';
  channel: string;
  responseDelayMinutes: number;
  trustLevel: number;
  reliability: number;
  loyalty: number;
  adviceStyle: string;
  knowledgeScopeIds: string[];
  hiddenAgenda?: string;
  available: boolean;
  messages: AdvisorMessage[];
}

export interface AdvisorMessage {
  id: string;
  sender: 'player' | 'advisor';
  text: string;
  turn: number;
  gameTimeMinutes: number;
  delayed?: boolean;
  providerUsed?: string;
  linkedTrajectoryIssue?: string;
}

export interface HintRule {
  id: string;
  level: HintLevel;
  channel: HintChannel;
  taskId?: string;
  text: string;
  toneVariants: Record<StoryTone, string>;
  requiredKnownFactId?: string;
  sourceActorId?: string;
  triggered: boolean;
  cooldownTurns: number;
}

export interface HintHistoryEntry {
  id: string;
  ruleId?: string;
  level: HintLevel;
  channel: HintChannel;
  text: string;
  turn: number;
  gameTimeMinutes: number;
  reason: string;
  sourceName: string;
}

export interface DomainRuleConfig {
  enabledPacks: RulePackName[];
  maxManpowerRatio: number;
  approvalThresholdAmount: number;
  maxConcurrentTasksPerFaction: number;
  commandSpanPerLeader: number;
  fatiguePenaltyThreshold: number;
  stressRiskThreshold: number;
  minBudgetReserve: number;
  stealthDetectionBase: number;
  maintenanceIntervalTurns: number;
}

export interface CanonFact {
  id: string;
  category: 'culprit' | 'motive' | 'timeline' | 'present_actors' | 'real_evidence' | 'false_lead' | 'secret_link';
  title: string;
  truth: string;
  revealedToGM: boolean;
}

export type TruthNodeCategory =
  | 'culprit'
  | 'method'
  | 'motive'
  | 'timeline'
  | 'accomplice'
  | 'tool'
  | 'alibi';

export type TruthDiscoveryChannel =
  | 'physical_evidence'
  | 'digital_log'
  | 'witness_testimony'
  | 'interrogation_slip'
  | 'specialist_report'
  | 'social_extraction'
  | 'rival_leak';

export interface CanonTruthNode {
  id: string;
  statement: string;
  category: TruthNodeCategory;
  requiredWeightToProve: number;
  discoverableBy: TruthDiscoveryChannel[];
  sourceCanonId?: string;
  keywords?: string[];
}

export interface TruthGraphEdge {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  relation: 'supports' | 'contradicts' | 'explains' | 'corroborates';
}

export interface ProvenClaimLink {
  truthNodeId: string;
  sourceKind: 'evidence' | 'statement' | 'knowledge' | 'specialist_report';
  sourceId: string;
  sourceLabel: string;
  channel: TruthDiscoveryChannel;
  reliabilityPercent: number;
  discoveredAtTurn: number;
  discoveredVia: string;
}

export type ResolutionPathStyle =
  | 'technical'
  | 'psychological'
  | 'social_informal'
  | 'rival_deal'
  | 'hybrid';

export interface HypothesisEvaluation {
  verdict: 'proven_clean' | 'proven_contested' | 'insufficient' | 'weak_unreliable';
  totalProofScore: number;
  requiredTotalScore: number;
  corroboratedNodeCount: number;
  totalCoreNodes: number;
  provenLinks: ProvenClaimLink[];
  weakClaimsCount: number;
  channelDiversity: TruthDiscoveryChannel[];
  resolutionStyle: ResolutionPathStyle;
  resolutionStyleLabel: string;
  ethicsPenalty: number;
  reasoning: string;
  endingKindSuggestion: 'victory' | 'partial' | 'failure' | 'twist';
}

export type AbilityKey = 'STR' | 'DEX' | 'CON' | 'INT' | 'WIS' | 'CHA';

export type RpgAbilityScores = Record<AbilityKey, number>;

export interface RpgRaceDef {
  id: string;
  label: string;
  tagline: string;
  bonuses: Partial<RpgAbilityScores>;
  traits: string[];
}

export interface RpgClassDef {
  id: string;
  label: string;
  tagline: string;
  primaryAbility: AbilityKey;
  startingBonuses: string[];
  recommendedBase: RpgAbilityScores;
}

export interface ScenarioCharacterCreationConfig {
  enabled: boolean;
  defaultName: string;
  pointBuyBudget: number;
  baseScoreMin: number;
  baseScoreMax: number;
  races: RpgRaceDef[];
  classes: RpgClassDef[];
}

export interface PlayerCharacterProfile {
  customName: string;
  raceId: string;
  raceLabel: string;
  classId: string;
  classLabel: string;
  baseStats: RpgAbilityScores;
  raceBonuses: Partial<RpgAbilityScores>;
  finalStats: RpgAbilityScores;
  modifiers: Record<AbilityKey, number>;
  traits: string[];
}

export interface GroundedNarratorPacket {
  factsAllowed: string[];
  forbiddenSpoilers: string[];
  causalReasoning: string;
  reliabilityTags: string[];
  moodDeltas: Array<{ actorName: string; mood: MoodType; stress: number }>;
  storyYear: number;
  currentLocation: string;
  proofSummary?: string;
}

export interface EndingDef {
  id: string;
  title: string;
  kind: 'victory' | 'partial' | 'failure' | 'twist';
  conditionDescription: string;
  epilogueByTone: Record<StoryTone, string>;
  winningFactionId?: string;
}

export interface ScheduledEvent {
  id: string;
  title: string;
  triggerAtMinutes: number;
  chapter?: number;
  descriptionByTone: Record<StoryTone, string>;
  effectResourceDeltas?: Record<string, number>;
  activateHiddenActorId?: string;
  revealKnowledgeId?: string;
  visibility: VisibilityScope;
  executed: boolean;
}

export interface LivingSpec {
  tags: { id: string; words: string[] }[];
  groups: { id: string; name: string; values: Record<string, number>; members: string[] }[];
}

export interface ScenarioBlueprint {
  living?: Partial<LivingSpec>;
  id: string;
  version: string;
  title: string;
  subtitle: string;
  category: ScenarioCategory;
  genreLabel?: string;
  difficulty: 'easy' | 'normal' | 'hard';
  defaultTone: StoryTone;
  storyYear: number;
  eraLabel: string;
  setting: string;
  introByTone: Record<StoryTone, string>;
  canon: CanonFact[];
  locations: LocationDef[];
  organizations: OrganizationDef[];
  worldObjects: WorldObjectDef[];
  factions: FactionDef[];
  actors: ActorState[];
  relationships: RelationshipRecord[];
  resources: ResourceDef[];
  knowledge: KnowledgeRecord[];
  beliefs: BeliefRecord[];
  evidence: EvidenceRecord[];
  tasks: TaskDef[];
  chapters: ChapterDef[];
  advisors: AdvisorProfile[];
  hintRules: HintRule[];
  scheduledEvents: ScheduledEvent[];
  domainRules: DomainRuleConfig;
  hintConfig: {
    cooldownTurns: number;
    maxHints: number;
    defaultIntensity: HintLevel;
  };
  endings: EndingDef[];
  registries?: CaseRegistries;
  truthNodes?: CanonTruthNode[];
  truthEdges?: TruthGraphEdge[];
  characterCreation?: ScenarioCharacterCreationConfig;
  totalTimeMinutes: number;
  quickActions: Array<{
    label: string;
    command: string;
    intent: ActionIntent;
    visibility: VisibilityScope;
  }>;
}

export type ProbabilityDomain =
  | 'persuasion'
  | 'deception'
  | 'insight'
  | 'investigation'
  | 'stealth'
  | 'force'
  | 'lore_tech'
  | 'endurance'
  | 'coordination';

export type ProbabilityOutcomeBand =
  | 'clean_success'
  | 'partial_with_cost'
  | 'blocked_or_backfire';

export interface ProbabilityFactor {
  label: string;
  delta: number;
  source:
    | 'ability'
    | 'personality'
    | 'relationship'
    | 'state'
    | 'evidence'
    | 'environment'
    | 'era';
}

export interface ProbabilityAssessment {
  domain: ProbabilityDomain;
  domainLabel: string;
  score: number;
  band: ProbabilityOutcomeBand;
  factors: ProbabilityFactor[];
  summary: string;
}

export interface CriticViolation {
  code: string;
  severity: 'warn' | 'block';
  message: string;
}

export interface CriticAuditResult {
  ok: boolean;
  violations: CriticViolation[];
  sanitizedText: string;
}

export interface NpcGossipEvent {
  id: string;
  turn: number;
  fromActorId: string;
  toActorId: string;
  factId?: string;
  mode: 'share' | 'distort' | 'warn' | 'collude';
  visibility: VisibilityScope;
  summary: string;
}

export interface PacingDirectorState {
  stalledTurns: number;
  lastProgressTurn: number;
  lastInterventionTurn: number;
  interventionCount: number;
  blockedEdgesDetected: string[];
  openedAlternatePaths: string[];
}

export interface ResolutionStep {
  step: number;
  label: string;
  status: 'pass' | 'warn' | 'fail' | 'info';
  detail: string;
}

export interface ResolvedStepEffect {
  stepId: string;
  order: number;
  actorId: string;
  targetId?: string;
  targetLocationId?: string;
  actionKind: string;
  stepIntent?: ActionIntent;
  tone: InterrogationTone;
  resultStatus: ActionResultStatus;
  actualEffects: string[];
  visibility: VisibilityScope;
  knowledgeTransferredIds: string[];
  evidenceUnlockedIds: string[];
  isHostile?: boolean;
  isSupportive?: boolean;
}

export interface GameEvent {
  id: string;
  sessionId: string;
  turn: number;
  gameTimeMinutes: number;
  realTimestamp: string;
  actorId: string;
  actorName: string;
  factionId: string;
  targetId?: string;
  targetLocationId?: string;
  eventType:
    | 'ACTION'
    | 'OPPONENT_ACTION'
    | 'NPC_ACTION'
    | 'DELAYED_ACTION'
    | 'COMMAND_COMPLETED'
    | 'DIRECTIVE_UPDATE'
    | 'SCHEDULED_EVENT'
    | 'TASK_UPDATE'
    | 'CHAPTER_CHANGE'
    | 'HIDDEN_ACTOR_ACTIVATED'
    | 'KNOWLEDGE_TRANSFER'
    | 'RESOURCE_MAINTENANCE'
    | 'BETRAYAL'
    | 'HINT'
    | 'AFTERMATH_EVENT'
    | 'ENDING';
  intent?: ActionIntent;
  rawCommand?: string;
  linkedDirectiveId?: string;
  resultStatus: ActionResultStatus;
  domainDecision?: DomainDecision;
  probability?: ProbabilityAssessment;
  narrativeText: string;
  toneAtCreation: StoryTone;
  visibility: VisibilityScope;
  allowedFactionIds: string[];
  allowedActorIds: string[];
  resourceChanges: Array<{ resourceId: string; delta: number; label: string }>;
  estimatedDurationMinutes?: number;
  actualTimeDeltaMinutes?: number;
  estimatedResourceCosts?: Array<{ resourceId: string; amount: number; label: string }>;
  actualResourceChanges?: Array<{ resourceId: string; delta: number; label: string }>;
  maintenanceResourceChanges?: Array<{
    resourceId: string;
    delta: number;
    label: string;
    kind: 'maintenance' | 'gain';
  }>;
  knowledgeUnlockedIds: string[];
  evidenceUnlockedIds: string[];
  observableEffect?: string;
  triggeredEventIds: string[];
  consequences: string[];
  resolutionSteps: ResolutionStep[];
  resolvedStepEffects?: ResolvedStepEffect[];
  aiProviderUsed?: string;
  snapshotState?: CompactWorldSnapshot;
  executionStatus?: ExecutionStatus;
  taskStatus?: TaskStatus;
  evidenceQuality?: number;
  confidence?: number;
  targetTaskId?: string;
  processId?: string;
  decisionTrace?: TurnDecisionTrace;
  initiator?: EventInitiator;
  triggerCommandId?: string;
  involvedActorIds?: string[];
  deliveredToActorIds?: string[];
  knowledgeSourceIds?: string[];
  stateDeltas?: EventStateDelta[];
  structuredNpcResponse?: StructuredNpcResponse;
}

export interface CompactWorldSnapshot {
  turn: number;
  gameTimeMinutes: number;
  chapter: number;
  resourceBalances: Record<string, number>;
  taskStatuses: Record<string, TaskStatus>;
  actorLocations: Record<string, string>;
  actorMoods: Record<string, MoodType>;
  activeHiddenActorIds: string[];
  discoveredKnowledgeCount: Record<string, number>;
}

export interface DelayedActionItem {
  id: string;
  command: string;
  actorId: string;
  targetId?: string;
  targetLocationId?: string;
  intent: ActionIntent;
  visibility: VisibilityScope;
  executeAtMinutes: number;
  description: string;
  requestedManpower?: number;
}

export interface ParsedActionIntent {
  intent: ActionIntent;
  targetActorId?: string;
  targetLocationId?: string;
  requestedManpower?: number;
  visibilityHint?: VisibilityScope;
  confidence: number;
  source: 'rule_engine' | 'ai_parser';
  reasoning?: string;
  ambiguousActorTokens?: Array<{ token: string; candidateIds: string[] }>;
}

export interface OpponentRuntimeState {
  factionId: string;
  actorId: string;
  persona: 'cautious' | 'balanced' | 'aggressive' | 'opportunistic';
  lastActionTurn: number;
  lastGoalSummary: string;
  lastActionSummary?: string;
  mistakesMade: number;
  tasksCreated: number;
  negotiationsAttempted: number;
  lastDecisionSource?: 'llm' | 'local_fallback' | 'local_fast';
  lastLlmTurn?: number;
}

export interface TrajectoryReport {
  health: 'on_track' | 'drifting' | 'warning' | 'critical';
  issues: Array<{
    code:
      | 'repeated_failure'
      | 'unsupported_hypothesis'
      | 'neglected_main_task'
      | 'excessive_resource_drain'
      | 'missed_clue'
      | 'deadline_pressure'
      | 'dead_end_risk';
    severity: 'low' | 'medium' | 'high';
    message: string;
  }>;
  suggestedAction: string;
  recentFailureStreak: number;
  resourceBurnPercent: number;
}

export interface GameSession {
  living?: { spec: LivingSpec; heard: Record<string, Record<string, number>>; reacted: string[] };
  id: string;
  scenarioId: string;
  scenarioTitle: string;
  storyYear: number;
  eraLabel: string;
  tone: StoryTone;
  status: 'active' | 'paused' | 'ended';
  activeFactionId: string;
  activeActorId: string;
  turn: number;
  chapter: number;
  gameTimeMinutes: number;
  totalTimeMinutes: number;
  scenarioStartClock?: string;
  currentClockTime?: string;
  startedAtIso: string;
  lastSavedAtIso: string;
  locationCapacityStates?: Record<string, LocationCapacityState>;
  operationAssignments?: OperationAssignment[];
  activeProcesses?: ProcessRuntime[];
  locations: LocationDef[];
  organizations: OrganizationDef[];
  worldObjects: WorldObjectDef[];
  factions: FactionDef[];
  actors: ActorState[];
  relationships: RelationshipRecord[];
  resources: ResourceDef[];
  resourceLedger: ResourceLedgerEntry[];
  knowledge: KnowledgeRecord[];
  beliefs: BeliefRecord[];
  evidence: EvidenceRecord[];
  tasks: TaskDef[];
  chapters: ChapterDef[];
  advisors: AdvisorProfile[];
  hintRules: HintRule[];
  hintHistory: HintHistoryEntry[];
  lastHintTurn: number;
  scheduledEvents: ScheduledEvent[];
  delayedActions: DelayedActionItem[];
  commandHistory: CommandExecutionRecord[];
  directives?: DirectiveItem[];
  directiveSeq?: number;
  registries?: CaseRegistries;
  pendingAftermathSeeds?: Array<
    PendingAftermathSeed & { sourceEventId?: string; createdAtTurn: number }
  >;
  pendingAftermaths?: PendingAftermathItem[];
  summaryLog: CaseSummaryEntry[];
  domainRules: DomainRuleConfig;
  hintConfig: ScenarioBlueprint['hintConfig'];
  canon: CanonFact[];
  truthNodes?: CanonTruthNode[];
  truthEdges?: TruthGraphEdge[];
  provenClaimLinks?: ProvenClaimLink[];
  lastHypothesisEvaluation?: HypothesisEvaluation;
  resolutionStyle?: ResolutionPathStyle;
  playerCharacterProfile?: PlayerCharacterProfile;
  gossipLog?: NpcGossipEvent[];
  knowledgeTransfers?: KnowledgeTransferRecord[];
  pacingState?: PacingDirectorState;
  worldHighlights?: WorldHighlightEntry[];
  processedCognitiveEventIds?: string[];
  endings: EndingDef[];
  activeEndingId?: string;
  stateVersion?: number;
  lastStateChangeEventId?: string;
  lastStateChangeAt?: string;
  eventLog: GameEvent[];
  readOnlyHistory?: GameEvent[];
  aiDecisionLog: Array<{
    id: string;
    turn: number;
    role: AIRole;
    provider: string;
    tone: StoryTone;
    summary: string;
    estimatedTokens: number;
    timestamp: string;
  }>;
  failedActionStreak: number;
  consecutiveSameIntent: number;
  lastIntent?: ActionIntent;
  gameMode?: 'single_player' | 'hot_seat_debug';
  opponentStates?: OpponentRuntimeState[];
  npcLastActionTurn?: Record<string, number>;
  quickActions: ScenarioBlueprint['quickActions'];
}

export interface ValidationIssue {
  code: string;
  check: string;
  severity: 'pass' | 'warn' | 'fail';
  message: string;
}

export interface ValidationReport {
  scenarioId: string;
  scenarioTitle: string;
  valid: boolean;
  score: number;
  issues: ValidationIssue[];
  checkedAt: string;
}

export interface SimulationBotResult {
  botArchetype: 'cautious' | 'balanced' | 'aggressive';
  botLabel: string;
  turnsTaken: number;
  tasksCompleted: number;
  totalTasks: number;
  cluesFound: number;
  hintsUsed: number;
  resourcesRemainingPercent: number;
  blockedActions: number;
  opponentTurnsTaken: number;
  delayedActionsExecuted: number;
  endingKind: 'victory' | 'partial' | 'failure' | 'twist';
  endingTitle: string;
  bottleneckTask?: string;
  fairnessNote: string;
  actionTrace: string[];
  roomsExplored?: number;
  blindMode?: boolean;
  deadEndCount?: number;
  zeroLeakVerified?: boolean;
}

export interface SimulationReport {
  scenarioId: string;
  runs: SimulationBotResult[];
  solvable: boolean;
  blindWinsCount?: number;
  maxTurnsBudget?: number;
  zeroLeakVerified?: boolean;
  fairnessScore?: number;
  bottleneckReason?: string;
  averageTurns: number;
  resourceBalanceScore: number;
  hintQualityScore: number;
  summary: string;
  ranAt: string;
}

export interface SaveSlotRecord {
  id: string;
  name: string;
  scenarioTitle: string;
  tone: StoryTone;
  turn: number;
  chapter: number;
  savedAtIso: string;
  session: GameSession;
}
