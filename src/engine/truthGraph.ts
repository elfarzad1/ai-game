import { buildForbiddenSpoilerTerms } from './commandDecomposer';
import { clampMetric } from './actors';
import type {
  ActorState,
  CanonFact,
  CanonTruthNode,
  GameEvent,
  GameSession,
  GroundedNarratorPacket,
  HypothesisEvaluation,
  ProvenClaimLink,
  ResolutionPathStyle,
  ScenarioBlueprint,
  TruthDiscoveryChannel,
  TruthGraphEdge,
  TruthNodeCategory,
} from './types';

export const RESOLUTION_STYLE_LABELS: Record<ResolutionPathStyle, string> = {
  technical: 'مسیر فنی و مستند (شواهد و لاگ‌ها)',
  psychological: 'مسیر روانی-متخصصانه (بازجویی و تحلیل رفتار)',
  social_informal: 'مسیر اجتماعی و غیررسمی (منابع و راستی‌آزمایی پیامدها)',
  rival_deal: 'مسیر معامله و فشار بیرونی (کانال رقیب / نهاد بالادستی)',
  hybrid: 'مسیر ترکیبی چندشاخه‌ای',
};

export const DISCOVERY_CHANNEL_LABELS: Record<TruthDiscoveryChannel, string> = {
  physical_evidence: 'مدرک فیزیکی',
  digital_log: 'لاگ دیجیتال',
  witness_testimony: 'شهادت مطلع',
  interrogation_slip: 'لغزش در بازجویی',
  specialist_report: 'گزارش متخصص',
  social_extraction: 'استخراج غیررسمی',
  rival_leak: 'نشت یا معامله رقیب',
};

const ALL_DISCOVERY_CHANNELS: TruthDiscoveryChannel[] = [
  'physical_evidence',
  'digital_log',
  'witness_testimony',
  'interrogation_slip',
  'specialist_report',
  'social_extraction',
  'rival_leak',
];

const PERSIAN_STOPWORDS = new Set([
  'و', 'در', 'به', 'از', 'که', 'با', 'برای', 'این', 'آن', 'است', 'شد', 'شده',
  'بود', 'می', 'را', 'تا', 'یا', 'اما', 'یک', 'دو', 'سه', 'هم', 'روی', 'داخل',
  'فقط', 'روی', 'زیر', 'بین', 'پیش', 'پس', 'دارد', 'دارند', 'کرده', 'انجام',
  'هویت', 'عامل', 'اصلی', 'پنهان', 'زمان', 'دقیق', 'رخداد', 'سرنخ', 'انحرافی',
]);

