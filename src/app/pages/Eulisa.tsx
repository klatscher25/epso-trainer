import { useEffect, useRef, useState } from 'preact/hooks';
import { Page } from '../components/Page';
import { go, useRoute } from '../routes';
import { useEvents, useKV } from '../state';
import { addEvent, getKV, setKV } from '../store';
import { formatRemaining } from '../timer';
import {
  EULISA_TARGET_PCT, EULISA_TEST_DATE, anonymisationHints, daysUntil, eulisaCases, eulisaRules, eulisaSets, eulisaUnit, phraseGroups, rubricMax,
  remainingMs, shortQuestions, taskScore, timeStrategy, timerPhase, unitScore, wordCount, wordStatus, type EulisaTask, type EulisaUnit,
} from '../eulisa';

interface Run {
  startedAt: number; texts: Record<string, string>; notes: string; active: string; submittedAt?: number;
  ticks?: Record<string, boolean[]>; pct?: Record<string, Record<string, number>>; saved?: boolean; gone?: boolean;
}
const runKey = (id: string) => `eulisa:run:${id}`;
const loadRun = (id: string): Run | null => { const r = getKV<Run>(runKey(id)); return r && !r.gone && r.startedAt ? r : null; };
const saveRun = (id: string, r: Run) => setKV(runKey(id), r);
const dropRun = (id: string) => setKV(runKey(id), { gone: true });

export function Eulisa() {
  const { segs } = useRoute();
  if (segs[1] === 'ref') return <Reference />;
  if (segs[1] === 'short') return <ShortList />;
  const unit = segs[1] === 'set' && segs[2] ? eulisaUnit(segs[2]) : undefined;
  if (unit) return <UnitView key={unit.id} unit={unit} />;
  return <UnitList />;
}

/* ---------- Liste ---------- */
function UnitList() {
  const events = useEvents();
  const best = (id: string) => { const t = events.filter((e) => e.kind === 'eulisa' && e.payload.unitId === id).map((e) => e.payload.total as number); return t.length ? Math.max(...t) : null; };
  const status = (u: EulisaUnit) => { const r = loadRun(u.id); return r ? (r.submittedAt ? 'abgegeben' : 'läuft') : ''; };
  useKV('eulisa:list', null);
  const row = (u: EulisaUnit) => {
    const b = best(u.id), s = status(u);
    return (
      <button key={u.id} class="tile wide-tile" data-testid={`eul-unit-${u.id}`} onClick={() => go('eulisa/set/' + u.id)}>
        <b>{u.id.replace('SET-', 'Set ').replace('CASE-', 'Fall ')}: {u.title}</b>
        <span class="muted small">{u.tasks.length} Aufgabe{u.tasks.length === 1 ? '' : 'n'} · {u.minutes} Min.{s ? ` · ${s}` : ''}{b !== null ? ` · Bestwert ${b} %` : ''}</span>
      </button>
    );
  };
  return (
    <Page title="Probeprüfung (60 Min.)">
      <div class="card small">
        <p>Remote-Schreibtest <b>22.12.2026</b> (noch {daysUntil(EULISA_TEST_DATE, Date.now())} Tage), Englisch, 60 Minuten, ohne Hilfsmittel; Plattform TestReach mit Notizblock. Vermutlich <b>2 offene Aufgaben</b> (ca. 35 + 25 Min.).</p>
        <p class="muted">Das Format ist eine Annahme, keine Originalprüfung. Ein Set = ein Timer für alle Aufgaben. Keine Namen von Firmen, Hochschulen, Orten oder Arbeitgebern schreiben.</p>
      </div>
      <h2>Sets (6 × 60 Min.)</h2>
      {eulisaSets.map(row)}
      <h2>Einzelaufgaben (Fallstudien)</h2>
      {eulisaCases.map(row)}
      <h2>Mehr</h2>
      <button class="tile wide-tile" data-testid="eul-short" onClick={() => go('eulisa/short')}><b>Kurzfragen ({shortQuestions.length})</b><span class="muted small">Mündlich/kurz beantworten, Kernpunkte zum Aufdecken</span></button>
      <button class="tile wide-tile" data-testid="eul-ref" onClick={() => go('eulisa/ref')}><b>Formulierungen &amp; Zeitplan</b><span class="muted small">Antwort-Bausteine, Zeitstrategie, Regeln</span></button>
    </Page>
  );
}

