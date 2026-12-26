import { useEffect, useState } from 'react';
import { X, MapPin, UserCheck, FileSearch, AlertTriangle, HeartHandshake, MessageSquareQuote, Brain } from 'lucide-react';
import { COMMUNICATION_STYLE_LABELS, MOOD_LABELS } from '../engine/actors';
import { ABILITY_KEYS, ABILITY_LABELS, formatModifier } from '../engine/characterCreation';
import {
  getVisibleActorsForPlayer,
  getVisibleEventsForPlayer,
  getVisibleEvidenceForActor,
  getVisibleKnowledgeForActor,
} from '../engine/knowledge';
import { isActorOffSite } from '../engine/readOnlyQueries';
import type { GameSession } from '../engine/types';

interface CharacterReferenceModalProps {
  session: GameSession;
  isOpen: boolean;
  focusedActorId?: string;
  onClose: () => void;
}

function textMentionsActor(text: string, actorName: string): boolean {
  const lowerText = text.toLowerCase();
  const tokens = actorName
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !['dr.', 'mr.', 'ms.', 'lord'].includes(t));
  return lowerText.includes(actorName.toLowerCase()) || tokens.some((tk) => lowerText.includes(tk));
}

export function CharacterReferenceModal({
  session,
  isOpen,
  focusedActorId,
  onClose,
}: CharacterReferenceModalProps) {
  const [selectedId, setSelectedId] = useState<string | null>(focusedActorId ?? null);

  useEffect(() => {
    if (isOpen) {
      setSelectedId(focusedActorId ?? null);
    }
  }, [isOpen, focusedActorId]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const activeActor =
    session.actors.find((a) => a.id === session.activeActorId) ?? session.actors[0];
  const activeFaction =
    session.factions.find((f) => f.id === session.activeFactionId) ?? session.factions[0];

  const visibleActors = getVisibleActorsForPlayer(session);
  const knownFacts = getVisibleKnowledgeForActor(session, activeActor.id, activeFaction.id);
  const knownEvidence = getVisibleEvidenceForActor(session, activeActor.id, activeFaction.id);
  const visibleEvents = getVisibleEventsForPlayer(session, activeActor.id, activeFaction.id);
  const actorsToRender = selectedId
    ? visibleActors.filter((a) => a.id === selectedId)
    : visibleActors;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="پنجره مرجع شخصیت‌های پرونده"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="tone-surface border-[var(--border-strong)] max-w-4xl w-full max-h-[88vh] flex flex-col overflow-hidden">
        <header className="px-5 py-4 border-b border-[var(--border-hairline)] flex flex-col gap-3 bg-[var(--bg-subtle)]">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-xs text-[var(--text-muted)]">
                پرونده «{session.scenarioTitle}» · سال{' '}
                <span className="font-mono tabular-nums ltr-nums">{session.storyYear ?? 2026}</span>
              </p>
              <h2 className="tone-heading text-xl sm:text-2xl font-bold text-[var(--text-primary)] mt-0.5">
                {selectedId
                  ? `پرونده اختصاصی: ${visibleActors.find((a) => a.id === selectedId)?.name ?? ''}`
                  : 'مرجع شخصیت‌های پرونده (بر اساس دانسته‌های فعلی شما)'}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="بستن پنجره مرجع شخصیت‌ها"
              className="p-2 rounded-md tone-elevated text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>

          {/* Quick Character Selector Bar */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className={`px-2.5 py-1 text-xs rounded border cursor-pointer ${
                selectedId === null
                  ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)] font-semibold'
                  : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:text-[var(--text-primary)]'
              }`}
            >
              همه ({visibleActors.length})
            </button>
            {visibleActors.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => setSelectedId(a.id)}
                className={`px-2.5 py-1 text-xs rounded border cursor-pointer ${
                  selectedId === a.id
                    ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)] font-semibold'
                    : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:text-[var(--text-primary)]'
                }`}
              >
                {a.name}
              </button>
            ))}
          </div>
        </header>

        <div
          className={`p-5 overflow-y-auto grid gap-4 ${
            actorsToRender.length === 1 ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-2'
          }`}
        >
          {actorsToRender.map((actor) => {
            const loc = session.locations.find((l) => l.id === actor.locationId);
            const faction = session.factions.find((f) => f.id === actor.factionId);
            const isSelf = actor.id === activeActor.id;
            const isAlly = actor.factionId === activeFaction.id;

            const actorFacts = knownFacts.filter((f) =>
              textMentionsActor(`${f.title} ${f.content}`, actor.name)
            );
            const actorEvidence = knownEvidence.filter((e) =>
              textMentionsActor(`${e.title} ${e.summary}`, actor.name)
            );
            const actorObservations = visibleEvents
              .filter(
                (ev) =>
                  ev.turn > 0 &&
                  (ev.actorId === actor.id || ev.targetId === actor.id) &&
                  ev.resultStatus !== 'BLOCKED'
              )
              .slice(-4);
            const actorStatements = actor.statements ?? [];
            const playerRel = session.relationships.find(
              (r) => r.fromId === actor.id && r.toId === activeActor.id
            );
            const peerRels = session.relationships.filter(
              (r) => r.fromId === actor.id && r.toId !== activeActor.id
            );

            return (
              <article
                key={actor.id}
                data-testid="character-dossier-card"
                className="tone-subtle p-4 flex flex-col gap-3 border border-[var(--border-hairline)]"
              >
                <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-[var(--border-hairline)]">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3
                        className="text-base font-bold text-[var(--text-primary)] tracking-tight"
                      >
                        {actor.name}
                      </h3>
                      <span className="text-[11px] px-2 py-0.5 rounded bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] border border-[var(--border-hairline)]">
                        {isSelf
                          ? 'شما'
                          : actor.isDynamicallySpawned
                            ? actor.expertise?.domain === 'street_informant'
                              ? 'منبع محلی'
                              : 'متخصص مدعو'
                            : isAlly
                              ? 'هم‌تیمی'
                              : actor.kind === 'ai_opponent'
                                ? 'جناح رقیب'
                                : 'شخصیت صحنه'}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--text-muted)] mt-1">
                      {actor.roleTitle} · {faction?.name ?? 'مستقل'}
                    </p>
                  </div>
                  <div className="text-left shrink-0 flex flex-col items-end gap-0.5">
                    <span className="text-xs text-[var(--accent)] font-semibold">
                      {MOOD_LABELS[actor.mood]}
                    </span>
                    <span className="text-[10px] text-[var(--text-muted)] tabular-nums">
                      استرس: {actor.stress}%
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-secondary)]">
                  <span className="flex items-center gap-1">
                    <MapPin size={13} className="text-[var(--muted)]" />
                    <span>
                      موقعیت فعلی:{' '}
                      {isActorOffSite(session, actor)
                        ? 'خارج از ساختمان (پاسخ‌گوی تلفنی)'
                        : loc?.name ?? 'نامشخص'}
                    </span>
                  </span>
                </div>

                <p className="text-xs text-[var(--text-secondary)] leading-6">
                  <strong className="text-[var(--text-primary)] font-medium">پیشینه شناخته‌شده:</strong>{' '}
                  {actor.backstory}
                </p>

                {isSelf && session.playerCharacterProfile && (() => {
                  const rpg = session.playerCharacterProfile;
                  return (
                    <div
                      data-testid="player-rpg-profile"
                      className="p-3 rounded border border-[var(--accent)]/40 bg-[var(--accent)]/8 text-xs flex flex-col gap-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[var(--text-primary)]">
                          نژاد: <span className="text-[var(--accent)]">{rpg.raceLabel}</span> · کلاس:{' '}
                          <span className="text-[var(--accent)]">{rpg.classLabel}</span>
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)]">
                          برگه ویژگی‌های قهرمان
                        </span>
                      </div>
                      <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                        {ABILITY_KEYS.map((key) => (
                          <div
                            key={key}
                            className="p-1.5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-center flex flex-col"
                          >
                            <span className="text-[10px] text-[var(--text-muted)]">
                              {ABILITY_LABELS[key]}
                            </span>
                            <span className="text-sm font-bold font-mono tabular-nums text-[var(--text-primary)] ltr-nums">
                              {rpg.finalStats[key]}
                            </span>
                            <span className="text-[10px] font-mono tabular-nums text-[var(--accent)] ltr-nums">
                              ({formatModifier(rpg.modifiers[key])})
                            </span>
                          </div>
                        ))}
                      </div>
                      {rpg.traits.length > 0 && (
                        <p className="text-[11px] text-[var(--text-secondary)] leading-5">
                          <strong className="text-[var(--text-primary)]">توانایی‌های نژادی و کلاسی:</strong>{' '}
                          {rpg.traits.join('، ')}
                        </p>
                      )}
                    </div>
                  );
                })()}

                {actor.isDynamicallySpawned && actor.expertise && (
                  <div
                    data-testid="character-specialist-expertise"
                    className="p-2.5 rounded border border-[var(--positive)]/35 bg-[var(--positive)]/8 text-xs flex flex-col gap-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--positive)]">
                        حوزه تخصص: {actor.expertise.domainLabel}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-[var(--text-primary)]">
                        مهارت: {actor.expertise.skillLevel}%
                      </span>
                    </div>
                    {actor.expertise.biasNote && (
                      <p className="text-[11px] text-[var(--text-secondary)] leading-5">
                        رویکرد / سوگیری کاری: {actor.expertise.biasNote}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-x-3 text-[10px] text-[var(--text-muted)] tabular-nums">
                      <span>گزارش‌های تحویلی: {actor.expertise.reportsDelivered ?? 0}</span>
                      {actor.expertise.activeUntilTurn !== undefined && (
                        <span>حضور تا نوبت: {actor.expertise.activeUntilTurn}</span>
                      )}
                    </div>
                  </div>
                )}

                {/* Personal & Psychological Profile (Spoiler-gated!) */}
                {actor.deepProfile && (() => {
                  const dp = actor.deepProfile;
                  const revealed = new Set(dp.revealedTraitsForPlayer ?? []);
                  const showArchetype = isSelf || isAlly || revealed.has('archetype');
                  const showSensitivity = isSelf || isAlly || revealed.has('sensitivities');
                  const showTriggers = isSelf || isAlly || revealed.has('triggers');
                  const cond = dp.physicalSocial.currentCondition;

                  return (
                    <div
                      data-testid="character-deep-profile"
                      className="pt-2 border-t border-[var(--border-hairline)] flex flex-col gap-1.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 font-medium text-[var(--text-primary)]">
                        <span className="flex items-center gap-1.5">
                          <Brain size={13} className="text-[var(--accent)]" />
                          <span>پروفایل شخصی و روانشناختی</span>
                        </span>
                        <span className="text-[11px] font-normal text-[var(--text-secondary)]">
                          سبک بیان: {COMMUNICATION_STYLE_LABELS[dp.communicationStyle]}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--text-secondary)] tabular-nums">
                        <span>
                          هوشیاری:{' '}
                          <strong className="text-[var(--text-primary)]">{cond.sobriety}%</strong>
                        </span>
                        <span>
                          صبر:{' '}
                          <strong className="text-[var(--text-primary)]">{cond.patience}%</strong>
                        </span>
                        <span>
                          مقاومت روانی:{' '}
                          <strong className="text-[var(--text-primary)]">{cond.defiance}%</strong>
                        </span>
                        {showArchetype ? (
                          <span className="text-[var(--accent)] font-medium">
                            الگوی رفتاری: {dp.archetypeLabel}
                          </span>
                        ) : (
                          <span className="text-[var(--text-muted)]">
                            الگوی پنهان: نیازمند بازجویی یا ارزیابی روانشناس
                          </span>
                        )}
                      </div>

                      {dp.physicalSocial.habits.length > 0 && (
                        <p className="text-[11px] text-[var(--text-muted)]">
                          عادت‌های مشهود: {dp.physicalSocial.habits.join('، ')}
                        </p>
                      )}

                      {showTriggers && dp.triggers.length > 0 && (
                        <p className="text-[11px] text-[var(--text-secondary)]">
                          نقاط حساس کشف‌شده: {dp.triggers.join('، ')}
                        </p>
                      )}

                      {showSensitivity && (
                        <p className="text-[11px] text-[var(--text-secondary)]">
                          خونسردی ظاهری: {dp.physicalSocial.composure}% · تحمل فشار اجتماعی:{' '}
                          {dp.physicalSocial.intoxicationTolerance}%
                        </p>
                      )}
                    </div>
                  );
                })()}

                {/* Relationships to Player & Other NPCs */}
                {(playerRel || peerRels.length > 0) && (
                  <div className="pt-2 border-t border-[var(--border-hairline)] flex flex-col gap-1.5 text-xs">
                    <div className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                      <HeartHandshake size={13} className="text-[var(--accent)]" />
                      <span>روابط و نگرش نسبت به شما و سایرین</span>
                    </div>
                    {playerRel && (
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[var(--text-secondary)] tabular-nums">
                        <span>اعتماد به شما: <strong className="text-[var(--text-primary)]">{playerRel.trust}%</strong></span>
                        <span>سوءظن: <strong className="text-[var(--text-primary)]">{playerRel.suspicion}%</strong></span>
                        <span>خشم: <strong className="text-[var(--text-primary)]">{playerRel.anger}%</strong></span>
                        <span>همدلی: <strong className="text-[var(--text-primary)]">{playerRel.affinity}%</strong></span>
                      </div>
                    )}
                    {peerRels.length > 0 && (
                      <ul className="flex flex-col gap-1 text-[11px] text-[var(--text-muted)]">
                        {peerRels.map((pr) => {
                          const target = visibleActors.find((a) => a.id === pr.toId);
                          if (!target) return null;
                          return (
                            <li key={pr.toId}>
                              · نسبت به <span className="text-[var(--text-primary)]">{target.name}</span>: اعتماد {pr.trust}% · ظن {pr.suspicion}%
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                )}

                {/* Recorded Statements & Contradictions */}
                {actorStatements.length > 0 && (
                  <div className="pt-2 border-t border-[var(--border-hairline)] flex flex-col gap-1.5 text-xs">
                    <div className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                      <MessageSquareQuote size={13} className="text-[var(--accent)]" />
                      <span>اظهارات و بازجویی‌های ثبت‌شده ({actorStatements.length})</span>
                    </div>
                    <ul className="flex flex-col gap-1.5">
                      {actorStatements.map((st, idx) => (
                        <li
                          key={idx}
                          className={`p-2 rounded border text-[11px] leading-5 ${
                            st.isContradiction
                              ? 'border-[var(--warning)]/70 bg-[var(--bg-surface)] text-[var(--text-primary)]'
                              : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[10px] mb-1">
                            <span className="text-[var(--text-muted)] tabular-nums">
                              نوبت {st.turn} · حالت: {MOOD_LABELS[st.mood]}
                            </span>
                            <div className="flex items-center gap-1.5">
                              {typeof st.reliabilityPercent === 'number' && st.reliabilityPercent > 0 && (
                                <span
                                  data-testid="statement-reliability-badge"
                                  className={`px-1.5 py-0.5 rounded font-mono tabular-nums font-semibold ${
                                    st.reliabilityPercent < 55
                                      ? 'bg-[var(--warning)]/15 text-[var(--warning)]'
                                      : 'bg-[var(--positive)]/15 text-[var(--positive)]'
                                  }`}
                                >
                                  اعتبار {st.reliabilityPercent}%
                                </span>
                              )}
                              {st.isContradiction && (
                                <span className="flex items-center gap-1 text-[var(--warning)] font-semibold">
                                  <AlertTriangle size={10} />
                                  <span>تناقض گفتاری</span>
                                </span>
                              )}
                            </div>
                          </div>
                          <p>{st.text}</p>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Evidence, Facts & Timeline Observations */}
                <div className="pt-2 border-t border-[var(--border-hairline)] flex flex-col gap-1.5 text-xs">
                  <div className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                    <FileSearch size={13} className="text-[var(--accent)]" />
                    <span>شواهد و مشاهدات ثبت‌شده درباره این فرد</span>
                  </div>

                  {actorFacts.length === 0 &&
                  actorEvidence.length === 0 &&
                  actorObservations.length === 0 ? (
                    <p className="text-[var(--text-muted)] leading-5">
                      هنوز نکته یا مدرک اختصاصی‌ای درباره <span>{actor.name}</span> ثبت نکرده‌اید.
                    </p>
                  ) : (
                    <ul className="flex flex-col gap-1 text-[var(--text-secondary)] leading-5">
                      {actorFacts.map((f) => (
                        <li key={f.id} className="flex items-start gap-1.5">
                          <UserCheck size={12} className="text-[var(--positive)] shrink-0 mt-1" />
                          <span>
                            <strong className="text-[var(--text-primary)]">{f.title}:</strong> {f.content}
                          </span>
                        </li>
                      ))}
                      {actorEvidence.map((e) => (
                        <li key={e.id} className="flex items-start gap-1.5">
                          <UserCheck size={12} className="text-[var(--accent)] shrink-0 mt-1" />
                          <span>
                            مدرک «{e.title}»: {e.summary}
                          </span>
                        </li>
                      ))}
                      {actorObservations.map((obs) => (
                        <li key={obs.id} className="text-[var(--text-muted)]">
                          · نوبت <span className="tabular-nums">{obs.turn}</span>: {obs.observableEffect ?? obs.narrativeText}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </article>
            );
          })}
        </div>

        <footer className="px-5 py-3 border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)] flex items-center justify-between text-xs text-[var(--text-muted)]">
          <span>
            انگیزه‌های پنهان و حقیقت مرجع پرونده تا زمان کشف توسط شما مخفی می‌مانند.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 font-medium bg-[var(--accent)] text-[var(--accent-ink)] rounded-md cursor-pointer"
          >
            بازگشت به اتاق کارآگاهی
          </button>
        </footer>
      </div>
    </div>
  );
}

