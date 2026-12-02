import { describe, expect, it } from 'vitest';
import {
  EULISA_WARN_MS, anonymisationHints, buildUnits, daysUntil, eulisaCases, eulisaSets, eulisaUnits, phraseGroups, rubricMax, remainingMs,
  shortQuestions, taskScore, timeStrategy, timerPhase, unitScore, wordCount, wordLimitFromPrompt, wordStatus,
} from './eulisa';
import { frmcqPool, packages, parseLesson } from './data';
import { DEFAULT_PACKAGE, PACKAGE_ORDER } from './examConfig';
import { typesOf } from './state';

describe('Wörter und Limit', () => {
  it('zählt Wörter', () => {
    expect(wordCount('')).toBe(0);
    expect(wordCount('  one two\nthree  ')).toBe(3);
  });
  it('Limit-Status', () => {
    expect(wordStatus(550, 550)).toBe('ok');
    expect(wordStatus(551, 550)).toBe('over');
    expect(wordStatus(1000, undefined)).toBe('none');
  });
  it('liest das Limit aus dem Aufgabentext', () => {
    expect(wordLimitFromPrompt('Write the note (max. 600 words): (1) ...')).toBe(600);
    expect(wordLimitFromPrompt('maximum 350 words')).toBe(350);
    expect(wordLimitFromPrompt('Describe (1) the approach')).toBeUndefined();
  });
});

describe('Timer', () => {
  const start = 1_000_000;
  it('Restzeit und Phase', () => {
    expect(remainingMs(start, 60, start)).toBe(60 * 60_000);
    expect(timerPhase(60 * 60_000)).toBe('ok');
    expect(timerPhase(EULISA_WARN_MS + 1)).toBe('ok');
    expect(timerPhase(EULISA_WARN_MS)).toBe('warn');
    expect(timerPhase(1)).toBe('warn');
    expect(timerPhase(0)).toBe('done');
    expect(timerPhase(remainingMs(start, 60, start + 61 * 60_000))).toBe('done');
  });
  it('Tage bis zum Test', () => {
    expect(daysUntil('2026-12-22T09:00:00+01:00', Date.parse('2026-12-02T09:00:00+01:00'))).toBe(20);
    expect(daysUntil('2026-12-22T09:00:00+01:00', Date.parse('2027-01-01T00:00:00Z'))).toBe(0);
  });
});

describe('Selbstbewertung', () => {
  const rubric = { A: 20, B: 30, C: 50 };
  it('gewichtete Summe in Prozent', () => {
    expect(rubricMax(rubric)).toBe(100);
    expect(taskScore(rubric, { A: 100, B: 100, C: 100 })).toBe(100);
    expect(taskScore(rubric, { A: 0, B: 0, C: 0 })).toBe(0);
    expect(taskScore(rubric, { A: 50, B: 50, C: 50 })).toBe(50);
    expect(taskScore(rubric, { A: 100, B: 0, C: 80 })).toBe(60);
  });
  it('begrenzt auf 0 bis 100 und normiert auf die Gewichte', () => {
    expect(taskScore(rubric, { A: 500, B: -5, C: 0 })).toBe(20);
    expect(taskScore({ X: 10, Y: 10 }, { X: 100, Y: 0 })).toBe(50);
    expect(taskScore({}, {})).toBe(0);
  });
  it('Set-Gesamtwert gewichtet nach Zeit', () => {
    expect(unitScore([{ minutes: 35 }, { minutes: 25 }], [100, 0])).toBe(58.3);
    expect(unitScore([{ minutes: 60 }], [85])).toBe(85);
    expect(unitScore([], [])).toBe(0);
  });
});

describe('Anonymisierungs-Heuristik', () => {
  const texts = (s: string) => anonymisationHints(s).map((h) => h.text);
  it('findet Firmen, Orte und Hochschulen', () => {
    expect(texts('I worked at Accenture and Siemens AG.')).toEqual(expect.arrayContaining(['Accenture', 'Siemens AG']));
    expect(texts('The team in Tallinn and Germany agreed.')).toEqual(expect.arrayContaining(['Tallinn', 'Germany']));
    expect(anonymisationHints('I studied at the University of Heidelberg.').some((h) => h.kind === 'Hochschule')).toBe(true);
    expect(anonymisationHints('Acme Consulting delivered late.').some((h) => h.kind === 'Firma')).toBe(true);
  });
  it('findet unbekannte großgeschriebene Wörter mitten im Satz', () => {
    expect(texts('We then asked Zorblax to repair it.')).toContain('Zorblax');
  });
  it('lässt übliche Begriffe und Satzanfänge in Ruhe', () => {
    const ok = 'Purpose: this note asks the Steering Committee to decide. The Agency and the Member States agree. I recommend Option B under the Financial Regulation. We use PM² and MoSCoW; the RAG status is red. eu-LISA runs SIS and VIS.';
    expect(texts(ok)).toEqual([]);
    expect(texts('1. Assessment\nThe data show a breach. Quality is the threat.')).toEqual([]);
  });
  it('meldet Teilstrings nicht zusätzlich', () => {
    expect(texts('We hired Siemens AG for it.')).toEqual(['Siemens AG']);
  });
  it('meldet Mehrfachtreffer einmal', () => {
    expect(texts('Berlin is far. We met in Berlin and Berlin again.')).toEqual(['Berlin']);
  });
  it('Musterantworten enthalten keine Treffer der Kategorien Firma, Ort, Hochschule', () => {
    for (const u of eulisaUnits) for (const t of u.tasks) {
      const bad = anonymisationHints(t.model ?? '').filter((h) => h.kind !== 'Name?');
      expect(bad, `${t.id}`).toEqual([]);
    }
  });
});

