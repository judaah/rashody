import { afterEach, beforeEach, expect, it } from 'vitest';
import { db, SETTING_PARTNER, SETTING_PARTNER_FIXES } from '../src/db/db';
import { addExpense, setSetting, updateExpense } from '../src/db/repo';
import { scopedMonth, scopedBetween, scopedRecent, scopedSearch } from '../src/db/scope';
import { applyFixes, canFix, euroFix, undoPartnerFix } from '../src/db/currencyFix';
import {
  chooseCurrency,
  currencyPreferences,
  moneyFor,
  RUB_DISPLAY,
  SETTING_DISPLAY_CURRENCY,
  SETTING_INPUT_CURRENCY,
} from '../src/ui/displayMoney';
import { exportBackup, restoreBackup } from '../src/lib/backup';
import { leavePairing } from '../src/db/sync';

const date = '2026-10-05';
const base = { date, amount: 220, categoryId: 'cafe', note: 'Espresso' };
const device = 'other';
const rub = moneyFor(RUB_DISPLAY);
beforeEach(async () => {
  await db.open();
  await setSetting(SETTING_PARTNER, { device });
  await db.rates.put({ date, rate: 100, currency: 'EUR' });
});
afterEach(async () => {
  await db.delete();
});
it('берёт EUR для ввода после обновления с настройкой только валюты итогов, даже без курса', async () => {
  await setSetting(SETTING_DISPLAY_CURRENCY, 'EUR');
  expect(await currencyPreferences()).toMatchObject({ input: 'EUR', requested: 'EUR', explicitInput: false });
  await db.rates.clear();
  expect(await currencyPreferences()).toMatchObject({ input: 'EUR', requested: 'EUR', display: RUB_DISPLAY });
});
it('с главной можно связать валюты и снова разделить их без сброса валюты ввода', async () => {
  await chooseCurrency(SETTING_DISPLAY_CURRENCY, 'EUR', true);
  expect((await currencyPreferences()).input).toBe('EUR');
  await chooseCurrency(SETTING_DISPLAY_CURRENCY, 'RUB', false);
  expect(await currencyPreferences()).toMatchObject({ input: 'EUR', requested: 'RUB', explicitInput: true });
  await chooseCurrency(SETTING_INPUT_CURRENCY, 'RUB');
  await chooseCurrency(SETTING_DISPLAY_CURRENCY, 'EUR');
  expect(await currencyPreferences()).toMatchObject({ input: 'RUB', requested: 'EUR' });
});
async function pair() {
  const mine = await addExpense({ ...base, amount: 120000 });
  const girl = { ...mine, amount: 220, amountRub: 220 };
  await db.partnerExpenses.add(girl);
  return girl;
}
it('2,20 € в рублёвой записи показываются как 220 ₽ при курсе 100. Свою запись с тем же id не меняем', async () => {
  const girl = await pair();
  const fix = euroFix(girl, 100, 'cbr');
  await applyFixes([fix], device);
  for (const items of [
    await scopedMonth('2026-10', 'together'),
    await scopedBetween('2026-10-01', '2026-11-01', 'together'),
    await scopedRecent(15, 'together'),
    await scopedSearch('espresso', 'together', new Map()),
  ]) {
    expect(rub.sum(items)).toBe(142000);
    expect(items.find((e) => e.owner === 'partner')).toMatchObject({ amount: 220, amountRub: 22000, localFix: true, currency: 'EUR' });
    expect(moneyFor({ code: 'EUR', rate: 100, rateDate: date }).sum(items)).toBe(1420);
  }
  expect(await db.partnerExpenses.get(girl.id)).toEqual(girl);
  await undoPartnerFix(device, girl.id);
  expect(rub.sum(await scopedMonth('2026-10', 'together'))).toBe(120220);
});
it('после исправления на втором телефоне берём его курс, без повторного умножения', async () => {
  const girl = await pair();
  await applyFixes([euroFix(girl, 100, 'manual')], device);
  await db.partnerExpenses.put({ ...girl, currency: 'EUR', rate: 95, amountRub: 20900 });
  expect(rub.sum(await scopedMonth('2026-10', 'together'))).toBe(140900);
});
it('не передаёт локальную поправку в копию, сохраняет при восстановлении и очищает при отключении пары', async () => {
  const girl = await pair();
  await applyFixes([euroFix(girl, 100, 'manual')], device);
  const file = await exportBackup();
  expect(JSON.stringify(file)).not.toContain(SETTING_PARTNER_FIXES);
  await restoreBackup(file);
  expect(rub.sum(await scopedMonth('2026-10', 'together'))).toBe(142000);
  await leavePairing(async () => ({ status: 200, body: {} }));
  expect(await db.settings.get(SETTING_PARTNER_FIXES)).toBeUndefined();
});
it('исправляет собственные выбранные записи, в том числе возврат и ошибочный курс 1 к 1', async () => {
  const a = await addExpense(base);
  const b = await addExpense({ ...base, currency: 'EUR', rate: 1, amount: -220 });
  const c = await addExpense(base);
  await applyFixes([euroFix(a, 99.78, 'cbr'), euroFix(b, 99.78, 'manual')]);
  expect(await db.expenses.get(a.id)).toMatchObject({ amount: 220, currency: 'EUR', amountRub: 21952, rateSource: 'cbr' });
  expect(await db.expenses.get(b.id)).toMatchObject({ amount: -220, currency: 'EUR', amountRub: -21952 });
  expect(await db.expenses.get(c.id)).toEqual(c);
});
it('не меняет данные при конфликте, неверном курсе, чужом устройстве и для рублёвого QR', async () => {
  const a = await addExpense(base);
  const b = await addExpense(base);
  expect(canFix({ ...a, source: 'qr' })).toBe(false);
  expect(() => euroFix(a, 1, 'manual')).toThrow();
  await updateExpense(b.id, { amount: 330 });
  await expect(applyFixes([euroFix(a, 95, 'cbr'), euroFix(b, 95, 'cbr')])).rejects.toThrow();
  expect(await db.expenses.get(a.id)).toEqual(a);
  await db.partnerExpenses.put(a);
  await expect(applyFixes([euroFix(a, 95, 'cbr')], 'wrong-device')).rejects.toThrow();
});
