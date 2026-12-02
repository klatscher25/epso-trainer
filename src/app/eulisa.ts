/**
 * eu-LISA-Paket (IT Officer PM, AD5): Probeprüfungen mit einem Timer je Set, freie Antworten, Selbstbewertung.
 * Reine Logik (testbar) plus Laden der JSON-Daten. Das Prüfungsformat (2 offene Aufgaben, 60 Min.) ist eine Annahme,
 * MC ist nicht bestätigt: die 30 MC-Fragen sind nur ein Wissens-Drill.
 */
import setsJson from '../../data/eulisa/pruefungssets.json';
import bankJson from '../../data/eulisa/fallstudien.json';
import { wordCount } from './essay';

export { wordCount };
export const EULISA_PKG = 'eulisa-pm';
export const EULISA_TEST_DATE = '2026-12-22T09:00:00+01:00';
/** Zielmarke der Selbstbewertung in Prozent */
export const EULISA_TARGET_PCT = 85;
export const EULISA_WARN_MS = 5 * 60 * 1000;

export interface EulisaTask {
  id: string; title: string; minutes: number; wordLimit?: number; criteria: string[];
  prompt: string; points: string[]; model?: string; rubric: Record<string, number>; traps: string[];
}
export interface EulisaUnit {
  id: string; title: string; kind: 'set' | 'case'; minutes: number; format?: string; tasks: EulisaTask[];
}
export interface ShortQuestion { id: string; question: string; core: string[]; criteria: string[] }
export interface PhraseGroup { gruppe: string; zeilen: string[] }
export interface TimeStep { von_min: number; bis_min: number; aktion: string }

/** „max. 600 words“ im Aufgabentext → 600 */
export function wordLimitFromPrompt(prompt: string): number | undefined {
  const m = prompt.match(/max(?:imum|\.)?\s*(\d{2,4})\s*words/i);
  return m ? Number(m[1]) : undefined;
}

export function buildUnits(sets: any, bank: any): { sets: EulisaUnit[]; cases: EulisaUnit[] } {
  const toTask = (a: any): EulisaTask => ({
    id: a.id, title: a.titel ?? a.id, minutes: a.zeit_min, wordLimit: a.wortlimit ?? wordLimitFromPrompt(a.prompt ?? ''),
    criteria: a.kriterien ?? [], prompt: a.prompt, points: a.erwartete_punkte ?? [], model: a.musterantwort || undefined,
    rubric: a.bewertung ?? {}, traps: a.fallen ?? [],
  });
  return {
    sets: (sets.pruefungssets as any[]).map((s) => ({ id: s.id, title: s.titel, kind: 'set', minutes: s.gesamt_min, format: s.format, tasks: s.aufgaben.map(toTask) })),
    cases: (bank.fallstudien as any[]).map((c) => ({ id: c.id, title: c.titel, kind: 'case', minutes: c.zeit_min, tasks: [toTask(c)] })),
  };
}

const built = buildUnits(setsJson, bankJson);
export const eulisaSets = built.sets;
export const eulisaCases = built.cases;
export const eulisaUnits: EulisaUnit[] = [...built.sets, ...built.cases];
export const eulisaUnit = (id: string) => eulisaUnits.find((u) => u.id === id);

export const shortQuestions: ShortQuestion[] = (bankJson.kurzfragen as any[]).map((q) => ({ id: q.id, question: q.frage, core: q.kernpunkte, criteria: q.kriterien ?? [] }));
export const phraseGroups: PhraseGroup[] = (setsJson as any).antwort_bausteine;
export const timeStrategy = (setsJson as any).zeitstrategie as {
  grundregel: string; variante_2_aufgaben: TimeStep[]; variante_1_szenario_4_teilfragen: TimeStep[]; wenn_zeit_knapp: string;
};
export const eulisaRules: string[] = (setsJson as any).meta?.regeln ?? [];

/* ---------- Timer ---------- */
export const remainingMs = (startedAt: number, minutes: number, now: number) => startedAt + minutes * 60_000 - now;
export type TimerPhase = 'ok' | 'warn' | 'done';
export const timerPhase = (leftMs: number): TimerPhase => (leftMs <= 0 ? 'done' : leftMs <= EULISA_WARN_MS ? 'warn' : 'ok');

export function daysUntil(iso: string, now: number): number {
  return Math.max(0, Math.ceil((Date.parse(iso) - now) / 86_400_000));
}

