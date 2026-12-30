import { useState, useEffect, useRef } from 'preact/hooks';
import { db, type Category, type Expense } from '../db/db';
import { applyFixes, canFix, euroFix, partnerView, type CurrencyFix } from '../db/currencyFix';
import { resolveRate } from '../db/rates';
import { sortNewestFirst } from '../db/repo';
import { formatDay, formatMonth, monthOf } from '../lib/dates';
import { categoryName, expenseCount, t } from '../lib/i18n';
import { formatMoney } from '../lib/money';
import { formatRate, toRub } from '../lib/rates';
import { showToast } from './toast';
import { runSync } from './syncRunner';
import { CategoryBadge } from './common';

export function CurrencyFixSheet({
  categories,
  partner,
  onClose,
  onDone,
}: {
  categories: Map<string, Category>;
  partner?: { device: string; expense: Expense };
  onClose: () => void;
  onDone: () => void;
}) {
  const [rows, setRows] = useState<Expense[]>();
  const [month, setMonth] = useState(partner ? monthOf(partner.expense.date) : '');
  const [selected, setSelected] = useState(new Set(partner ? [partner.expense.id] : []));
  const [preview, setPreview] = useState<CurrencyFix[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [manual, setManual] = useState('');
  const alive = useRef(true);
  const device = partner?.device;

  useEffect(() => {
    alive.current = true;
    void (async () => {
      const expenses = device ? await partnerView(await db.partnerExpenses.toArray()) : await db.expenses.toArray();
      setRows(sortNewestFirst(expenses.filter(canFix)));
    })().catch((err) => setError(String(err)));
    return () => {
      alive.current = false;
    };
  }, [device]);
  const months = [...new Set(rows?.map((e) => monthOf(e.date)))];
  const current = month || months[0];
  const list = rows?.filter((e) => monthOf(e.date) === current) ?? [];
  const chosen = list.filter((e) => selected.has(e.id));
  const reviewing = preview.length > 0;
  const choose = (ids: Set<string>) => {
    setSelected(ids);
    setError('');
  };
  const confirm = async () => {
    if (busy || !chosen.length) return;
    setBusy(true);
    setError('');
    try {
      if (reviewing) {
        await applyFixes(preview, device);
        if (!device) void runSync();
        onDone();
        showToast(t('Итоги пересчитаны', 'Totals updated', 'Totali aggiornati'));
        return;
      }
      const rates = new Map<string, number>();
      const fixes: CurrencyFix[] = [];
      for (const e of chosen) {
        let rate = rates.get(e.date);
        if (!rate) {
          if (manual.trim()) {
            const text = manual.trim().replace(',', '.');
            rate = /^\d+(?:\.\d{1,12})?$/.test(text) ? Number(text) : NaN;
          } else {
            const info = await resolveRate('EUR', e.date);
            if (!alive.current) return;
            if (info?.source !== 'cbr')
              throw new Error(
                t(
                  `Нет курса на ${e.date}. Подключись к сети или введи курс вручную.`,
                  `No rate for ${e.date}. Connect or enter a rate.`,
                  `Cambio non disponibile per ${e.date}. Connettiti o inserisci il cambio.`,
                ),
              );
            rate = info.rate;
          }
          rates.set(e.date, rate);
        }
        fixes.push(euroFix(e, rate, manual.trim() ? 'manual' : 'cbr'));
      }
      setPreview(fixes);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const title = t('Исправить валюту', 'Correct currency', 'Correggi valuta');
  const total = preview.reduce((sum, f) => sum + toRub(f.amount, f.euroRate), 0);
  return (
    <div class="sheet currency-fix" role="dialog" aria-modal="true" aria-label={title}>
      <header class="sheet-head">
        <button
          class="link"
          disabled={busy && reviewing}
          onClick={() => {
            if (reviewing) {
              setPreview([]);
              setError('');
            } else onClose();
          }}
        >
          {reviewing ? t('Назад', 'Back', 'Indietro') : t('Отмена', 'Cancel', 'Annulla')}
        </button>
        <span class="sheet-title">{title}</span>
        <span class="link-placeholder" />
      </header>
      <div class="form" key={String(reviewing)}>
        <h2>
          {reviewing
            ? t('Проверь суммы', 'Check amounts', 'Verifica gli importi')
            : t('Покупки в евро', 'Purchases in euros', 'Acquisti in euro')}
        </h2>
        <p class="footnote lead">
          {device
            ? t(
                'Поправка действует только на этом телефоне. Когда партнёр исправит валюту, приложение возьмёт его данные.',
                'Only on this device. Your partner’s correction will take precedence.',
                'Solo su questo dispositivo. La correzione del partner avrà la precedenza.',
              )
            : t(
                'Изменятся твои записи. Партнёр увидит исправления после синхронизации.',
                'Your expenses will change. Your partner will see the corrections after sync.',
                'Le tue spese cambieranno. Il partner vedrà le correzioni dopo la sincronizzazione.',
              )}
        </p>
        {!reviewing && list.length > 0 && (
          <>
            <p class="footnote lead">
              {t(
                'Отметь только покупки, где вместо евро записаны рубли или стоит курс 1 к 1.',
                'Select only euro amounts recorded as rubles or at a 1:1 rate.',
                'Seleziona solo gli importi in euro registrati in rubli o con cambio 1 a 1.',
              )}
            </p>
            <div class="fix-month">
              <select
                disabled={busy}
                aria-label={t('Месяц', 'Month', 'Mese')}
                value={current}
                onChange={(e) => {
                  setMonth(e.currentTarget.value);
                  choose(new Set());
                }}
              >
                {months.map((m) => (
                  <option key={m} value={m}>
                    {formatMonth(m)}
                  </option>
                ))}
              </select>
              {list.length > 1 && (
                <button class="link" disabled={busy} onClick={() => choose(new Set(chosen.length === list.length ? [] : list.map((e) => e.id)))}>
                  {chosen.length === list.length ? t('Снять выбор', 'Clear', 'Deseleziona') : t('Выбрать все', 'Select all', 'Seleziona tutte')}
                </button>
              )}
            </div>
            <div class="card">
              {list.map((e) => (
                <label class="row" key={e.id}>
                  <input
                    type="checkbox"
                    checked={selected.has(e.id)}
                    disabled={busy}
                    onChange={() => {
                      const next = new Set(selected);
                      if (!next.delete(e.id)) next.add(e.id);
                      choose(next);
                    }}
                  />
                  <CategoryBadge category={categories.get(e.categoryId)} size={34} />
                  <span class="row-main">
                    <span class="row-title">{e.note || categoryName(categories.get(e.categoryId))}</span>
                    <span class="row-sub">{formatDay(e.date)}</span>
                  </span>
                  <span class="row-amount">{formatMoney(e.amount, e.currency)}</span>
                </label>
              ))}
            </div>
            <label class="fix-rate">
              {t('Курс для выбранных трат, ₽ за 1 €', 'Rate for selected expenses, ₽ per €', 'Cambio per le spese selezionate, ₽ per €')}
              <input
                disabled={busy}
                inputMode="decimal"
                value={manual}
                onInput={(e) => {
                  setManual(e.currentTarget.value);
                  setError('');
                }}
                placeholder={t('Авто · ЦБ на дату покупки', 'Auto · CBR on purchase date', 'Auto · cambio alla data di acquisto')}
              />
            </label>
          </>
        )}
        {rows && !list.length && <p class="footnote">{t('Нет подходящих трат', 'No eligible expenses', 'Nessuna spesa da correggere')}</p>}
        {reviewing && (
          <div class="card">
            {preview.map((f, i) => (
              <div class="row" key={f.id}>
                <span class="row-main">
                  <span class="row-title">{chosen[i].note || categoryName(categories.get(chosen[i].categoryId))}</span>
                  <span class="row-sub">{formatDay(f.date)}</span>
                  <span class="row-sub">{formatRate(f.euroRate, 'EUR', 6)}</span>
                </span>
                <span class="row-amount">
                  {formatMoney(toRub(f.amount, f.euroRate))}
                  <span class="row-sub">{formatMoney(f.amount, 'EUR')}</span>
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
      {error && (
        <p role="alert" class="footnote danger">
          {error}
        </p>
      )}
      <button class="btn" disabled={busy || !chosen.length} onClick={() => void confirm()}>
        {busy
          ? t('Обработка…', 'Working…', 'Elaborazione…')
          : reviewing
            ? t('Применить', 'Apply', 'Applica') + ' · ' + formatMoney(total)
            : t('Пересчитать', 'Recalculate', 'Ricalcola') + ' · ' + expenseCount(chosen.length)}
      </button>
    </div>
  );
}
