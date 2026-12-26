import { useState } from 'react';
import { BUILT_IN_SCENARIOS } from './engine/scenarios';
import { createSessionFromScenario } from './engine/actionResolver';
import { resolveSequence } from './engine/commandSequence';
import { listSaveSlots, saveToNamedSlot, loadCustomScenarios, saveCustomScenario, loadAIRouterConfig, saveAIRouterConfig } from './engine/storage';
import CharacterCard from './CharacterCard';
import { EXAMPLE, SimpleStory, buildScenario, checkStory } from './engine/simpleStory';

const box = 'rounded-2xl border border-white/10 bg-white/5 p-3 backdrop-blur';
const field = 'w-full rounded-lg bg-black/40 border border-white/10 p-2 text-sm';
const btn = 'rounded-lg bg-amber-500 text-black font-bold px-3 py-2 text-sm disabled:opacity-40';
const KEYS = { locations: ['name', 'description'], groups: ['name', 'values'], characters: ['name', 'role', 'group', 'location', 'affinity', 'type'], clues: ['title', 'summary', 'location'] } as const;
const LABEL: Record<string, string> = { locations: 'مکان‌ها', groups: 'گروه‌ها و ارزش‌ها', characters: 'شخصیت‌ها (type: player / npc / enemy)', clues: 'مدارک', name: 'نام', description: 'توضیح', values: 'greed:-2, mercy:1', role: 'نقش', group: 'گروه', location: 'مکان', affinity: 'علاقه', type: 'نوع', title: 'عنوان', summary: 'خلاصه' };

