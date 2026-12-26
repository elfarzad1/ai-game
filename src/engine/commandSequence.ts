import { ensureCharacter, missingRole } from './characters';
import { liveWorld } from './living';
import { resolveAction, parseIntentFromCommand } from './actionResolver';
import { decomposeCompoundCommand } from './commandDecomposer';
import { detectReadOnlyQueryKind } from './readOnlyQueries';
import type { GameSession, GameEvent } from './types';

type Submission = Parameters<typeof resolveAction>[1];
const END = '(?=$|\\s|[،,.؛!؟])';
// «و» فقط وقتی مرز جمله است که قبلش یک فعل دستوری آمده باشد
const VERB = '(?:کن|کنید|کنم|بده|بدهید|بزن|بزنید|شو|شوید|برو|بروید|بگیر|بپرس|بخوان|ببین|بیار|بیاور)';
const SPLIT = new RegExp(
  `[،,.؛;!؟?\\n]+|(?<=\\s|^)(?:و\\s+)?(?:سپس|بعدش|بعد از آن|بعد)${END}|(?<=(?:^|\\s)ن?${VERB})\\s+و\\s+`
);
const NEGATED = new RegExp(`(?:^|\\s)(?:ن(?:کن|شو|زن|ده|رو|گیر|پرس)(?:ید)?|دست نزن(?:ید)?)${END}`);

export function splitCommand(raw: string) {
  const parts = raw.split(SPLIT).map((p) => p.trim().replace(/^و\s+/, '')).filter((p) => p.length > 1);
  return {
    actions: parts.filter((p) => !NEGATED.test(p)),
    prohibitions: parts.filter((p) => NEGATED.test(p)),
  };
}

export function resolveSequence(start: GameSession, submission: Submission) {
  const { actions, prohibitions } = splitCommand(submission.rawCommand);
  if (actions.length <= 1) {
    const single = actions[0] ?? submission.rawCommand;
    if (!isUnderstood(single, start) && !prohibitions.length && !submission.parsedIntentOverride) {
      return { result: null, readOnly: [] as GameEvent[], unknown: [single] };
    }
    const playerId = start.actors.find((a) => a.kind === 'player')?.id ?? '';
    const world = ensureCharacter(start, single, playerId);
    const added = world.actors.length > start.actors.length ? world.actors[world.actors.length - 1] : undefined;
    const result = resolveAction(world, added
      ? { ...submission, parsedIntentOverride: { intent: 'NEGOTIATE', targetActorId: added.id, confidence: 1, source: 'ai_parser' } as Submission['parsedIntentOverride'] }
      : submission);
    const mode = result.event.decisionTrace?.detectedMode;
    if (mode !== 'READ_ONLY' && mode !== 'OBSERVE_EXTERNAL' && mode !== 'CLARIFICATION_REQUIRED') {
      const cues = liveWorld(result.session, single, result.event.actorId);
      // رویداد ثبت‌شده در لاگ هم باید نشانه‌ها را داشته باشد
      const logged = result.session.eventLog.find((e) => e.id === result.event.id);
      if (cues.length) {
        result.event.narrativeText += `\n\n${cues.join('\n')}`;
        if (logged && logged !== result.event) logged.narrativeText = result.event.narrativeText;
      }
    }
    return { result, readOnly: [] as GameEvent[], unknown: [] as string[] };
  }

  const unknown: string[] = [];
  const readOnly: GameEvent[] = [];
  const known = actions.filter((a) => isUnderstood(a, start) || (unknown.push(a), false));
  let session = start;
  let last: ReturnType<typeof resolveAction> | null = null;
  const triggered: GameEvent[] = [];

  known.forEach((part, i) => {
    if (session.status !== 'active') return;
    const r = resolveAction(ensureCharacter(session, part, session.actors.find((a) => a.kind === 'player')?.id ?? ''), {
      rawCommand: [part, ...prohibitions].join('، '),
      visibility: submission.visibility,
      skipSubTurns: i < known.length - 1, // حریف و NPCها فقط یک بار در پایان
    });
    const mode = r.event.decisionTrace?.detectedMode;
    if (mode === 'READ_ONLY' || mode === 'OBSERVE_EXTERNAL' || mode === 'CLARIFICATION_REQUIRED') {
      readOnly.push(r.event);
      return;
    }
    session = r.session;
    const cues = liveWorld(session, part, r.event.actorId);
    if (cues.length) r.event.narrativeText += `\n\n${cues.join('\n')}`;
    last = r;
    triggered.push(...r.triggeredEvents);
  });

  const final = last as ReturnType<typeof resolveAction> | null;
  const result = final ? { ...final, session, triggeredEvents: triggered } : null;
  return { result, readOnly, unknown };
}

function isUnderstood(part: string, session: GameSession): boolean {
  return (
    Boolean(missingRole(session, part)) ||
    parseIntentFromCommand(part) !== 'CUSTOM' ||
    decomposeCompoundCommand(part, session).length > 0 ||
    Boolean(detectReadOnlyQueryKind(part, [])) ||
    Boolean(session.living?.spec.tags.some((t) => t.words.some((w) => part.includes(w))))
  );
}