function normText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[ي]/g, 'ی')
    .replace(/[ك]/g, 'ک')
    .replace(/[آأإ]/g, 'ا')
    .replace(/[\u200c]/g, ' ')
    .replace(/[.,،؛:!?()«»"']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractKeywords(text: string): string[] {
  const tokens = normText(text).split(' ');
  const out = new Set<string>();
  for (const tok of tokens) {
    if (tok.length >= 3 && !PERSIAN_STOPWORDS.has(tok)) {
      out.add(tok);
    }
  }
  return Array.from(out).slice(0, 12);
}

function mapCanonCategory(cat: CanonFact['category']): TruthNodeCategory {
  if (cat === 'culprit') return 'culprit';
  if (cat === 'motive') return 'motive';
  if (cat === 'timeline') return 'timeline';
  if (cat === 'real_evidence') return 'method';
  if (cat === 'secret_link') return 'accomplice';
  if (cat === 'present_actors') return 'alibi';
  return 'tool';
}

function requiredWeightForCategory(cat: TruthNodeCategory): number {
  switch (cat) {
    case 'culprit':
      return 85;
    case 'method':
    case 'timeline':
    case 'accomplice':
      return 70;
    case 'motive':
    case 'tool':
    case 'alibi':
    default:
      return 60;
  }
}

function defaultKeywordsForCategory(cat: TruthNodeCategory): string[] {
  switch (cat) {
    case 'culprit':
      return ['معاون', 'کلید', 'یدکی', 'جابجا', 'قرارداد', 'جعلی', 'میزبان', 'ویکتور', 'مرسر'];
    case 'method':
      return ['قفل', 'مهر', 'روغن', 'لولا', 'برنجی', 'جعبه', 'کلید', 'ابزار'];
    case 'timeline':
      return ['۲۳:۴۰', '23:40', 'وقفه', '۱۵', 'دوربین', 'بازنشانی', 'ساعت', 'لاگ'];
    case 'motive':
      return ['بدهی', 'پیمانکاری', 'برادر', 'سندیکا', 'فشار', 'مالی', 'پول', 'سود'];
    case 'accomplice':
      return ['همدست', 'رابط', 'سندیکا', 'شاهد', 'شبکه', 'بندر', 'اسکله'];
    case 'alibi':
      return ['حاضر', 'غایب', 'نگهبان', 'شیفت', 'شاهد'];
    default:
      return [];
  }
}

/**
 * Converts existing scenario `canon` into a compact, structured Truth Graph
 * without adding scripted plotlines or bloating scenario size.
 */
export function buildTruthGraphFromCanon(canon: CanonFact[]): {
  nodes: CanonTruthNode[];
  edges: TruthGraphEdge[];
} {
  const realFacts = canon.filter((c) => c.category !== 'false_lead');
  const nodes: CanonTruthNode[] = realFacts.map((fact) => {
    const category = mapCanonCategory(fact.category);
    const extracted = extractKeywords(`${fact.title} ${fact.truth}`);
    const extras = defaultKeywordsForCategory(category);
    return {
      id: `tn_${fact.id}`,
      statement: fact.truth,
      category,
      requiredWeightToProve: requiredWeightForCategory(category),
      discoverableBy: [...ALL_DISCOVERY_CHANNELS],
      sourceCanonId: fact.id,
      keywords: Array.from(new Set([...extracted, ...extras])),
    };
  });

  const edges: TruthGraphEdge[] = [];
  const culpritNode = nodes.find((n) => n.category === 'culprit') ?? nodes[0];
  if (culpritNode) {
    for (const node of nodes) {
      if (node.id === culpritNode.id) continue;
      const relation: TruthGraphEdge['relation'] =
        node.category === 'motive'
          ? 'explains'
          : node.category === 'timeline'
            ? 'corroborates'
            : 'supports';
      edges.push({
        id: `te_${node.id}_to_${culpritNode.id}`,
        fromNodeId: node.id,
        toNodeId: culpritNode.id,
        relation,
      });
    }
  }

  return { nodes, edges };
}

export function ensureSessionTruthGraph(session: GameSession): void {
  if (!session.truthNodes || session.truthNodes.length === 0) {
    const built = buildTruthGraphFromCanon(session.canon);
    session.truthNodes = built.nodes;
    session.truthEdges = built.edges;
  } else if (!session.truthEdges) {
    session.truthEdges = [];
  }
}

export function validateTruthGraphCoherence(scenario: ScenarioBlueprint): {
  severity: 'pass' | 'warn' | 'fail';
  nodeCount: number;
  edgeCount: number;
  message: string;
} {
  const graph =
    scenario.truthNodes && scenario.truthNodes.length > 0
      ? { nodes: scenario.truthNodes, edges: scenario.truthEdges ?? [] }
      : buildTruthGraphFromCanon(scenario.canon);

  if (graph.nodes.length === 0) {
    return {
      severity: 'fail',
      nodeCount: 0,
      edgeCount: 0,
      message: 'گراف حقیقت سناریو خالی است؛ حداقل یک گره اصلی (culprit/method/timeline) لازم است.',
    };
  }

  const nodeIds = new Set(graph.nodes.map((n) => n.id));
  const brokenEdge = graph.edges.find(
    (e) => !nodeIds.has(e.fromNodeId) || !nodeIds.has(e.toNodeId)
  );
  if (brokenEdge) {
    return {
      severity: 'fail',
      nodeCount: graph.nodes.length,
      edgeCount: graph.edges.length,
      message: `یال گراف حقیقت به گره ناموجود ارجاع دارد (${brokenEdge.id}).`,
    };
  }

  const hasCulpritOrCore = graph.nodes.some(
    (n) => n.category === 'culprit' || n.category === 'method' || n.category === 'timeline'
  );
  const validWeight = graph.nodes.every(
    (n) =>
      Number.isFinite(n.requiredWeightToProve) &&
      n.requiredWeightToProve >= 30 &&
      n.requiredWeightToProve <= 150 &&
      n.discoverableBy.length >= 2
  );

  if (!hasCulpritOrCore || !validWeight) {
    return {
      severity: 'warn',
      nodeCount: graph.nodes.length,
      edgeCount: graph.edges.length,
      message: 'گراف حقیقت ساخته شد اما توصیه می‌شود وزن اثبات و حداقل ۲ مسیر کشف برای هر گره تنظیم شود.',
    };
  }

  return {
    severity: 'pass',
    nodeCount: graph.nodes.length,
    edgeCount: graph.edges.length,
    message: `گراف حقیقت منسجم است (${graph.nodes.length} گره، ${graph.edges.length} یال و مسیرهای کشف چندگانه).`,
  };
}

function matchNodesForText(nodes: CanonTruthNode[], text: string): CanonTruthNode[] {
  const nText = normText(text);
  const scored: Array<{ node: CanonTruthNode; score: number }> = [];
  for (const node of nodes) {
    const kws = node.keywords ?? extractKeywords(node.statement);
    let score = 0;
    for (const kw of kws) {
      if (kw.length >= 2 && nText.includes(normText(kw))) score += 1;
    }
    if (score > 0) scored.push({ node, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 2).map((s) => s.node);
}

/**
 * Gathers ALL legitimate proof links currently available to `factionId`
 * from physical/digital evidence, knowledge records, specialist reports,
 * NPC statements, interrogation slips, and rival deals.
 */
export function collectProvenClaimLinks(
  session: GameSession,
  factionId: string
): ProvenClaimLink[] {
  ensureSessionTruthGraph(session);
  const nodes = session.truthNodes ?? [];
  if (nodes.length === 0) return [];
  const primaryNode = nodes.find((n) => n.category === 'culprit') ?? nodes[0];
  const links: ProvenClaimLink[] = [];

  // 1. Real discovered evidence (false_lead never counts as positive proof!)
  for (const ev of session.evidence) {
    if (!ev.discoveredBy.includes(factionId)) continue;
    if (ev.kind === 'false_lead') continue;
    const raw = `${ev.title} ${ev.summary}`;
    const isDigital = /دوربین|لاگ|ترمینال|کش|سرور|دیجیتال|ساعت/.test(normText(raw));
    const channel: TruthDiscoveryChannel = isDigital ? 'digital_log' : 'physical_evidence';
    const reliability = clampMetric(ev.credibility ?? 85);
    const matched = matchNodesForText(nodes, raw);
    const targets = matched.length > 0 ? matched : [primaryNode];
    for (const node of targets) {
      links.push({
        truthNodeId: node.id,
        sourceKind: 'evidence',
        sourceId: ev.id,
        sourceLabel: ev.title,
        channel,
        reliabilityPercent: reliability,
        discoveredAtTurn: session.turn,
        discoveredVia: `${DISCOVERY_CHANNEL_LABELS[channel]}: «${ev.title}»`,
      });
    }
  }

  // 2. Discovered non-public, non-misinformation knowledge
  for (const kn of session.knowledge) {
    if (!kn.discoveredBy.includes(factionId)) continue;
    if (kn.type === 'PUBLIC' || kn.type === 'MISINFORMATION') continue;
    const raw = `${kn.title} ${kn.content} ${kn.source}`;
    const nRaw = normText(raw);
    const channel: TruthDiscoveryChannel = /سندیکا|رقیب|معامله|مارکوس|مصالحه|مقام|بازرس ارشد/.test(nRaw)
      ? 'rival_leak'
      : /ساقی|بار|مستی|شایعه|خیابان|اسکله/.test(nRaw)
        ? 'social_extraction'
        : 'witness_testimony';
    const reliability = clampMetric(kn.reliability ?? 75);
    const matched = matchNodesForText(nodes, raw);
    const targets = matched.length > 0 ? matched : [primaryNode];
    for (const node of targets) {
      links.push({
        truthNodeId: node.id,
        sourceKind: 'knowledge',
        sourceId: kn.id,
        sourceLabel: kn.title,
        channel,
        reliabilityPercent: reliability,
        discoveredAtTurn: session.turn,
        discoveredVia: `${DISCOVERY_CHANNEL_LABELS[channel]}: «${kn.title}»`,
      });
    }
  }

  // 3. Actor & specialist statements (including low-reliability slips/intoxication!)
  for (const actor of session.actors) {
    const stmts = actor.statements ?? [];
    for (let idx = 0; idx < stmts.length; idx++) {
      const stmt = stmts[idx];
      const reliability = clampMetric(
        typeof stmt.reliabilityPercent === 'number'
          ? stmt.reliabilityPercent
          : actor.isDynamicallySpawned
            ? actor.expertise?.skillLevel ?? 75
            : 65
      );
      const isWeakDistortion =
        stmt.distortionMode === 'confabulation' ||
        stmt.distortionMode === 'exaggeration' ||
        stmt.distortionMode === 'deliberate_mislead' ||
        reliability < 55;
      const channel: TruthDiscoveryChannel = actor.isDynamicallySpawned
        ? 'specialist_report'
        : isWeakDistortion
          ? 'social_extraction'
          : stmt.tone === 'pressuring' || stmt.tone === 'accusing'
            ? 'interrogation_slip'
            : 'witness_testimony';
      const matched = matchNodesForText(nodes, stmt.text);
      const targets =
        matched.length > 0
          ? matched
          : actor.isDynamicallySpawned && reliability >= 60
            ? [primaryNode]
            : [];
      for (const node of targets) {
        links.push({
          truthNodeId: node.id,
          sourceKind: actor.isDynamicallySpawned ? 'specialist_report' : 'statement',
          sourceId: `${actor.id}_st_${idx}`,
          sourceLabel: actor.name,
          channel,
          reliabilityPercent: reliability,
          discoveredAtTurn: stmt.turn,
          discoveredVia: isWeakDistortion
            ? `${DISCOVERY_CHANNEL_LABELS[channel]} کم‌اعتبار از ${actor.name} (${reliability}%)`
            : `${DISCOVERY_CHANNEL_LABELS[channel]} از ${actor.name} (${reliability}%)`,
        });
      }
    }
  }

  // Deduplicate identical (truthNodeId, sourceId) pairs keeping highest reliability
  const byKey = new Map<string, ProvenClaimLink>();
  for (const l of links) {
    const key = `${l.truthNodeId}::${l.sourceId}`;
    const prev = byKey.get(key);
    if (!prev || l.reliabilityPercent > prev.reliabilityPercent) {
      byKey.set(key, l);
    }
  }

  return Array.from(byKey.values());
}

export function inferResolutionPathStyle(
  links: ProvenClaimLink[],
  session: GameSession,
  factionId: string
): { style: ResolutionPathStyle; ethicsPenalty: number } {
  const channelCounts = new Map<TruthDiscoveryChannel, number>();
  for (const l of links) {
    channelCounts.set(l.channel, (channelCounts.get(l.channel) ?? 0) + 1);
  }

  const techCount =
    (channelCounts.get('physical_evidence') ?? 0) + (channelCounts.get('digital_log') ?? 0);
  const psychCount =
    (channelCounts.get('specialist_report') ?? 0) + (channelCounts.get('interrogation_slip') ?? 0);
  const socialCount =
    (channelCounts.get('social_extraction') ?? 0) + (channelCounts.get('witness_testimony') ?? 0);
  const rivalCount = channelCounts.get('rival_leak') ?? 0;

  let ethicsPenalty = 0;
  for (const aft of session.pendingAftermaths ?? []) {
    if (aft.kind === 'complaint_escalation') ethicsPenalty += 12;
    if (aft.kind === 'hangover_reckoning') ethicsPenalty += 8;
    if (aft.kind === 'retaliation_plan') ethicsPenalty += 10;
  }
  const hasRivalNegotiation = session.eventLog.some(
    (e) => e.factionId === factionId && e.intent === 'NEGOTIATE' && e.targetId && session.factions.some((f) => f.controller === 'ai' && f.memberActorIds.includes(e.targetId!))
  );
  const hasLowRelLink = links.some((l) => l.reliabilityPercent < 55);
  if (hasLowRelLink && !links.some((l) => l.channel === 'physical_evidence' || l.channel === 'digital_log')) {
    ethicsPenalty += 10;
  }

  let style: ResolutionPathStyle = 'hybrid';
  const ranked: Array<{ style: ResolutionPathStyle; score: number }> = (
    [
      { style: 'rival_deal', score: rivalCount * 2 + (hasRivalNegotiation ? 3 : 0) },
      { style: 'technical', score: techCount * 1.5 },
      { style: 'psychological', score: psychCount * 1.5 },
      { style: 'social_informal', score: socialCount * 1.3 },
    ] as Array<{ style: ResolutionPathStyle; score: number }>
  ).sort((a, b) => b.score - a.score);

  if (ranked[0].score > 0 && ranked[0].score >= ranked[1].score + 1) {
    style = ranked[0].style;
  }

  return { style, ethicsPenalty };
}

/**
 * Evaluates a player's hypothesis / accusation strictly against the Truth Graph,
 * weighting proof by source reliability and cross-channel corroboration
 * (NOT hardcoding a single scripted evidence checklist!).
 */
export function evaluateHypothesis(
  session: GameSession,
  factionId: string
): HypothesisEvaluation {
  ensureSessionTruthGraph(session);
  const nodes = session.truthNodes ?? [];
  const links = collectProvenClaimLinks(session, factionId);
  session.provenClaimLinks = links;

  const distinctChannels = Array.from(new Set(links.map((l) => l.channel)));
  const weakLinks = links.filter((l) => l.reliabilityPercent < 55);
  const strongLinks = links.filter((l) => l.reliabilityPercent >= 65);

  let corroboratedNodeCount = 0;
  let totalWeightedScore = 0;

  for (const node of nodes) {
    const nodeLinks = links.filter((l) => l.truthNodeId === node.id);
    if (nodeLinks.length === 0) continue;

    // Group by channel: best link in a channel gets full value; duplicates get 30% diminishing return
    const byChannel = new Map<TruthDiscoveryChannel, ProvenClaimLink[]>();
    for (const l of nodeLinks) {
      const arr = byChannel.get(l.channel) ?? [];
      arr.push(l);
      byChannel.set(l.channel, arr);
    }

    let nodeScore = 0;
    for (const arr of byChannel.values()) {
      arr.sort((a, b) => b.reliabilityPercent - a.reliabilityPercent);
      const best = arr[0];
      // Low-reliability claims (<55%) only carry partial weight on their own
      nodeScore += best.reliabilityPercent < 55 ? best.reliabilityPercent * 0.55 : best.reliabilityPercent * 0.9;
      for (let i = 1; i < arr.length; i++) {
        nodeScore += arr[i].reliabilityPercent * 0.25;
      }
    }

    // Cross-channel corroboration bonus: e.g. drunk confession + physical lock trace = strong!
    const hasReliableAnchor = nodeLinks.some((l) => l.reliabilityPercent >= 65);
    if (byChannel.size >= 2 && hasReliableAnchor) {
      nodeScore += 25;
    }

    if (nodeScore >= node.requiredWeightToProve || (byChannel.size >= 2 && hasReliableAnchor && nodeScore >= 60)) {
      corroboratedNodeCount += 1;
    }
    totalWeightedScore += Math.round(nodeScore);
  }

  // Fallback global scoring bonus for diverse independent real sources across nodes
  const uniqueSources = new Map<string, ProvenClaimLink>();
  for (const l of links) {
    const prev = uniqueSources.get(l.sourceId);
    if (!prev || l.reliabilityPercent > prev.reliabilityPercent) uniqueSources.set(l.sourceId, l);
  }
  const uniqueStrongSources = Array.from(uniqueSources.values()).filter(
    (l) => l.reliabilityPercent >= 65
  );
  const globalScore = Math.max(
    totalWeightedScore,
    uniqueStrongSources.reduce((s, l) => s + Math.round(l.reliabilityPercent * 0.85), 0)
  );

  const requiredTotalScore = 130;
  const { style, ethicsPenalty } = inferResolutionPathStyle(links, session, factionId);
  const isProven =
    (globalScore >= requiredTotalScore && uniqueStrongSources.length >= 2) ||
    (corroboratedNodeCount >= 2 && uniqueStrongSources.length >= 1) ||
    (uniqueStrongSources.length >= 2 && distinctChannels.length >= 2);

  let verdict: HypothesisEvaluation['verdict'];
  let endingKindSuggestion: HypothesisEvaluation['endingKindSuggestion'];
  let reasoning: string;

  if (!isProven) {
    const onlyWeak = weakLinks.length > 0 && strongLinks.length === 0;
    if (onlyWeak) {
      verdict = 'weak_unreliable';
      endingKindSuggestion = 'failure';
      const minRel = Math.min(...weakLinks.map((w) => w.reliabilityPercent));
      reasoning = `اتهام شما فقط بر پایه گفته‌های کم‌اعتبار (اعتبار ${minRel}%) و بدون مدرک یا گزارش پشتیبان مطرح شد و از نظر گراف حقیقت مردود است.`;
    } else {
      verdict = 'insufficient';
      endingKindSuggestion = 'failure';
      reasoning = `وزن اثبات فعلی (${globalScore} از ${requiredTotalScore}) برای بستن قطعی پرونده کافی نیست؛ نیاز به راستی‌آزمایی با مدرک فیزیکی، لاگ دیجیتال، گزارش متخصص یا شهادت معتبر دارید.`;
    }
  } else if (style === 'rival_deal' && ethicsPenalty >= 8) {
    verdict = 'proven_contested';
    endingKindSuggestion = 'twist';
    reasoning = `پرونده از طریق «${RESOLUTION_STYLE_LABELS[style]}» با وزن اثبات ${globalScore} به نتیجه رسید، اما وابستگی به معامله و فشار بیرونی باعث پایان غیرمتعارف با پیامدهای سیاسی می‌شود.`;
  } else if (ethicsPenalty >= 18) {
    verdict = 'proven_contested';
    endingKindSuggestion = 'partial';
    reasoning = `فرضیه اصلی با وزن اثبات ${globalScore} و ${distinctChannels.length} کانال مستقل تأیید شد، اما شکایت‌ها و هزینه روش‌های پرریسک پایان پرونده را پرحاشیه می‌کند.`;
  } else {
    verdict = 'proven_clean';
    endingKindSuggestion = 'victory';
    reasoning = `فرضیه با وزن اثبات ${globalScore}/${requiredTotalScore} از طریق «${RESOLUTION_STYLE_LABELS[style]}» (${distinctChannels.map((c) => DISCOVERY_CHANNEL_LABELS[c]).join(' + ')}) اثبات شد.`;
  }

  const evaluation: HypothesisEvaluation = {
    verdict,
    totalProofScore: globalScore,
    requiredTotalScore,
    corroboratedNodeCount,
    totalCoreNodes: nodes.length,
    provenLinks: links.slice(0, 12),
    weakClaimsCount: weakLinks.length,
    channelDiversity: distinctChannels,
    resolutionStyle: style,
    resolutionStyleLabel: RESOLUTION_STYLE_LABELS[style],
    ethicsPenalty,
    reasoning,
    endingKindSuggestion,
  };

  session.lastHypothesisEvaluation = evaluation;
  if (isProven) session.resolutionStyle = style;
  return evaluation;
}

/**
 * Builds the strict anti-spoiler data packet for the Phase 6 `grounded_narrator` AI role.
 */
export function buildGroundedNarratorPacket(
  session: GameSession,
  event: GameEvent,
  actor: ActorState,
  factionId: string
): GroundedNarratorPacket {
  const currentLoc =
    session.locations.find((l) => l.id === actor.locationId)?.name ?? 'نامشخص';
  const forbiddenSpoilers = buildForbiddenSpoilerTerms(session, factionId, actor.id);

  const factsAllowed: string[] = [];
  for (const ev of session.evidence) {
    if (ev.discoveredBy.includes(factionId)) {
      factsAllowed.push(`مدرک: ${ev.title}`);
    }
  }
  for (const kn of session.knowledge) {
    if (kn.discoveredBy.includes(factionId) && kn.type !== 'MISINFORMATION') {
      factsAllowed.push(`دانش: ${kn.title}`);
    }
  }

  const reliabilityTags = session.actors
    .flatMap((a) =>
      (a.statements ?? [])
        .filter((s) => typeof s.reliabilityPercent === 'number')
        .map((s) => `${a.name}: اعتبار ${s.reliabilityPercent}%`)
    )
    .slice(-6);

  const moodDeltas = session.actors
    .filter((a) => a.active && a.discoveredByPlayer)
    .map((a) => ({
      actorName: a.name,
      mood: a.mood,
      stress: a.stress,
    }))
    .slice(0, 8);

  const proofSummary = session.lastHypothesisEvaluation
    ? `${session.lastHypothesisEvaluation.resolutionStyleLabel} · وزن اثبات ${session.lastHypothesisEvaluation.totalProofScore}/${session.lastHypothesisEvaluation.requiredTotalScore}`
    : undefined;

  return {
    factsAllowed: factsAllowed.slice(0, 10),
    forbiddenSpoilers,
    causalReasoning:
      event.consequences.join(' | ') || event.observableEffect || 'مطابق گیت علّی موتور بازی',
    reliabilityTags,
    moodDeltas,
    storyYear: session.storyYear,
    currentLocation: currentLoc,
    proofSummary,
  };
}