/* ---------- Ablauf je Set ---------- */
function UnitView({ unit }: { unit: EulisaUnit }) {
  useKV(runKey(unit.id), null); // re-render bei Änderungen
  const run = loadRun(unit.id);
  if (!run) return <Intro unit={unit} />;
  if (!run.submittedAt) return <Runner unit={unit} run={run} />;
  return <Result unit={unit} run={run} />;
}

function Intro({ unit }: { unit: EulisaUnit }) {
  return (
    <Page title={unit.title} back="eulisa">
      <div class="card">
        <b>{unit.kind === 'set' ? 'Set' : 'Einzelaufgabe'} · {unit.minutes} Minuten gesamt</b>
        <ul class="small">{unit.tasks.map((t) => <li key={t.id}>{t.title}: ca. {t.minutes} Min.{t.wordLimit ? `, max. ${t.wordLimit} Wörter` : ''}</li>)}</ul>
        <p class="muted small">Ein Timer für alle Aufgaben, Wechsel per Reiter. Notizblock für die Gliederung, keine Rechtschreibprüfung, Entwurf wird lokal gespeichert. Bei 0 wird automatisch abgegeben.</p>
      </div>
      {eulisaRules.length ? <ul class="small">{eulisaRules.map((r) => <li key={r}>{r}</li>)}</ul> : null}
      <button class="btn primary wide" data-testid="eul-start" onClick={() => saveRun(unit.id, { startedAt: Date.now(), texts: {}, notes: '', active: unit.tasks[0].id })}>Start ({unit.minutes} Min.)</button>
    </Page>
  );
}

