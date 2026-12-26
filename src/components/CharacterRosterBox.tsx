import { MapPin, Users, FileSearch } from 'lucide-react';
import { MOOD_LABELS } from '../engine/actors';
import { isActorOffSite } from '../engine/readOnlyQueries';
import type { ActorState, GameSession } from '../engine/types';

interface CharacterRosterBoxProps {
  session: GameSession;
  visibleActors: ActorState[];
  activeActorId: string;
  onSelectCharacter: (actorId: string) => void;
}

export function CharacterRosterBox({
  session,
  visibleActors,
  activeActorId,
  onSelectCharacter,
}: CharacterRosterBoxProps) {
  return (
    <section
      aria-label="فهرست سریع اسامی شخصیت‌ها"
      data-testid="character-roster-box"
      className="detective-desk-surface p-3.5 flex flex-col gap-2.5"
    >
      <header className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
        <div className="flex items-center gap-2">
          <Users size={15} className="text-[var(--accent)]" />
          <h3 className="text-xs font-bold text-[var(--text-primary)]">
            اسامی شخصیت‌ها ({visibleActors.length})
          </h3>
        </div>
        <span className="text-[10px] text-[var(--text-muted)]">کلیک = پرونده فرد</span>
      </header>

      <div className="flex flex-col gap-1.5">
        {visibleActors.map((actor) => {
          const loc = session.locations.find((l) => l.id === actor.locationId);
          const isSelf = actor.id === activeActorId;
          const stmtCount = actor.statements?.length ?? 0;
          const isOffSite = isActorOffSite(session, actor);
          const isJustDiscovered =
            !isSelf &&
            session.turn > 0 &&
            actor.discoveredAtTurn === session.turn;

          return (
            <button
              key={actor.id}
              type="button"
              onClick={() => onSelectCharacter(actor.id)}
              data-testid={`roster-actor-${actor.id}`}
              className="w-full text-right p-2 rounded-md bg-[var(--bg-subtle)] hover:bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] hover:border-[var(--accent)] transition-colors cursor-pointer flex flex-col gap-1"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[var(--text-primary)] truncate">
                  {actor.name}
                  {isSelf ? ' (شما)' : ''}
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  {actor.isDynamicallySpawned && (
                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-[var(--positive)]/15 text-[var(--positive)] font-bold">
                      {actor.expertise?.domain === 'street_informant' ? 'منبع' : 'متخصص'}
                    </span>
                  )}
                  {isJustDiscovered && (
                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-[var(--accent)]/20 text-[var(--accent)] font-bold">
                      جدید
                    </span>
                  )}
                  <span className="text-[10px] text-[var(--accent)] font-medium">
                    {MOOD_LABELS[actor.mood]}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 text-[10px] text-[var(--text-muted)]">
                <span className="flex items-center gap-1 truncate">
                  <MapPin size={10} className="shrink-0" />
                  <span className="truncate">
                    {isOffSite ? 'خارج از ساختمان · تلفنی' : loc?.name ?? 'نامشخص'}
                  </span>
                </span>
                {stmtCount > 0 && (
                  <span className="flex items-center gap-1 text-[var(--positive)] shrink-0 tabular-nums">
                    <FileSearch size={10} />
                    <span>{stmtCount} گفته</span>
                  </span>
                )}
              </div>
            </button>
          );
        })}

        {visibleActors.length <= 1 && (
          <p className="text-[11px] leading-5 text-[var(--text-muted)] pt-1.5 px-1 border-t border-[var(--border-hairline)]/60">
            سایر شخصیت‌ها هنوز در داستان معرفی نشده‌اند؛ با شنیدن یا دیدن هر نام در روند پرونده، اینجا ثبت می‌شوند.
          </p>
        )}
      </div>
    </section>
  );
}