/* ---------- Wörter ---------- */
export type WordStatus = 'none' | 'ok' | 'over';
export const wordStatus = (words: number, limit?: number): WordStatus => (limit === undefined ? 'none' : words > limit ? 'over' : 'ok');

/* ---------- Selbstbewertung ---------- */
export const rubricMax = (rubric: Record<string, number>) => Object.values(rubric).reduce((a, b) => a + b, 0);
/** Punkte je Dimension = Gewicht × Prozent/100; Summe in Prozent der Gesamtgewichte (0–100, eine Nachkommastelle). */
export function taskScore(rubric: Record<string, number>, pct: Record<string, number>): number {
  const max = rubricMax(rubric);
  if (!max) return 0;
  const got = Object.entries(rubric).reduce((s, [k, w]) => s + (w * Math.min(100, Math.max(0, pct[k] ?? 0))) / 100, 0);
  return Math.round((got / max) * 1000) / 10;
}
/** Gesamtwert eines Sets: Mittel der Aufgaben, gewichtet nach empfohlener Zeit. */
export function unitScore(tasks: { minutes: number }[], scores: number[]): number {
  const w = tasks.reduce((s, t) => s + t.minutes, 0);
  if (!w) return 0;
  return Math.round((tasks.reduce((s, t, i) => s + t.minutes * (scores[i] ?? 0), 0) / w) * 10) / 10;
}

/* ---------- Anonymisierung (Heuristik) ---------- */
export type HintKind = 'Firma' | 'Ort' | 'Hochschule' | 'Name?';
export interface AnonHint { text: string; kind: HintKind }

const PLACES = ['Berlin', 'Brussels', 'Bruxelles', 'Luxembourg', 'Tallinn', 'Strasbourg', 'Straßburg', 'Paris', 'Vienna', 'Wien', 'Warsaw', 'Madrid', 'Rome', 'Amsterdam', 'Munich', 'München', 'Hamburg', 'Frankfurt', 'Cologne', 'Köln', 'Lisbon', 'Prague', 'Budapest', 'Dublin', 'Helsinki', 'Stockholm', 'Copenhagen', 'London', 'Washington', 'Germany', 'France', 'Estonia', 'Austria', 'Belgium', 'Poland', 'Spain', 'Italy', 'Netherlands', 'Sweden', 'Finland', 'Denmark', 'Ireland', 'Portugal', 'Greece', 'Romania', 'Bulgaria', 'Hungary', 'Czechia', 'Slovakia', 'Slovenia', 'Croatia', 'Lithuania', 'Latvia', 'Malta', 'Cyprus', 'Switzerland', 'Norway', 'Deutschland', 'Pongau'];
const COMPANIES = ['Google', 'Microsoft', 'Amazon', 'Apple', 'Meta', 'Oracle', 'IBM', 'SAP', 'Siemens', 'Accenture', 'Deloitte', 'KPMG', 'PwC', 'EY', 'McKinsey', 'Atos', 'Capgemini', 'Thales', 'Idemia', 'Airbus', 'Cisco', 'Dell', 'HP', 'Intel', 'Salesforce', 'Atlassian', 'Jira', 'Bosch', 'Allianz', 'Telekom', 'Vodafone', 'Orange', 'Sopra', 'Steria', 'Gemalto', 'Leonardo', 'Unisys', 'Fujitsu', 'Tieto', 'Cegeka', 'Bechtle', 'Linkedin', 'LinkedIn'];