export default function Studio() {
  const [tab, setTab] = useState<'home' | 'play' | 'story'>('home');
  const [ai, setAi] = useState(() => { const c = loadAIRouterConfig(); for (const r of Object.keys(c.roleRoutes) as (keyof typeof c.roleRoutes)[]) if ((c.roleRoutes[r] as string) === 'custom') c.roleRoutes[r] = 'custom_openai'; return c; });
  const [picked, setPicked] = useState<string>();
  const [test, setTest] = useState('');
  const [scenarios, setScenarios] = useState(() => [...BUILT_IN_SCENARIOS, ...loadCustomScenarios()]);
  const [session, setSession] = useState(() => createSessionFromScenario(BUILT_IN_SCENARIOS[0]));
  const [slots, setSlots] = useState(listSaveSlots);
  const [cmd, setCmd] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState('');
  const [draft, setDraft] = useState<SimpleStory>(EXAMPLE);

  const provider = ai.roleRoutes.scenario_generation;
  const setCustom = (patch: object) => { const next = { ...ai, customProvider: { ...ai.customProvider, ...patch } }; setAi(next); saveAIRouterConfig(next); };
  const setProvider = (p: string) => { const next = { ...ai, roleRoutes: Object.fromEntries(Object.keys(ai.roleRoutes).map((r) => [r, p])) as typeof ai.roleRoutes }; setAi(next); saveAIRouterConfig(next); };
  const callAi = async (role: string, prompt: string, context: object = {}) => {
    const res = await fetch('/api/ai/route', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role, provider, prompt, context, tone: session.tone, customProvider: ai.customProvider }) });
    const data = await res.json();
    if (!res.ok || !data.ok) throw new Error(data.error ?? 'خطای هوش مصنوعی');
    return String(data.text ?? '');
  };

  const testAi = async () => {
    setTest('در حال آزمایش…');
    try {
      const res = await fetch('/api/ai/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider, customProvider: ai.customProvider }) });
      const data = await res.json();
      setTest(res.ok && data.ok ? `✅ متصل شد (${data.provider})` : `❌ ${data.error ?? res.status}`);
    } catch (e) { setTest(`❌ ${(e as Error).message}`); }
  };
  const start = (id: string) => { const sc = scenarios.find((s) => s.id === id); if (sc) { setSession(createSessionFromScenario(sc)); setNote(''); setTab('play'); } };

  const play = async () => {
    if (!cmd.trim() || busy) return;
    const { result, readOnly, unknown } = resolveSequence(session, { rawCommand: cmd, visibility: 'ACTOR_ONLY' });
    setNote([...readOnly.map((e) => e.narrativeText), unknown.length ? `متوجه نشدم: ${unknown.join(' | ')}` : ''].filter(Boolean).join('\n'));
    if (result) {
      setSession(result.session); setCmd('');
      if (provider !== 'rule_engine') {
        setBusy(true);
        try { setNote(await callAi('game_director', `این نتیجه را داستانی و بدون افزودن واقعیت تازه بازنویسی کن:\n${result.event.narrativeText}`)); }
        catch (e) { setNote((e as Error).message); }
        setBusy(false);
      }
    }
  };
  const analyze = async () => {
    setBusy(true); setNote('');
    try {
      const out = await callAi('scenario_generation', text, { wizardPhase: 'simple_story', example: EXAMPLE });
      const json = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1));
      setDraft({ ...EXAMPLE, ...json });
      setNote('فیلدها پر شدند. بررسی و اصلاح کنید.');
    } catch (e) { setNote(`تحلیل ناموفق: ${(e as Error).message}`); }
    setBusy(false);
  };
  const approve = () => {
    const errors = checkStory(draft);
    if (errors.length) return setNote(errors.join('\n'));
    const sc = buildScenario(draft);
    saveCustomScenario(sc); setScenarios((x) => [...x, sc]); setNote(''); setTab('home');
  };

  const me = session.actors.find((a) => a.kind === 'player');
  const found = session.evidence.filter((e) => e.discoveredBy.length);

  return (
    <div dir="rtl" className="min-h-screen bg-gradient-to-br from-slate-950 via-indigo-950 to-slate-900 text-slate-100 p-3 space-y-3">
      <header className={`${box} flex flex-wrap items-center gap-2`}>
        <b className="text-lg text-amber-300">اتاق فرار · جهان زنده</b>
        <button className={btn} onClick={() => setTab('home')}>سناریوها</button>
        <button className={btn} onClick={() => setTab('play')}>بازی</button>
        <button className={btn} onClick={() => setTab('story')}>افزودن سناریو</button>
        <span className="flex-1" />
        <button className={btn} onClick={() => setSlots(saveToNamedSlot('', session))}>Save</button>
        <select className={`${field} !w-auto`} value="" onChange={(e) => { const s = slots.find((x) => x.id === e.target.value); if (s) { setSession(s.session); setTab('play'); } }}>
          <option value="">Load…</option>{slots.map((s) => <option key={s.id} value={s.id}>{s.scenarioTitle} · نوبت {s.turn}</option>)}
        </select>
        <a className="text-xs underline" href="?classic">رابط کامل قبلی</a>
      </header>
      <details className={box} open>
        <summary>تنظیمات API</summary>
        <div className="grid md:grid-cols-4 gap-2 mt-2">
          <select className={field} value={provider} onChange={(e) => setProvider(e.target.value)}>
            <option value="rule_engine">بدون هوش مصنوعی</option><option value="gemini_lite">Gemini Lite</option><option value="gemini_balanced">Gemini</option><option value="custom_openai">سفارشی / TokenHarbor</option>
          </select>
          <input className={field} dir="ltr" placeholder="endpoint" value={ai.customProvider.endpoint ?? ''} onChange={(e) => setCustom({ endpoint: e.target.value })} />
          <input className={field} dir="ltr" placeholder="model" value={ai.customProvider.modelName ?? ''} onChange={(e) => setCustom({ modelName: e.target.value })} />
          <input className={field} dir="ltr" type="password" placeholder="API key" value={ai.customProvider.apiKey ?? ''} onChange={(e) => setCustom({ apiKey: e.target.value })} />
        </div>
        <button className="text-xs underline mt-1" onClick={() => { setCustom({ endpoint: 'https://tokenharbor.ai/v1/chat/completions' }); setProvider('custom_openai'); }}>استفاده از TokenHarbor</button>
        <div className="flex items-center gap-2 mt-2">
          <button className={btn} disabled={provider === 'rule_engine'} onClick={testAi}>تست اتصال</button>
          <span className="text-sm">{test}</span>
        </div>
      </details>
      {note && <p className={`${box} whitespace-pre-line text-amber-200`}>{note}</p>}

      {picked && session.actors.some((a) => a.id === picked) && <CharacterCard session={session} actor={session.actors.find((a) => a.id === picked)!} meId={me?.id} onClose={() => setPicked(undefined)} />}

      {tab === 'home' ? (
        <main className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {scenarios.map((s) => (
            <article key={s.id} className={`${box} flex flex-col gap-2 hover:border-amber-400/60`}>
              <span className="text-xs text-amber-300">{s.genreLabel}</span>
              <h2 className="font-bold text-lg">{s.title}</h2>
              <p className="text-sm text-slate-300 line-clamp-3 flex-1">{s.subtitle}</p>
              <p className="text-xs text-slate-400">{s.actors.length} شخصیت · {s.locations.length} مکان</p>
              <button className={btn} onClick={() => start(s.id)}>شروع بازی</button>
            </article>
          ))}
        </main>
      ) : tab === 'play' ? (
        <main className="grid lg:grid-cols-[1fr_2fr_1fr] gap-3">
          <aside className="space-y-3">
            <div className={box}>📍 {session.locations.find((l) => l.id === me?.locationId)?.name}<br />نوبت {session.turn} · {session.gameTimeMinutes} دقیقه</div>
            <div className={box}><b>شخصیت‌ها</b>{session.actors.filter((a) => a.id !== me?.id && (a.discoveredByPlayer || (a.active && !a.isHidden))).map((a) => (
              <button key={a.id} className="block w-full text-right text-sm py-1 border-b border-white/5 hover:text-amber-300" onClick={() => setPicked(a.id)}>{a.name} <span className="text-slate-400">· {a.roleTitle}</span></button>
            ))}</div>
          </aside>
          <section className="space-y-2">
            <div className={`${box} h-[55vh] overflow-y-auto space-y-3`}>{session.eventLog.map((e) => <p key={e.id} className="whitespace-pre-line leading-7">{e.narrativeText}</p>)}</div>
            <textarea className={field} value={cmd} onChange={(e) => setCmd(e.target.value)} placeholder="دستور خود را بنویسید…" />
            <button className={`${btn} w-full`} disabled={busy} onClick={play}>اجرا</button>
          </section>
          <aside className="space-y-3">
            <details className={box} open><summary>خلاصهٔ مدارک ({found.length})</summary>{found.map((e) => <p key={e.id} className="text-sm mt-2">• {e.title}: {e.summary}</p>)}</details>
            <details className={box} open><summary>مأموریت‌ها</summary>{(session.directives ?? []).map((d) => <p key={d.id} className="text-sm mt-2">• {d.title} ({d.progressPercent ?? 0}٪)</p>)}</details>
            <details className={box}><summary>آخرین رویدادها</summary>{session.eventLog.slice(-5).map((e) => <p key={e.id} className="text-sm mt-2">• {e.rawCommand ?? e.narrativeText.split('\n')[0]}</p>)}</details>
          </aside>
        </main>
      ) : (
        <main className="space-y-3">
          <div className={box}>
            <p className="text-sm">داستان را آزاد بنویسید: عنوان و مقدمه، مکان‌ها، گروه‌ها و ارزش‌هایشان، شخصیت‌ها (بازیکن و دشمن مشخص باشد) و مدارک. برچسب ارزش‌ها: violence، betrayal، lawbreak، greed، mercy (از ۳- تا ۳+).</p>
            <textarea className={`${field} h-40 mt-2`} value={text} onChange={(e) => setText(e.target.value)} />
            <button className={`${btn} mt-2`} disabled={busy || !text.trim() || provider === 'rule_engine'} onClick={analyze}>{busy ? 'در حال بررسی…' : 'بررسی با هوش مصنوعی'}</button>
          </div>
          <div className={`${box} space-y-2`}>
            <input className={field} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
            <textarea className={field} value={draft.intro} onChange={(e) => setDraft({ ...draft, intro: e.target.value })} />
            {(Object.keys(KEYS) as (keyof typeof KEYS)[]).map((list) => {
              const rows = draft[list] as Record<string, string>[];
              const update = (next: Record<string, string>[]) => setDraft({ ...draft, [list]: next });
              return (
                <div key={list}>
                  <b>{LABEL[list]}</b>
                  {rows.map((row, i) => (
                    <div key={i} className="flex flex-wrap gap-1 mt-1">
                      {KEYS[list].map((k) => <input key={k} className={`${field} !w-auto flex-1`} placeholder={LABEL[k]} title={LABEL[k]} value={row[k] ?? ''} onChange={(e) => update(rows.map((r, j) => (j === i ? { ...r, [k]: e.target.value } : r)))} />)}
                      <button onClick={() => update(rows.filter((_, j) => j !== i))}>✕</button>
                    </div>
                  ))}
                  <button className="text-xs underline" onClick={() => update([...rows, {}])}>+ افزودن</button>
                </div>
              );
            })}
            <button className={btn} onClick={approve}>تأیید و شروع بازی</button>
          </div>
        </main>
      )}
    </div>
  );
}