function Runner({ unit, run }: { unit: EulisaUnit; run: Run }) {
  const [texts, setTexts] = useState<Record<string, string>>(run.texts);
  const [notes, setNotes] = useState(run.notes);
  const [active, setActive] = useState(unit.tasks.find((t) => t.id === run.active) ? run.active : unit.tasks[0].id);
  const [showNotes, setShowNotes] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [now, setNow] = useState(Date.now());
  const cur = useRef({ texts, notes, active }); cur.current = { texts, notes, active };
  const done = useRef(false);
  const left = remainingMs(run.startedAt, unit.minutes, now);
  const phase = timerPhase(left);
  const task = unit.tasks.find((t) => t.id === active)!;
  const text = texts[active] ?? '';
  const words = wordCount(text);
  const ws = wordStatus(words, task.wordLimit);

  const persist = (extra: Partial<Run> = {}) => saveRun(unit.id, { ...run, ...cur.current, ...extra });
  const submit = () => {
    if (done.current) return; done.current = true;
    persist({ submittedAt: Math.min(Date.now(), run.startedAt + unit.minutes * 60_000) });
  };
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, []);
  useEffect(() => { if (left <= 0) submit(); }, [left <= 0]);
  useEffect(() => {
    const t = setTimeout(() => { if (!done.current) persist(); }, 600);
    return () => clearTimeout(t);
  }, [texts, notes, active]);
  useEffect(() => {
    const f = () => { if (!done.current) persist(); };
    addEventListener('pagehide', f); document.addEventListener('visibilitychange', f);
    return () => { removeEventListener('pagehide', f); document.removeEventListener('visibilitychange', f); };
  }, []);

  return (
    <div class="page essay-page eul-run">
      <div class="essay-bar eul-bar">
        <span class={`essay-timer ${phase !== 'ok' ? 'warn' : ''}`} data-testid="eul-timer">{formatRemaining(left)}</span>
        <span class={`essay-words ${ws === 'over' ? 'over' : ws === 'ok' ? 'okw' : ''}`} data-testid="eul-words">{words} Wörter{task.wordLimit ? <small> (max. {task.wordLimit})</small> : null}</span>
        <button class="btn small ghost" data-testid="eul-toggle-notes" aria-pressed={showNotes} onClick={() => setShowNotes(!showNotes)}>Notizblock</button>
      </div>
      {phase === 'warn' && !dismissed ? (
        <div class="eul-warn" role="alert" data-testid="eul-warn">Noch 5 Minuten. Empfehlung und nächste Schritte nicht vergessen.
          <button class="btn small ghost" onClick={() => setDismissed(true)}>OK</button></div>
      ) : null}
      {unit.tasks.length > 1 ? (
        <div class="chips eul-tabs" role="tablist">
          {unit.tasks.map((t, i) => (
            <button key={t.id} role="tab" aria-selected={t.id === active} class={`chip-btn ${t.id === active ? 'on' : ''}`} data-testid={`eul-tab-${i + 1}`} onClick={() => setActive(t.id)}>
              Aufgabe {i + 1}{wordCount(texts[t.id] ?? '') ? ' ✓' : ''}
            </button>
          ))}
        </div>
      ) : null}
      {showNotes ? (
        <div class="eul-notes">
          <label class="muted small" for="eul-notes-ta">Notizblock (wird nicht bewertet)</label>
          <textarea id="eul-notes-ta" class="inp eul-notes-ta" data-testid="eul-notes" lang="en" spellcheck={false} autoCorrect="off" autocapitalize="off"
            placeholder="Outline, calculations…" value={notes} onInput={(e) => setNotes((e.target as HTMLTextAreaElement).value)} />
        </div>
      ) : null}
      <div class="eul-prompt card" data-testid="eul-prompt">
        <b>{task.title}</b> <span class="muted small">· ca. {task.minutes} Min.{task.wordLimit ? ` · max. ${task.wordLimit} Wörter` : ''}</span>
        <p class="essay-task" lang="en">{task.prompt}</p>
      </div>
      <textarea
        class="essay-editor" data-testid="eul-editor" lang="en" spellcheck={false} autoCorrect="off" autocapitalize="off"
        placeholder="Write your answer here…" value={text} onInput={(e) => setTexts({ ...texts, [active]: (e.target as HTMLTextAreaElement).value })}
      />
      <div class="essay-foot">
        {confirming ? (
          <div class="modal-actions">
            <button class="btn ghost" onClick={() => setConfirming(false)}>Weiter schreiben</button>
            <button class="btn primary" data-testid="eul-confirm" onClick={submit}>Ja, abgeben</button>
          </div>
        ) : <button class="btn primary wide" data-testid="eul-submit" onClick={() => setConfirming(true)}>Abgeben</button>}
      </div>
    </div>
  );
}