/** Großgeschriebene Wörter, die in solchen Antworten normal sind (kein Treffer). */
const ALLOWED = new Set(['I', 'EU', 'ICT', 'IT', 'PM', 'PM²', 'PMO', 'RAG', 'KPI', 'KPIs', 'SLA', 'SLAs', 'EV', 'PV', 'AC', 'CPI', 'SPI', 'EAC', 'BAC', 'ETC', 'MoSCoW', 'Scrum', 'SAFe', 'ITIL', 'Agile', 'Kanban', 'PI', 'RPO', 'RTO', 'CAB', 'SIS', 'VIS', 'EES', 'ETIAS', 'Eurodac', 'ECRIS', 'ECRIS-TCN', 'ESP', 'sBMS', 'CIR', 'MID', 'CRRS', 'STAR', 'EUR', 'GDPR', 'EUDPR', 'EDPS', 'ENISA', 'Europol', 'Frontex', 'Schengen',
  'eu-LISA', 'Agency', 'Commission', 'European', 'Union', 'Council', 'Parliament', 'Member', 'States', 'State', 'Steering', 'Committee', 'Board', 'Management', 'Advisory', 'Group', 'Governance', 'Bodies', 'Body', 'Head', 'Unit', 'Executive', 'Director', 'Project', 'Manager', 'Owner', 'Business', 'Solution', 'Provider', 'Support', 'Office', 'Handbook', 'Charter', 'Case', 'Work', 'Plan', 'Quality', 'Annex', 'Change', 'Request', 'Requests', 'Control', 'Implementing', 'Act', 'Regulation', 'Directive', 'Framework', 'Contract', 'Specific', 'Financial', 'Authorising', 'Officer', 'Accounting', 'Option', 'Options', 'Phase', 'Initiating', 'Planning', 'Executing', 'Closing', 'Monitor', 'Control', 'Release', 'Train', 'Product', 'Backlog', 'Increment', 'Must', 'Should', 'Could', 'Won', 'Have', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December', 'M1', 'M2', 'M3', 'M4', 'M5', 'Q1', 'Q2', 'Q3', 'Q4', 'A', 'B', 'C', 'D', 'In', 'The', 'This', 'These', 'It', 'We', 'My', 'Note', 'Purpose', 'Summary', 'Recommendation', 'Next', 'Steps', 'Assessment', 'Risks', 'Risk', 'Issue', 'Issues', 'Decision', 'Actions', 'Action']);

const COMPANY_SUFFIX = /\b([A-Z][\w&.-]*(?:\s+[A-Z][\w&.-]*)?)\s+(GmbH|AG|Ltd\.?|Inc\.?|S\.?A\.?|Corp\.?|Corporation|LLC|B\.?V\.?|N\.?V\.?|SE|SRL|SpA|Consulting|Technologies|Solutions|Systems|Holding|Partners|& Co\.?)\b/g;
const UNI = /\b(?:University of [A-Z][\w-]+(?: [A-Z][\w-]+)?|[A-Z][\w-]+ (?:University|Universität|Universite|Université|College|Hochschule|Polytechnic)|(?:Technical|Technische) (?:University|Universität)(?: of [A-Z][\w-]+)?|Universität [A-Z][\w-]+|Institute of Technology|ETH|MIT|TU [A-Z][\w-]+)\b/g;

/**
 * Grobe Hinweise auf Namen von Firmen, Orten oder Hochschulen im Text. Nur eine Heuristik:
 * Treffer prüfen, Auslassungen sind möglich. Mehrfach genannte Treffer erscheinen einmal.
 */
export function anonymisationHints(text: string): AnonHint[] {
  const out = new Map<string, AnonHint>();
  const add = (t: string, kind: HintKind) => { const k = t.trim(); if (k && !out.has(k.toLowerCase())) out.set(k.toLowerCase(), { text: k, kind }); };
  for (const m of text.matchAll(UNI)) add(m[0], 'Hochschule');
  for (const m of text.matchAll(COMPANY_SUFFIX)) add(m[0], 'Firma');
  const words = [...text.matchAll(/[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9²&'’-]*/g)];
  for (const m of words) {
    const w = m[0].replace(/['’]s$/, '');
    if (PLACES.includes(w)) add(w, 'Ort');
    else if (COMPANIES.includes(w)) add(w, 'Firma');
  }
  // Allgemein: großgeschriebenes Wort mitten im Satz, das nicht auf der Liste üblicher Begriffe steht
  for (const m of words) {
    const w = m[0].replace(/['’]s$/, '');
    if (!/^[A-ZÀ-Þ]/.test(w) || w.length < 3 || ALLOWED.has(w) || /^[A-Z0-9²&-]+$/.test(w)) continue; // Abkürzungen ignorieren
    if (PLACES.includes(w) || COMPANIES.includes(w)) continue;
    const before = text.slice(0, m.index).replace(/[\s"'“”‘’(\[]+$/, '');
    if (before === '' || /[.!?:;\n]$/.test(before) || /(^|\n)\s*(\d+[.)]|[-•*])$/.test(before)) continue; // Satzanfang
    if ([...out.values()].some((h) => h.text.toLowerCase().includes(w.toLowerCase()))) continue;
    add(w, 'Name?');
  }
  const all = [...out.values()];
  // „Siemens“ nicht zusätzlich zu „Siemens AG“ melden
  return all.filter((h) => !all.some((o) => o !== h && o.text.length > h.text.length && o.text.toLowerCase().includes(h.text.toLowerCase())));
}
