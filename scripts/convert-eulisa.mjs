/**
 * Einmaliger Import des eu-LISA-Materials.
 * Aufruf: node scripts/convert-eulisa.mjs <pruefungssets.json> <fragenbank.json>
 * Schreibt data/eulisa/pruefungssets.json, data/eulisa/fallstudien.json (Fallstudien + Kurzfragen)
 * und data/frmcq/eulisa-pm/eulisa-mc.json (30 MC im FRMCQ-Format, Optionen deterministisch gemischt).
 */
import fs from 'node:fs';

const [setsPath, bankPath] = process.argv.slice(2);
if (!setsPath || !bankPath) { console.error('Usage: node scripts/convert-eulisa.mjs <pruefungssets.json> <fragenbank.json>'); process.exit(1); }
const sets = JSON.parse(fs.readFileSync(setsPath, 'utf8'));
const bank = JSON.parse(fs.readFileSync(bankPath, 'utf8'));

const AREAS = {
  PM2: 'pm2', Scheduling: 'scheduling', 'Earned Value': 'earned-value', Risk: 'risk', Agile: 'agile', Procurement: 'procurement',
  'Financial management': 'financial', 'eu-LISA': 'eulisa-systems', ITSM: 'itsm', Architecture: 'architecture',
  'Data protection': 'data-protection', Stakeholder: 'stakeholder',
};
const FR = { title: 'Regulation (EU, Euratom) 2024/2509 (Financial Regulation)', url: 'https://eur-lex.europa.eu/eli/reg/2024/2509/oj' };
const EUDPR = { title: 'Regulation (EU) 2018/1725 (EUDPR)', url: 'https://eur-lex.europa.eu/eli/reg/2018/1725/oj' };
const LISA = { title: 'eu-LISA, Systems and mandate', url: 'https://www.eulisa.europa.eu/' };
const PM2 = { title: 'PM² Project Management Methodology Guide (European Commission)' };
const BG = { title: 'Lehrbuchwissen (Hintergrund)' };
const sourceOf = (n, thema) => {
  if (thema === 'PM2') return PM2;
  if (n >= 13 && n <= 19) return FR;
  if (n === 29) return EUDPR;
  if (n >= 20 && n <= 25) return LISA;
  return BG;
};

function mulberry32(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const mc = bank.multiple_choice.map((m, i) => {
  const n = Number(m.id.replace(/\D/g, ''));
  const letters = Object.keys(m.optionen).sort();
  const entries = letters.map((l) => ({ text: m.optionen[l], right: l === m.loesung }));
  const rnd = mulberry32(1000 + n);
  for (let k = entries.length - 1; k > 0; k--) { const j = Math.floor(rnd() * (k + 1)); [entries[k], entries[j]] = [entries[j], entries[k]]; }
  return {
    id: `eulisa-${String(i + 1).padStart(4, '0')}`,
    pkg: 'eulisa-pm',
    area: AREAS[m.thema],
    difficulty: 2,
    question: m.frage,
    options: entries.map((e) => e.text),
    answer: entries.findIndex((e) => e.right),
    explanation: m.erklaerung,
    source: sourceOf(n, m.thema),
  };
});
if (mc.some((q) => !q.area)) throw new Error('unbekanntes Thema');

fs.writeFileSync('data/frmcq/eulisa-pm/eulisa-mc.json', JSON.stringify(mc, null, 2) + '\n');
fs.writeFileSync('data/eulisa/pruefungssets.json', JSON.stringify(sets, null, 2) + '\n');
fs.writeFileSync('data/eulisa/fallstudien.json', JSON.stringify({ meta: bank.meta, fallstudien: bank.fallstudien, kurzfragen: bank.kurzfragen }, null, 2) + '\n');
console.log('MC', mc.length, 'Antwortverteilung', [0, 1, 2, 3].map((k) => mc.filter((q) => q.answer === k).length).join('/'));