describe('Daten der Probeprüfung', () => {
  it('6 Sets und 4 Fallstudien, 7 Kurzfragen', () => {
    expect(eulisaSets).toHaveLength(6);
    expect(eulisaCases).toHaveLength(4);
    expect(shortQuestions).toHaveLength(7);
    expect(new Set(eulisaUnits.map((u) => u.id)).size).toBe(10);
  });
  it('Sets dauern 60 Minuten, Aufgaben haben Prompt, Punkte und Gewichte (100)', () => {
    for (const s of eulisaSets) expect(s.minutes).toBe(60);
    for (const u of eulisaUnits) for (const t of u.tasks) {
      expect(t.prompt.length).toBeGreaterThan(100);
      expect(t.points.length).toBeGreaterThan(3);
      expect(rubricMax(t.rubric)).toBe(100);
    }
    for (const s of eulisaSets) expect(s.tasks.reduce((a, t) => a + t.minutes, 0)).toBe(60);
  });
  it('Sets haben Musterantwort und Wortlimit, Fall 1 liest 600 aus dem Text', () => {
    for (const s of eulisaSets) for (const t of s.tasks) { expect(t.model).toBeTruthy(); expect(t.wordLimit).toBeGreaterThan(300); }
    expect(eulisaCases[0].tasks[0].wordLimit).toBe(600);
    expect(eulisaCases[1].tasks[0].wordLimit).toBeUndefined();
  });
  it('buildUnits mappt die Felder', () => {
    const u = buildUnits({ pruefungssets: [{ id: 'S', titel: 'T', gesamt_min: 60, aufgaben: [{ id: 'S-A1', zeit_min: 60, wortlimit: 10, prompt: 'p', erwartete_punkte: ['x'], musterantwort: 'm', bewertung: { a: 100 }, fallen: ['f'] }] }] }, { fallstudien: [] });
    expect(u.sets[0].tasks[0]).toMatchObject({ id: 'S-A1', wordLimit: 10, model: 'm', points: ['x'], traps: ['f'] });
  });
  it('Bausteine und Zeitplan', () => {
    expect(phraseGroups.length).toBeGreaterThan(5);
    expect(timeStrategy.variante_2_aufgaben.at(-1)!.bis_min).toBe(60);
    expect(timeStrategy.variante_1_szenario_4_teilfragen.at(-1)!.bis_min).toBe(60);
  });
});

describe('Paket eulisa-pm', () => {
  const pkg = packages.find((p) => p.id === 'eulisa-pm')!;
  it('ist Standard und steht vorn', () => {
    expect(DEFAULT_PACKAGE).toBe('eulisa-pm');
    expect(PACKAGE_ORDER[0]).toBe('eulisa-pm');
    expect(pkg.title).toBe('eu-LISA IT Officer PM (AD5)');
    expect(pkg.grade).toBe('AD 5');
    expect(typesOf(pkg)).toEqual(['frmcq']);
  });
  it('30 MC-Fragen im FRMCQ-Format', () => {
    const pool = frmcqPool('eulisa-pm');
    expect(pool).toHaveLength(30);
    expect(new Set(pool.map((q) => q.id)).size).toBe(30);
    const areas = new Set(pkg.areas.map((a) => a.id));
    for (const q of pool) {
      expect(areas.has(q.area), q.id).toBe(true);
      expect(q.options).toHaveLength(4);
      expect(new Set(q.options).size).toBe(4);
      expect(q.answer).toBeGreaterThanOrEqual(0);
      expect(q.answer).toBeLessThan(4);
      expect(q.explanation.length).toBeGreaterThan(10);
      expect(q.source?.title).toBeTruthy();
    }
    for (const a of pkg.areas) expect(pool.some((q) => q.area === a.id), a.id).toBe(true);
  });
  it('Lösungen bleiben inhaltlich richtig (Stichproben nach dem Mischen)', () => {
    const pool = frmcqPool('eulisa-pm');
    const by = (frag: string) => pool.find((q) => q.question.includes(frag))!;
    expect(by('four phases').options[by('four phases').answer]).toBe('Initiating, Planning, Executing, Closing');
    expect(by('CPI').options[by('CPI').answer]).toBe('0.80 – over budget');
    expect(by('EAC').options[by('EAC').answer]).toBe('2.5 M');
    expect(by('NOT managed').options[by('NOT managed').answer]).toContain('Europol');
    expect(by('2018/1725') ?? by('personal data processing')).toBeTruthy();
  });
  it('Antworten sind über die Positionen verteilt', () => {
    const pool = frmcqPool('eulisa-pm');
    for (let k = 0; k < 4; k++) expect(pool.filter((q) => q.answer === k).length, `Position ${k}`).toBeGreaterThanOrEqual(3);
  });
});

describe('Lektionen der Gruppe eulisa-pm', () => {
  it('parseLesson liest die Gruppe', () => {
    const l = parseLesson('/x/eulisa-00-leitfaden.md', '---\ntitle: Leitfaden\ngroup: eulisa-pm\norder: 0\n---\n# Hallo');
    expect(l.group).toBe('eulisa-pm');
    expect(l.slug).toBe('eulisa-00-leitfaden');
  });
});