/* ---------- Auswertung ---------- */
function Result({ unit, run }: { unit: EulisaUnit; run: Run }) {
  const [ticks, setTicks] = useState<Record<string, boolean[]>>(run.ticks ?? {});
  const [pct, setPct] = useState<Record<string, Record<string, number>>>(run.pct ?? {});
  const persist = (t = ticks, p = pct) => saveRun(unit.id, { ...run, ticks: t, pct: p });
  const pctOf = (t: EulisaTask) => Object.fromEntries(Object.keys(t.rubric).map((k) => [k, pct[t.id]?.[k] ?? 50]));
  const scores = unit.tasks.map((t) => taskScore(t.rubric, pctOf(t)));
  const total = unitScore(unit.tasks, scores);
  const used = Math.max(1, Math.round(((run.submittedAt ?? run.startedAt) - run.startedAt) / 60000));
  const saveResult = () => {
    addEvent('eulisa', {
      unitId: unit.id, title: unit.title, at: Date.now(), minutes: used, total, selfAssessed: true,
      tasks: unit.tasks.map((t, i) => ({ id: t.id, words: wordCount(run.texts[t.id] ?? ''), limit: t.wordLimit ?? null, score: scores[i], ticked: (ticks[t.id] ?? []).filter(Boolean).length, points: t.points.length })),
    });
    saveRun(unit.id, { ...run, ticks, pct, saved: true });
  };
  return (
    <Page title={unit.title} back="eulisa" wide>
      <div class="card eul-total" data-testid="eul-result">
        <div class="row"><b>Gesamt (Selbstbewertung)</b><b data-testid="eul-total">{total} %</b></div>
        <div class="small"><b class={total >= EULISA_TARGET_PCT ? 'pass' : 'fail'}>{total >= EULISA_TARGET_PCT ? `Ziel erreicht (≥ ${EULISA_TARGET_PCT} %)` : `Ziel ${EULISA_TARGET_PCT} % noch nicht erreicht`}</b> · {used} Min. gebraucht von {unit.minutes}</div>
        <p class="muted small">Erst die eigene Antwort lesen, dann ehrlich bewerten. Musterantworten nicht auswendig lernen, sondern Struktur und Bausteine.</p>
      </div>
      {unit.tasks.map((t, i) => (
        <TaskResult key={t.id} n={i + 1} task={t} text={run.texts[t.id] ?? ''} ticks={ticks[t.id] ?? []} pct={pctOf(t)} score={scores[i]}
          onTick={(j) => { const arr = t.points.map((_, k) => (k === j ? !(ticks[t.id] ?? [])[k] : !!(ticks[t.id] ?? [])[k])); const n = { ...ticks, [t.id]: arr }; setTicks(n); persist(n, pct); }}
          onPct={(k, v) => setPct({ ...pct, [t.id]: { ...pctOf(t), [k]: v } })}
          onPctDone={() => persist(ticks, pct)} />
      ))}
      {run.notes.trim() ? <details class="card"><summary>Dein Notizblock</summary><p class="essay-text">{run.notes}</p></details> : null}
      <button class="btn primary wide" data-testid="eul-save" disabled={!!run.saved} onClick={saveResult}>{run.saved ? 'Im Fortschritt gespeichert ✓' : 'Ergebnis im Fortschritt speichern'}</button>
      <button class="btn wide ghost" data-testid="eul-again" onClick={() => dropRun(unit.id)}>Neu üben</button>
    </Page>
  );
}

function TaskResult({ n, task, text, ticks, pct, score, onTick, onPct, onPctDone }: {
  n: number; task: EulisaTask; text: string; ticks: boolean[]; pct: Record<string, number>; score: number;
  onTick: (j: number) => void; onPct: (k: string, v: number) => void; onPctDone: () => void;
}) {
  const words = wordCount(text);
  const ws = wordStatus(words, task.wordLimit);
  const hints = anonymisationHints(text);
  const got = ticks.filter(Boolean).length;
  const max = rubricMax(task.rubric);
  return (
    <section class="eul-task" data-testid={`eul-result-${n}`}>
      <h2>Aufgabe {n}: {task.title}</h2>
      <details class="card"><summary>Aufgabenstellung</summary><p class="essay-task" lang="en">{task.prompt}</p></details>
      <div class="eul-cmp">
        <div class="card">
          <div class="row"><b>Deine Antwort</b><span class={`small ${ws === 'over' ? 'fail' : 'muted'}`} data-testid={`eul-wc-${n}`}>{words} Wörter{task.wordLimit ? ` / max. ${task.wordLimit}${ws === 'over' ? ' (Limit überschritten)' : ''}` : ''}</span></div>
          <p class="essay-text" data-testid={`eul-answer-${n}`}>{text || '(leer)'}</p>
        </div>
        <div class="card">
          <div class="row"><b>Musterantwort</b>{task.model ? <span class="muted small">{wordCount(task.model)} Wörter</span> : null}</div>
          {task.model ? <p class="essay-text" lang="en" data-testid={`eul-model-${n}`}>{task.model}</p> : <p class="muted small">Zu dieser Aufgabe gibt es keine Musterantwort. Nutze die erwarteten Punkte unten.</p>}
        </div>
      </div>

      <div class="card" data-testid={`eul-anon-${n}`}>
        <b>Anonymisierungs-Check</b> <span class="muted small">(Heuristik, kein Beweis)</span>
        {hints.length === 0 ? <p class="small pass">Keine auffälligen Namen gefunden. Trotzdem selbst noch einmal lesen.</p> : (
          <>
            <p class="small fail">Mögliche Namen prüfen und streichen:</p>
            <p>{hints.map((h) => <span key={h.text} class="chip anon">{h.text} <small>({h.kind})</small></span>)}</p>
          </>
        )}
      </div>

      <div class="card">
        <div class="row"><b>Erwartete Punkte</b><span class="muted small" data-testid={`eul-ticked-${n}`}>{got} / {task.points.length}</span></div>
        {task.points.map((p, j) => (
          <label class="check" key={j}><input type="checkbox" checked={!!ticks[j]} data-testid={`eul-tick-${n}-${j}`} onChange={() => onTick(j)} /> <span>{p}</span></label>
        ))}
      </div>

      <div class="card">
        <div class="row"><b>Bewertung</b><b data-testid={`eul-score-${n}`}>{score} %</b></div>
        {Object.entries(task.rubric).map(([k, w]) => (
          <div class="anchor" key={k}>
            <div class="row small"><span>{k} <span class="muted">(Gewicht {w})</span></span><b class="nowrap">{Math.round((w * pct[k]) / 100 * 10) / 10} / {w}</b></div>
            <input type="range" min={0} max={100} step={5} value={pct[k]} aria-label={k} data-testid={`eul-pct-${n}-${k.split(/\W/)[0]}`}
              onInput={(e) => onPct(k, Number((e.target as HTMLInputElement).value))} onChange={onPctDone} />
          </div>
        ))}
        <p class="muted small">Gewichte zusammen {max} Punkte; Regler = erreichter Anteil je Dimension.</p>
      </div>

      {task.traps.length ? (
        <div class="card"><b>Typische Fallen</b><ul class="small">{task.traps.map((f) => <li key={f}>{f}</li>)}</ul></div>
      ) : null}
    </section>
  );
}

