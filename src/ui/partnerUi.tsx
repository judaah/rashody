import { useState } from 'preact/hooks';
import { CurrencyFixSheet } from './CurrencyFixSheet';
import { canFix, undoPartnerFix, type PartnerAmount } from '../db/currencyFix';
import { showToast } from './toast';
import type { Category } from '../db/db';
import type { Scope } from '../db/scope';
import { formatRate } from '../lib/rates';
import { categoryName, t } from '../lib/i18n';
import { formatMoney, RUB } from '../lib/money';
import { formatDay } from '../lib/dates';
import { useToday } from '../lib/hooks';
import { CategoryBadge } from './common';
import { useMoney } from './displayMoney';

/** Первая буква имени для значка на тратах партнёра. */
export function initialOf(name: string): string {
  const first = Array.from(name.trim())[0];
  return first ? first.toUpperCase() : t('П', 'P', 'P');
}

export function ScopeSwitch({ scope, onChange, partnerName }: { scope: Scope; onChange: (s: Scope) => void; partnerName: string }) {
  const items: Array<[Scope, string]> = [
    ['me', t('Я', 'Me', 'Io')],
    ['partner', partnerName],
    ['together', t('Вместе', 'Together', 'Insieme')],
  ];
  return (
    <div class="scope-switch" role="group" aria-label={t('Чьи траты показывать', 'Whose expenses to show', 'Spese da mostrare')}>
      {items.map(([value, label]) => (
        <button key={value} class={scope === value ? 'is-on' : ''} aria-pressed={scope === value} onClick={() => onChange(value)}>
          {label}
        </button>
      ))}
    </div>
  );
}

/** Трата партнёра: только посмотреть, правит её он сам на своём телефоне. */
export function PartnerExpenseView({
  expense,
  device,
  categories,
  category,
  partnerName,
  onClose,
}: {
  expense: PartnerAmount;
  device?: string;
  categories: Map<string, Category>;
  category?: Category;
  partnerName: string;
  onClose: () => void;
}) {
  const today = useToday();
  const money = useMoney();
  const [fix, setFix] = useState(false);
  if (fix && device)
    return <CurrencyFixSheet categories={categories} partner={{ device, expense }} onClose={() => setFix(false)} onDone={onClose} />;
  const title = t('Трата', 'Expense', 'Spesa') + ' · ' + partnerName;
  return (
    <div class="sheet" role="dialog" aria-modal="true" aria-label={title}>
      <header class="sheet-head">
        <span class="link-placeholder" />
        <span class="sheet-title">{title}</span>
        <button class="link strong" onClick={onClose}>
          {t('Готово', 'Done', 'Fine')}
        </button>
      </header>
      <div class="form partner-view">
        <div class="form-preview">
          <CategoryBadge category={category} size={64} />
          <div class={`partner-view-amount ${expense.amount < 0 ? 'is-refund' : ''}`}>{formatMoney(expense.amount, expense.currency)}</div>
          {!expense.pendingRate && expense.currency !== money.code && <div class="row-sub">{money.fmtDisplay(money.amount(expense))}</div>}
        </div>
        <div class="card">
          <div class="row">
            <span class="row-main row-title">{t('Категория', 'Category', 'Categoria')}</span>
            <span class="row-value">{category ? `${category.emoji} ${categoryName(category)}` : categoryName()}</span>
          </div>
          <div class="row">
            <span class="row-main row-title">{t('Дата', 'Date', 'Data')}</span>
            <span class="row-value">{formatDay(expense.date, today)}</span>
          </div>
          {!expense.pendingRate && expense.currency !== RUB && (
            <div class="row">
              <span class="row-main">
                <span class="row-title">
                  {expense.autoEuro
                    ? t('Курс для итогов', 'Rate for totals', 'Cambio dei totali')
                    : t('Курс при записи', 'Recorded rate', 'Cambio registrato')}
                </span>
                <span class="row-sub">
                  {expense.rateSource === 'manual'
                    ? t('Вручную', 'Manual', 'Manuale')
                    : expense.rateSource === 'stale'
                      ? t('Предварительный', 'Provisional', 'Provvisorio')
                      : t('ЦБ', 'CBR', 'Banca di Russia')}
                </span>
              </span>
              <span class="row-value">{formatRate(expense.rate, expense.currency, 12)}</span>
            </div>
          )}
          {money.code !== RUB && expense.currency !== money.code && (
            <div class="row">
              <span class="row-main row-title">{t('Курс для итогов', 'Rate for totals', 'Cambio dei totali')}</span>
              <span class="row-value">{formatRate(money.rate, money.code, 6)}</span>
            </div>
          )}
          {expense.note && (
            <div class="row">
              <span class="row-main row-title">{t('Заметка', 'Note', 'Nota')}</span>
              <span class="row-value partner-view-note">{expense.note}</span>
            </div>
          )}
        </div>
        {expense.autoEuro && (
          <p class="footnote center">
            {expense.pendingRate
              ? t(
                  'Ждём курс евро. Пока эта трата не входит в итог.',
                  'Waiting for the euro rate. This expense is excluded for now.',
                  'In attesa del cambio euro. Spesa esclusa per ora.',
                )
              : t(
                  'Автопересчёт на этом устройстве. Исходная сумма учтена в евро.',
                  'Automatic conversion on this device. Original amount treated as euros.',
                  'Conversione automatica su questo dispositivo. Importo originale considerato in euro.',
                )}
          </p>
        )}
        {device &&
          (expense.localFix ? (
            <>
              <p class="footnote center">
                {t('Валюта исправлена только у тебя.', 'Currency corrected on this device only.', 'Valuta corretta solo su questo dispositivo.')}
              </p>
              <button
                class="btn btn-plain"
                onClick={() =>
                  void undoPartnerFix(device, expense.id)
                    .then(onClose)
                    .catch((err) => showToast(String(err)))
                }
              >
                {t('Отменить исправление', 'Undo correction', 'Annulla correzione')}
              </button>
            </>
          ) : (
            canFix(expense) && (
              <button class="btn btn-plain" onClick={() => setFix(true)}>
                {t('Это была покупка в евро', 'This purchase was in euros', 'Acquisto in euro')}
              </button>
            )
          ))}
        <p class="footnote center">
          {t(
            'Изменить или удалить эту трату может только партнёр.',
            'Only your partner can edit or delete this expense.',
            'Solo il partner può modificare o eliminare questa spesa.',
          )}
        </p>
      </div>
    </div>
  );
}
