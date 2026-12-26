import { useState } from 'react';
import { newSaga, playTurn } from './engine/saga';

export default function SagaPlay() {
  const [s, setS] = useState(() => newSaga());
  const [cmd, setCmd] = useState('');
  const send = () => { if (cmd.trim()) { setS(playTurn(s, cmd)); setCmd(''); } };
  return (
    <div dir="rtl" className="min-h-screen bg-stone-950 text-stone-100 p-4 max-w-2xl mx-auto space-y-3">
      <h1 className="text-xl font-bold">سرزمین سه تاج</h1>
      <p className="text-sm text-amber-300">جان {s.hp} · سپاه {s.army} · وفاداری {s.loyalty} · نیکی {s.good} · خطر {s.threat}</p>
      {s.log.map((line, i) => <p key={i}>{line}</p>)}
      <textarea className="w-full rounded p-2 bg-stone-800" value={cmd} onChange={(e) => setCmd(e.target.value)}
        placeholder="رئیس قبیله را مست کن، بعد رئیس قبیله را بکش" />
      <button className="rounded bg-amber-600 px-4 py-2" onClick={send} disabled={!!s.ending}>اجرا</button>
      <button className="px-4 py-2" onClick={() => setS(newSaga())}>از نو</button>
    </div>
  );
}
