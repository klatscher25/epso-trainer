import { expect, test, type Page } from '@playwright/test';

const SHOTS = 'docs/screenshots/';
const shot = async (page: Page, name: string) => {
  expect(await page.evaluate(() => document.scrollingElement!.scrollWidth <= window.innerWidth), `Überlauf ${name}`).toBe(true);
  await page.screenshot({ path: `${SHOTS}${name}.png` });
};
const A1 = 'Dear Head of Unit, I recommend to reject the delivery and withhold milestone M4. The measured coverage was 52%, 58% and 61% against 80%. Accenture should deliver a recovery plan.';
const A2 = 'Next steps: formal notice, recovery plan within two weeks, weekly reporting to the Steering Committee.';

test('eu-LISA: Paket, Set starten, tippen, abgeben, Musterantwort, Selbstbewertung, Fortschritt', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByTestId('pkg-eulisa-pm')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('tile-eulisa-exam')).toContainText('Probeprüfung (60 Min.)');
  await shot(page, '30-eulisa-home');
  await page.getByTestId('tile-eulisa-exam').click();
  await expect(page.getByTestId('eul-unit-SET-01')).toBeVisible();
  await expect(page.getByTestId('eul-unit-CASE-04')).toBeVisible();
  await shot(page, '31-eulisa-list');
  await page.getByTestId('eul-unit-SET-01').click();
  await page.getByTestId('eul-start').click();
  await expect(page.getByTestId('eul-timer')).toContainText('59min');
  const editor = page.getByTestId('eul-editor');
  await expect(editor).toHaveAttribute('spellcheck', 'false');
  await expect(editor).toHaveAttribute('autocorrect', 'off');
  await expect(editor).toHaveAttribute('autocapitalize', 'off');
  await editor.fill(A1);
  await expect(page.getByTestId('eul-words')).toContainText(`${A1.split(/\s+/).length} Wörter`);
  await expect(page.getByTestId('eul-words')).toContainText('max. 550');
  await page.getByTestId('eul-toggle-notes').click();
  await page.getByTestId('eul-notes').fill('1 assessment 2 decision');
  await shot(page, '32-eulisa-editor');
  await page.getByTestId('eul-toggle-notes').click();
  await page.getByTestId('eul-tab-2').click();
  await page.getByTestId('eul-editor').fill(A2);
  await page.getByTestId('eul-submit').click();
  await page.getByTestId('eul-confirm').click();

  await expect(page.getByTestId('eul-answer-1')).toContainText('withhold milestone M4');
  await expect(page.getByTestId('eul-answer-2')).toContainText('recovery plan');
  await expect(page.getByTestId('eul-model-1')).toContainText('Note to the Head of Unit');
  await expect(page.getByTestId('eul-anon-1')).toContainText('Accenture');
  await expect(page.getByTestId('eul-anon-2')).toContainText('Keine auffälligen Namen');
  await page.getByTestId('eul-tick-1-0').check();
  await expect(page.getByTestId('eul-ticked-1')).toContainText('1 /');
  const before = await page.getByTestId('eul-total').textContent();
  await page.getByTestId('eul-pct-1-Analyse').fill('100');
  await expect(page.getByTestId('eul-total')).not.toHaveText(before!);
  await shot(page, '33-eulisa-result');
  await page.getByTestId('eul-save').click();
  await expect(page.getByTestId('eul-save')).toBeDisabled();
  await page.goto('./#/progress');
  await expect(page.getByTestId('eulisa-history')).toContainText('Contractor non-compliance');
});

test('eu-LISA: Entwurf bleibt nach Reload erhalten', async ({ page }) => {
  await page.goto('./#/eulisa');
  await page.getByTestId('eul-unit-SET-02').click();
  await page.getByTestId('eul-start').click();
  await page.getByTestId('eul-editor').fill('Draft text survives.');
  await page.waitForTimeout(900);
  await page.reload();
  await expect(page.getByTestId('eul-editor')).toHaveValue('Draft text survives.');
});

test('eu-LISA: Kurzfragen mit Kernpunkten und Formulierungen & Zeitplan', async ({ page }) => {
  await page.goto('./#/eulisa/short');
  await expect(page.getByTestId('eul-sq-1')).toBeVisible();
  await page.getByTestId('eul-sq-reveal-1').click();
  await expect(page.getByTestId('eul-sq-1')).toContainText('Steering Committee');
  await page.goto('./#/eulisa/ref');
  await expect(page.getByTestId('eul-phrase-group').first()).toBeVisible();
  await shot(page, '34-eulisa-ref');
});

test('eu-LISA: Warnung bei 5 Minuten, Auto-Abgabe bei 0', async ({ page }) => {
  await page.clock.install();
  await page.goto('./#/eulisa');
  await page.getByTestId('eul-unit-CASE-03').click(); // 25 Minuten
  await page.getByTestId('eul-start').click();
  await page.getByTestId('eul-editor').fill('Priorities follow the legal deadline.');
  await expect(page.getByTestId('eul-warn')).toHaveCount(0);
  await page.clock.fastForward('20:30');
  await expect(page.getByTestId('eul-warn')).toBeVisible();
  await shot(page, '35-eulisa-warn');
  await page.clock.fastForward('05:00');
  await expect(page.getByTestId('eul-answer-1')).toContainText('legal deadline');
});

test('eu-LISA: Wissens-Drill ist als solcher gekennzeichnet', async ({ page }) => {
  await page.goto('./#/practice');
  await expect(page.getByTestId('drill-note')).toContainText('nicht das Prüfungsformat');
  await expect(page.getByTestId('type-frmcq')).toHaveText('Wissens-Drill');
  await page.getByTestId('count-5').click();
  await page.getByTestId('start-practice').click();
  await page.getByTestId('opt-A').click();
  await expect(page.getByTestId('feedback')).toBeVisible();
  await expect(page.getByTestId('feedback')).toContainText('Quelle');
  await shot(page, '36-eulisa-drill');
});
