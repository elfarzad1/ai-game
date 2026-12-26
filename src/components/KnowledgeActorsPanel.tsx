import { useState } from 'react';
import { Share2, ShieldAlert } from 'lucide-react';
import {
  EVIDENCE_KIND_LABELS,
  KNOWLEDGE_TYPE_LABELS,
  getVisibleActorsForPlayer,
  getVisibleEvidenceForActor,
  getVisibleKnowledgeForActor,
} from '../engine/knowledge';
import { MOOD_LABELS, evaluateBetrayalRisk } from '../engine/actors';
import { isActorOffSite } from '../engine/readOnlyQueries';
import type { GameSession } from '../engine/types';

interface KnowledgeActorsPanelProps {
  session: GameSession;
  onShareKnowledge: (factId: string, toActorId: string) => void;
}

const BELIEF_LABELS = {
  knows_truth: 'مطمئن به حقیقت',
  suspects_truth: 'مشکوک به حقیقت',
  misinformed: 'اطلاعات نادرست',
  wrong_conclusion: 'نتیجه‌گیری اشتباه',
  no_opinion: 'بی‌نظر',
};

export function KnowledgeActorsPanel({
  session,
  onShareKnowledge,
}: KnowledgeActorsPanelProps) {
  const activeActor =
    session.actors.find((a) => a.id === session.activeActorId) ?? session.actors[0];
  const visibleKnowledge = getVisibleKnowledgeForActor(
    session,
    activeActor.id,
    activeActor.factionId
  );
  const visibleEvidence = getVisibleEvidenceForActor(
    session,
    activeActor.id,
    activeActor.factionId
  );
  const visibleActors = getVisibleActorsForPlayer(session);
  const [recipientId, setRecipientId] = useState(
    visibleActors.find((a) => a.id !== activeActor.id)?.id ?? ''
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Knowledge Board */}
        <section className="lg:col-span-7 tone-surface p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-[var(--border-hairline)]">
            <h2 className="tone-heading text-2xl font-bold text-[var(--text-primary)]">
              بانک دانایی مجاز ({activeActor.name})
            </h2>
            <span className="text-xs text-[var(--text-muted)] tabular-nums">
              {visibleKnowledge.length} رکورد قابل مشاهده
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label htmlFor="share-recipient" className="text-[var(--text-secondary)]">
              گیرنده اشتراک‌گذاری:
            </label>
            <select
              id="share-recipient"
              value={recipientId}
              onChange={(e) => setRecipientId(e.target.value)}
              className="px-2.5 py-1.5 bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded-md text-[var(--text-primary)]"
            >
              {visibleActors
                .filter((a) => a.id !== activeActor.id)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.roleTitle})
                  </option>
                ))}
            </select>
          </div>

          <div className="flex flex-col gap-3">
            {visibleKnowledge.map((fact) => {
              const belief = session.beliefs.find(
                (b) => b.actorId === activeActor.id && b.factId === fact.id
              );
              return (
                <article key={fact.id} className="tone-subtle p-4 flex flex-col gap-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      {fact.title}
                    </h3>
                    <span className="text-xs text-[var(--text-muted)]">
                      {KNOWLEDGE_TYPE_LABELS[fact.type]} · اعتبار{' '}
                      <span className="tabular-nums">{fact.reliability}%</span>
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] leading-6">
                    {fact.content}
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)] text-xs text-[var(--text-muted)]">
                    <span>
                      منبع: {fact.source}
                      {belief ? ` · باور فعلی: ${BELIEF_LABELS[belief.stance]}` : ''}
                    </span>
                    {recipientId && (
                      <button
                        type="button"
                        onClick={() => onShareKnowledge(fact.id, recipientId)}
                        className="text-[var(--text-primary)] hover:text-[var(--accent)] flex items-center gap-1 cursor-pointer"
                      >
                        <Share2 size={12} />
                        <span>انتقال معتبر</span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* Evidence Dossier */}
        <section className="lg:col-span-5 tone-surface p-5 flex flex-col gap-4">
          <div className="flex items-baseline justify-between pb-3 border-b border-[var(--border-hairline)]">
            <h2 className="tone-heading text-2xl font-bold text-[var(--text-primary)]">
              پرونده شواهد
            </h2>
            <span className="text-xs text-[var(--text-muted)] tabular-nums">
              {visibleEvidence.length} کشف‌شده
            </span>
          </div>

          {visibleEvidence.length === 0 ? (
            <p className="text-sm text-[var(--text-muted)] leading-7">
              هنوز مدرکی توسط گروه شما کشف نشده است. از بخش داستان دستور بررسی صحنه یا مذاکره صادر کنید تا شواهد واقعی ثبت شوند.
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              {visibleEvidence.map((ev) => (
                <article key={ev.id} className="tone-subtle p-4">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      {ev.title}
                    </h3>
                    <span className="text-xs text-[var(--text-muted)] tabular-nums">
                      اعتبار {ev.credibility}%
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-muted)] mt-1">
                    {EVIDENCE_KIND_LABELS[ev.kind]} · مکان:{' '}
                    {session.locations.find((l) => l.id === ev.locationId)?.name ?? ev.locationId}
                  </p>
                  <p className="text-xs text-[var(--text-secondary)] mt-2 leading-6">
                    {ev.summary}
                  </p>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Characters, 8-axis Relationships & Betrayal Risk */}
      <section className="tone-surface p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 mb-4 border-b border-[var(--border-hairline)]">
          <h2 className="tone-heading text-2xl font-bold text-[var(--text-primary)]">
            شخصیت‌های فعال، روابط ۸ محوره و ریسک خیانت
          </h2>
          <span className="text-xs text-[var(--text-muted)]">
            شخصیت‌های پنهان تنها پس از تحقق شرط داستانی یا در بخش مدیر بازی نمایش داده می‌شوند
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visibleActors.map((actor) => {
            const rel = session.relationships.find(
              (r) => r.fromId === actor.id && r.toId === activeActor.id
            );
            const betrayal =
              actor.id !== activeActor.id
                ? evaluateBetrayalRisk(session, actor, activeActor.id)
                : null;
            const loc = session.locations.find((l) => l.id === actor.locationId);

            return (
              <div key={actor.id} className="tone-subtle p-4 flex flex-col gap-3">
                <div className="flex items-baseline justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold text-[var(--text-primary)]">
                      {actor.name}
                    </h3>
                    <p className="text-xs text-[var(--text-muted)]">
                      {actor.roleTitle} ·{' '}
                      {isActorOffSite(session, actor)
                        ? 'خارج از ساختمان · فقط تلفنی'
                        : loc?.name ?? actor.locationId}
                    </p>
                  </div>
                  <span className="text-xs text-[var(--text-secondary)]">
                    حال: {MOOD_LABELS[actor.mood]}
                  </span>
                </div>

                <p className="text-xs text-[var(--text-secondary)] leading-5">
                  انگیزه اصلی: {actor.motivation.primaryGoal}
                </p>

                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-mono tabular-nums text-[var(--text-muted)]">
                  <span>استرس: {actor.stress}%</span>
                  <span>خستگی: {actor.fatigue}%</span>
                  <span>آمادگی: {actor.readiness}%</span>
                  <span>وفاداری: {actor.personality.loyalty}%</span>
                  <span>احتیاط: {actor.personality.caution}%</span>
                </div>

                {rel && (
                  <div className="pt-2 border-t border-[var(--border-hairline)] grid grid-cols-4 gap-2 text-xs font-mono tabular-nums text-[var(--text-secondary)]">
                    <span>اعتماد {rel.trust}</span>
                    <span>تردید {rel.suspicion}</span>
                    <span>وفاداری {rel.loyalty}</span>
                    <span>احترام {rel.respect}</span>
                    <span>ترس {rel.fear}</span>
                    <span>خشم {rel.anger}</span>
                    <span>همدلی {rel.affinity}</span>
                    <span>کینه {rel.resentment}</span>
                  </div>
                )}

                {betrayal && (
                  <div className="pt-2 border-t border-[var(--border-hairline)] flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                      <ShieldAlert size={13} />
                      <span>ریسک جدایی/خیانت:</span>
                    </span>
                    <span
                      className={`font-mono tabular-nums font-semibold ${
                        betrayal.score >= 70
                          ? 'text-[var(--danger)]'
                          : betrayal.score >= 45
                            ? 'text-[var(--warning)]'
                            : 'text-[var(--positive)]'
                      }`}
                    >
                      {betrayal.score}% ({betrayal.willBetray ? 'بحرانی' : 'تحت کنترل'})
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