/* ---------- Kurzfragen ---------- */
function ShortList() {
  return (
    <Page title="Kurzfragen" back="eulisa">
      <p class="muted small">Erst selbst in 3 bis 5 Sätzen antworten (laut oder schriftlich), dann die Kernpunkte aufdecken und abgleichen.</p>
      {shortQuestions.map((q, i) => (
        <div class="card" key={q.id} data-testid={`eul-sq-${i + 1}`}>
          <b>{q.id}</b>
          <p lang="en">{q.question}</p>
          <details><summary data-testid={`eul-sq-reveal-${i + 1}`}>Kernpunkte aufdecken</summary>
            <ul class="small">{q.core.map((c) => <li key={c}>{c}</li>)}</ul>
          </details>
        </div>
      ))}
    </Page>
  );
}

/* ---------- Formulierungen & Zeitplan ---------- */
function Steps({ steps }: { steps: { von_min: number; bis_min: number; aktion: string }[] }) {
  return <ul class="list eul-steps">{steps.map((s) => <li key={s.von_min}><b>{s.von_min}–{s.bis_min} Min.</b> <span>{s.aktion}</span></li>)}</ul>;
}
function Reference() {
  return (
    <Page title="Formulierungen & Zeitplan" back="eulisa">
      <h2 class="first">Zeitplan</h2>
      <div class="card"><b>Grundregel:</b> {timeStrategy.grundregel}</div>
      <h3>2 Aufgaben (35 + 25 Min.)</h3>
      <Steps steps={timeStrategy.variante_2_aufgaben} />
      <h3>1 Szenario mit 4 Teilfragen</h3>
      <Steps steps={timeStrategy.variante_1_szenario_4_teilfragen} />
      <div class="card"><b>Wenn die Zeit knapp wird:</b> {timeStrategy.wenn_zeit_knapp}</div>
      <h2>Regeln</h2>
      <ul class="small">{eulisaRules.map((r) => <li key={r}>{r}</li>)}</ul>
      <h2>Antwort-Bausteine</h2>
      {phraseGroups.map((g) => (
        <div class="card" key={g.gruppe} data-testid="eul-phrase-group">
          <b>{g.gruppe}</b>
          <ul class="small" lang="en">{g.zeilen.map((z) => <li key={z}>{z}</li>)}</ul>
        </div>
      ))}
    </Page>
  );
}
