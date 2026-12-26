import type { GameSession, ActorState } from './engine/types';

const STATS = [['affinity', 'علاقه'], ['trust', 'اعتماد'], ['respect', 'احترام'], ['loyalty', 'وفاداری'], ['suspicion', 'سوءظن'], ['fear', 'ترس'], ['anger', 'خشم']] as const;

export default function CharacterCard({ session, actor, meId, onClose }: { session: GameSession; actor: ActorState; meId?: string; onClose: () => void }) {
  const me = session.actors.find((a) => a.id === meId);
  const rel = session.relationships.find((r) => r.fromId === actor.id && r.toId === meId);
  const teammate = actor.factionId === me?.factionId;
  const group = session.living?.spec.groups.find((g) => g.members.includes(actor.id))?.name;
  // فقط چیزهایی که بازیکن خودش دیده یا عمومی بوده
  const history = session.eventLog.filter((e) => (e.actorId === meId || e.visibility === 'PUBLIC') && e.narrativeText.includes(actor.name));
  const bar = (label: string, value: number) => (
    <div key={label} className="text-xs">
      <div className="flex justify-between"><span>{label}</span><span>{value}</span></div>
      <div className="h-1.5 rounded bg-white/10"><div className="h-full rounded bg-amber-400" style={{ width: `${Math.min(100, Math.abs(value))}%` }} /></div>
    </div>
  );
  return (
    <div className="fixed inset-0 z-50 bg-black/70 grid place-items-center p-3" onClick={onClose}>
      <div className="w-full max-w-md max-h-[85vh] overflow-y-auto rounded-2xl bg-slate-900 border border-amber-400/40 p-4 space-y-2" onClick={(e) => e.stopPropagation()}>
        <button className="float-left" onClick={onClose}>✕</button>
        <h2 className="text-lg font-bold text-amber-300">{actor.name}</h2>
        <p className="text-sm">{actor.roleTitle} · {teammate ? 'هم‌گروه تو' : group ?? 'خارج از گروه تو'}</p>
        <p className="text-sm">مکان: {session.locations.find((l) => l.id === actor.locationId)?.name} · حال: {actor.mood}</p>
        {teammate && <p className="text-sm text-slate-300">{actor.backstory}</p>}
        {rel && STATS.map(([k, label]) => bar(label, rel[k] ?? 0))}
        {bar('استرس', actor.stress)}{bar('خستگی', actor.fatigue)}{bar('آمادگی', actor.readiness)}
        <b className="block pt-2">آنچه تا حالا دیده‌ای ({history.length})</b>
        {history.map((e) => <p key={e.id} className="text-sm whitespace-pre-line border-t border-white/10 pt-1">نوبت {e.turn}: {e.narrativeText}</p>)}
      </div>
    </div>
  );
}
