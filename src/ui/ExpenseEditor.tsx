import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Category, Expense } from '../db/db';
import { learnRules } from '../db/imports';
import { addExpense, deleteExpense, findByExternalId, restoreExpense, updateExpense } from '../db/repo';
import { categoryName, language, locale, t } from '../lib/i18n';
import { useInputCurrency, useMoney } from './displayMoney';
import type { Receipt } from '../lib/receipt';
import { ReceiptScanner } from './ReceiptScanner';
import { resolveRate, type RateInfo } from '../db/rates';
import { applyKey, evalAmount, formatMoney, hasOperator, minorToInput, RUB, type KeypadKey } from '../lib/money';
import { displayNominal, formatRate, currencySymbol, toRub } from '../lib/rates';
import { addDays, formatShortDate, monthShort } from '../lib/dates';
import { useToday } from '../lib/hooks';
import { showToast } from './toast';
import { CategoryBadge } from './common';
import { CurrencyPicker } from './CurrencyPicker';
import { IconBackspace, IconCalendar, IconQr, IconTrash } from './icons';

/** scan — сразу открыть сканер чека (кнопка «Чек» на главной). */
export type EditorState = { mode: 'add'; scan?: boolean } | { mode: 'edit'; expense: Expense };

const KEYS: KeypadKey[][] = [
  ['1', '2', '3', 'back'],
  ['4', '5', '6', '+'],
  ['7', '8', '9', '−'],
  [',', '0', '000', 'clear'],
];

const KEY_FROM_KEYBOARD: Record<string, KeypadKey> = {
  ',': ',',
  '.': ',',
  '+': '+',
  '-': '−',
  Backspace: 'back',
  Delete: 'clear',
};

/** key — для какой пары «валюта|дата» этот курс: чужой курс не показываем и не сохраняем. */
type RateState = { key: string; info: RateInfo | null; status: 'ready' | 'loading' | 'missing' };

const rateKey = (currency: string, date: string) => `${currency}|${date}`;
const rubRate = (date: string): RateState => ({ key: rateKey(RUB, date), info: { rate: 1, source: 'cbr', date }, status: 'ready' });

const shortDay = (iso: string) => `${Number(iso.slice(8, 10))} ${monthShort(iso.slice(0, 7))}`;

export function ExpenseEditor({ state, categories, onClose }: { state: EditorState; categories: Category[]; onClose: () => void }) {
  const editing = state.mode === 'edit' ? state.expense : null;
  const today = useToday();
  const inputCurrency = useInputCurrency();
  const money = useMoney();
  // Возврат (сумма с минусом) правим без знака: клавиатура не начинает выражение с минуса.
  const editingRefund = !!editing && editing.amount < 0;
  const [expr, setExpr] = useState(() => (editing ? minorToInput(Math.abs(editing.amount)) : ''));
  const [date, setDate] = useState(() => editing?.date ?? today);
  const [note, setNote] = useState(() => editing?.note ?? '');
  const [categoryId, setCategoryId] = useState(() => editing?.categoryId ?? '');
  const [currency, setCurrency] = useState(() => editing?.currency ?? inputCurrency);
  // Курс, с которым трата уже сохранена, — к нему возвращаемся, если вернули её валюту и дату.
  const storedRate: RateState | null =
    editing && editing.currency !== RUB
      ? {
          key: rateKey(editing.currency, editing.date),
          info: { rate: editing.rate, source: editing.rateSource ?? 'manual', date: editing.date },
          status: 'ready',
        }
      : null;
  const [rate, setRate] = useState<RateState>(() => storedRate ?? rubRate(date));
  const [editingRate, setEditingRate] = useState(false);
  const [picker, setPicker] = useState(false);
  const [scanner, setScanner] = useState(state.mode === 'add' && !!state.scan);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [duplicate, setDuplicate] = useState<Expense | null>(null);
  const receiptLookup = useRef<Promise<Expense | undefined | null> | null>(null);
  const [shake, setShake] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  // Сохранение читает выражение отсюда, а не из замыкания: быстрые нажатия
  // «цифра → категория» могут прийти раньше, чем компонент перерисуется.
  const exprRef = useRef(expr);
  exprRef.current = expr;
  // Курс может ещё грузиться, когда человек уже нажал категорию — тогда ждём его.
  const ratePromise = useRef<Promise<RateState> | null>(null);
  const saveTicket = useRef(0);

  const amount = evalAmount(expr);
  const visibleCategories = categories.filter((c) => !c.archived || c.id === editing?.categoryId);
  const foreign = currency !== RUB;
  const currentKey = rateKey(currency, date);
  // Пока эффект не подхватил новую валюту или дату, старый курс считаем «загружается».
  const shownRate: RateState = rate.key === currentKey ? rate : { key: currentKey, info: null, status: 'loading' };

  // Отмена или любая правка во время ожидания сети отменяет отложенное сохранение.
  useLayoutEffect(
    () => () => {
      saveTicket.current++;
    },
    [currentKey, expr, categoryId, note, receipt, editingRate, picker, scanner],
  );

  useLayoutEffect(() => {
    setError(null);
    setEditingRate(false);
    // У открытой на правку траты курс уже есть — пока не меняли валюту и дату, не трогаем его.
    const unchanged = storedRate && currentKey === storedRate.key;
    if (currency === RUB || unchanged) {
      const fixed = currency === RUB ? rubRate(date) : storedRate!;
      setRate(fixed);
      ratePromise.current = Promise.resolve(fixed);
      return;
    }
    setRate({ key: currentKey, info: null, status: 'loading' });
    const pending = resolveRate(currency, date).then(
      (info): RateState => ({ key: currentKey, info, status: info ? 'ready' : 'missing' }),
      (): RateState => ({ key: currentKey, info: null, status: 'missing' }),
    );
    ratePromise.current = pending;
    void pending.then((next) => {
      if (ratePromise.current === pending) setRate(next);
    });
    return () => {
      ratePromise.current = null;
    };
  }, [currency, date]);

  const setManualRate = (perUnit: number) => {
    const next: RateState = { key: currentKey, info: { rate: perUnit, source: 'manual', date }, status: 'ready' };
    setRate(next);
    ratePromise.current = Promise.resolve(next);
    setEditingRate(false);
    setError(null);
  };

  const press = (key: KeypadKey) => {
    setError(null);
    exprRef.current = applyKey(exprRef.current, key);
    setExpr(exprRef.current);
  };

  /** Чек отсканирован: сумма и дата с кассы, валюта — рубли; дальше человек выбирает категорию. */
  const applyReceipt = (r: Receipt) => {
    setScanner(false);
    setReceipt(r);
    setError(null);
    exprRef.current = minorToInput(r.amount);
    setExpr(exprRef.current);
    setDate(r.date);
    setCurrency(RUB);
    setDuplicate(null);
    // undefined — дубля нет, null — не удалось проверить.
    const lookup = findByExternalId(r.externalId).catch(() => null);
    receiptLookup.current = lookup;
    void lookup.then((found) => {
      if (receiptLookup.current === lookup) setDuplicate(found ?? null);
    });
  };

  const dropReceipt = () => {
    receiptLookup.current = null;
    setReceipt(null);
    setDuplicate(null);
  };

  // Клавиатура компьютера — удобно при проверке и на iPad с клавиатурой.
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.target instanceof HTMLInputElement || picker || scanner || editingRate || ev.metaKey || ev.ctrlKey || ev.altKey) return;
      if (ev.key === 'Escape') return onClose();
      const key = /^\d$/.test(ev.key) ? (ev.key as KeypadKey) : KEY_FROM_KEYBOARD[ev.key];
      if (key) {
        ev.preventDefault();
        press(key);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, picker, scanner, editingRate]);

  // Ошибку показываем строкой в самом окне, а не тостом — тост закрыл бы шапку.
  const reject = (message: string) => {
    setShake(true);
    setTimeout(() => setShake(false), 400);
    setError(message);
  };
  const secondaryAmount = (rubMinor: number) => (currency !== money.code ? money.fmt(rubMinor) : foreign ? formatMoney(rubMinor) : '');

  const save = async (id: string) => {
    if (busy.current || editingRate) return;
    const value = evalAmount(exprRef.current);
    if (value === null) return reject(t('Сначала введи сумму', 'Enter the amount first', 'Inserisci prima l’importo'));
    if (value <= 0) return reject(t('Сумма должна быть больше нуля', 'Amount must be positive', 'L’importo deve essere positivo'));

    const ticket = ++saveTicket.current;
    const result = await ratePromise.current;
    const found = receipt ? await receiptLookup.current : null;
    if (ticket !== saveTicket.current || result?.key !== currentKey) return;
    if (!result.info) {
      return reject(t('Введи курс вручную', 'Enter the rate manually', 'Inserisci il cambio manualmente'));
    }
    if (receipt && found === null) {
      return reject(
        t(
          'Не удалось проверить дубликаты. Отсканируй чек ещё раз.',
          'Could not check for duplicates. Scan the receipt again.',
          'Verifica dei duplicati non riuscita. Scansiona di nuovo lo scontrino.',
        ),
      );
    }
    if (found) {
      const when = formatShortDate(found.date);
      if (
        !window.confirm(
          t(
            `Этот чек уже записан ${when}. Записать ещё раз?`,
            `This receipt was recorded on ${when}. Add it again?`,
            `Hai già registrato questo scontrino il ${when}. Aggiungerlo di nuovo?`,
          ),
        )
      )
        return;
    }
    busy.current = true;
    try {
      const info = result.info;
      const signed = receipt?.refund || editingRefund ? -value : value;
      const base = { amount: signed, categoryId: id, date, note, currency };
      const exchange = { rate: info.rate, rateSource: foreign ? info.source : undefined };
      if (editing) {
        // В фоне устаревший курс уже мог обновиться. Не перезаписываем его при правке заметки или суммы.
        const unchanged =
          currency === editing.currency &&
          date === editing.date &&
          info.rate === editing.rate &&
          info.source === (editing.rateSource ?? 'manual');
        await updateExpense(editing.id, unchanged ? base : { ...base, ...exchange });
        if (editing.source === 'import' && id !== editing.categoryId && editing.note) {
          void learnRules([{ description: editing.note, categoryId: id }]);
        }
        onClose();
        showToast(t('Сохранено', 'Saved', 'Salvato'));
        return;
      }
      const created = await addExpense({
        ...base,
        ...exchange,
        ...(receipt ? { source: 'qr' as const, externalId: receipt.externalId } : {}),
      });
      onClose();
      const alt = secondaryAmount(created.amountRub);
      const kind = receipt ? (receipt.refund ? t('Возврат ', 'Refund ', 'Rimborso ') : t('Чек ', 'Receipt ', 'Scontrino ')) : '';
      const category = categoryName(categories.find((c) => c.id === id));
      showToast(`${kind}${formatMoney(signed, currency)}${alt ? ` (${alt})` : ''} · ${category}`, {
        action: t('Отменить', 'Undo', 'Annulla'),
        onAction: () => void deleteExpense(created.id),
      });
    } catch (err) {
      reject(err instanceof Error ? err.message : t('Не удалось сохранить трату', 'Could not save expense', 'Impossibile salvare la spesa'));
    } finally {
      busy.current = false;
    }
  };

  const remove = async () => {
    if (!editing || busy.current) return;
    saveTicket.current++;
    const removed = await deleteExpense(editing.id);
    onClose();
    if (removed)
      showToast(t('Трата удалена', 'Expense deleted', 'Spesa eliminata'), {
        action: t('Вернуть', 'Undo', 'Annulla'),
        onAction: () => void restoreExpense(removed),
      });
  };

  const negative = !!receipt?.refund || editingRefund;
  const formattedAmount = formatMoney((negative ? -1 : 1) * (amount ?? 0), currency);
  const yesterday = addDays(today, -1);
  const customDate = date !== today && date !== yesterday;
  const symbol = currencySymbol(currency);
  const decimalKey = language() === 'en' ? '.' : ',';
  const title = editing ? t('Изменить трату', 'Edit expense', 'Modifica spesa') : t('Новая трата', 'New expense', 'Nuova spesa');
  const alt = amount && amount > 0 && shownRate.info ? secondaryAmount(toRub(negative ? -amount : amount, shownRate.info.rate)) : '';
  const duplicateMsg = duplicate
    ? `${t('Уже записан', 'Already recorded on', 'Già registrato il')} ${formatShortDate(duplicate.date)} · ${formatMoney(duplicate.amount, duplicate.currency)} · ${categoryName(categories.find((c) => c.id === duplicate.categoryId))}`
    : '';

  return (
    <div class="sheet editor" role="dialog" aria-modal="true" aria-label={title}>
      <header class="sheet-head">
        <button class="link" onClick={onClose}>
          {t('Отмена', 'Cancel', 'Annulla')}
        </button>
        <span class="sheet-title">{title}</span>
        {editing ? (
          <button class="link strong" onClick={() => save(categoryId)} disabled={editingRate}>
            {t('Готово', 'Done', 'Fine')}
          </button>
        ) : (
          <button
            class="link link-icon"
            onClick={() => setScanner(true)}
            aria-label={t('Сканировать QR-код чека', 'Scan receipt QR code', 'Scansiona il codice QR dello scontrino')}
          >
            <IconQr />
          </button>
        )}
      </header>

      <div class={`amount ${shake ? 'shake' : ''}`} aria-live="polite">
        <div class="amount-expr">
          {negative ? t('Возврат', 'Refund', 'Rimborso') : hasOperator(expr) || expr.includes(',') ? expr.replaceAll(',', decimalKey) : ' '}
        </div>
        <div
          class={`amount-value num ${expr ? '' : 'is-empty'} ${negative ? 'is-refund' : ''}`}
          data-testid="amount"
          style={{ '--digits': Math.max(10, formattedAmount.length) }}
        >
          {formattedAmount}
        </div>
      </div>

      <div class="meta-row">
        <button class={`chip ${date === today ? 'is-on' : ''}`} onClick={() => setDate(today)}>
          {t('Сегодня', 'Today', 'Oggi')}
        </button>
        <button class={`chip ${date === yesterday ? 'is-on' : ''}`} onClick={() => setDate(yesterday)}>
          {t('Вчера', 'Yesterday', 'Ieri')}
        </button>
        <label class={`chip chip-date ${customDate ? 'is-on' : ''}`}>
          <IconCalendar size={16} />
          {customDate && <span>{formatShortDate(date)}</span>}
          <input
            type="date"
            value={date}
            max={today}
            aria-label={t('Выбрать дату', 'Choose date', 'Scegli la data')}
            onInput={(e) => {
              const v = (e.target as HTMLInputElement).value;
              if (v && v <= today) setDate(v);
            }}
          />
        </label>
        <button
          class={`chip chip-currency ${foreign ? 'is-on' : ''}`}
          onClick={() => setPicker(true)}
          disabled={!!receipt || editing?.source === 'qr'}
          aria-label={`${t('Валюта', 'Currency', 'Valuta')} ${currency}`}
          data-testid="currency"
        >
          {symbol !== currency && <span aria-hidden="true">{symbol}</span>} {currency}
        </button>
        {editing && (
          <button class="chip chip-danger" onClick={remove} aria-label={t('Удалить трату', 'Delete expense', 'Elimina spesa')}>
            <IconTrash size={16} />
          </button>
        )}
      </div>

      <input
        class="note-input"
        type="text"
        placeholder={t('Заметка', 'Note', 'Nota')}
        value={note}
        maxLength={120}
        enterKeyHint="done"
        onInput={(e) => setNote((e.target as HTMLInputElement).value)}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />

      {error && (
        <div class="hint is-error" role="alert">
          {error}
        </div>
      )}
      {receipt ? (
        <div class={`hint ${duplicate ? 'is-warning' : ''}`} data-testid="receipt-line">
          {alt && `≈ ${alt} · `}
          {duplicateMsg ||
            `${t('Чек', 'Receipt', 'Scontrino')} · ${shortDay(receipt.date)}, ${receipt.time} · ${t('Выбери категорию', 'Choose a category', 'Scegli una categoria')}`}{' '}
          <button class="link" onClick={dropReceipt}>
            {t('Отвязать чек', 'Unlink receipt', 'Scollega scontrino')}
          </button>
        </div>
      ) : foreign ? (
        <RateLine
          key={currentKey}
          currency={currency}
          date={date}
          alt={alt}
          state={shownRate}
          saved={storedRate?.key === currentKey}
          onManual={setManualRate}
          editing={editingRate}
          onEditing={(v) => {
            setError(null);
            setEditingRate(v);
          }}
        />
      ) : (
        !error &&
        (alt || !editing) && (
          <div class="hint">
            {alt && `≈ ${alt}`}
            {alt && !editing && ' · '}
            {!editing &&
              (money.code !== RUB
                ? t('Запись в рублях', 'Saving in rubles', 'Salvataggio in rubli')
                : t('Выбери категорию, чтобы сохранить', 'Choose a category to save', 'Scegli una categoria per salvare'))}
          </div>
        )
      )}

      <div class="cat-grid">
        {visibleCategories.map((c) => (
          <button
            key={c.id}
            class={`cat-cell ${editing && c.id === categoryId ? 'is-on' : ''}`}
            disabled={editingRate}
            onClick={() => (editing ? setCategoryId(c.id) : save(c.id))}
          >
            <CategoryBadge category={c} />
            <span class="cat-name">{categoryName(c)}</span>
          </button>
        ))}
      </div>

      <div class="keypad">
        {KEYS.flat().map((k) => (
          <button
            key={k}
            class={`key ${/^\d+$/.test(k) || k === ',' ? '' : 'key-op'}`}
            onClick={() => press(k)}
            disabled={editingRate}
            aria-label={
              k === 'back'
                ? t('Стереть', 'Backspace', 'Cancella cifra')
                : k === 'clear'
                  ? t('Очистить', 'Clear', 'Azzera')
                  : k === ','
                    ? decimalKey
                    : k
            }
          >
            {k === 'back' ? <IconBackspace /> : k === 'clear' ? 'C' : k === ',' ? decimalKey : k}
          </button>
        ))}
      </div>

      {scanner && <ReceiptScanner onResult={applyReceipt} onClose={() => setScanner(false)} />}

      {picker && (
        <CurrencyPicker
          value={currency}
          onPick={(code) => {
            setError(null);
            setCurrency(code);
          }}
          onClose={() => setPicker(false)}
        />
      )}
    </div>
  );
}

/** Курс, в отличие от суммы, может содержать больше двух знаков после запятой. */
export function parseManualRate(text: string, nominal: number): number | null {
  const raw = text.trim().replace(',', '.');
  if (!/^(?:\d{1,10}(?:\.\d{0,12})?|\.\d{1,12})$/.test(raw)) return null;
  const perUnit = Number(raw) / nominal;
  return Number.isFinite(perUnit) && perUnit > 0 ? perUnit : null;
}

function RateLine({
  currency,
  date,
  alt,
  state,
  saved,
  editing,
  onEditing,
  onManual,
}: {
  currency: string;
  date: string;
  alt: string;
  state: RateState;
  saved: boolean;
  editing: boolean;
  onEditing: (next: boolean) => void;
  onManual: (perUnit: number) => void;
}) {
  const [text, setText] = useState('');
  const [invalid, setInvalid] = useState(false);
  const info = state.info;
  // Пока вводим ручной курс, ответ ЦБ не должен менять номинал в поле.
  const [nominal, setNominal] = useState(1);
  const numberText = (value: number) => value.toLocaleString(locale(), { useGrouping: false, maximumFractionDigits: 12 });

  const openEditor = () => {
    const units = info ? displayNominal(info.rate) : 1;
    setNominal(units);
    setText(info ? numberText(info.rate * units) : '');
    setInvalid(false);
    onEditing(true);
  };

  if (editing) {
    const submit = () => {
      const value = parseManualRate(text, nominal);
      if (value === null || (currency === 'EUR' && value <= 1)) return setInvalid(true);
      // Не округляем сохранённый курс и не меняем его источник, если поле не правили.
      if (info && value === parseManualRate(numberText(info.rate * nominal), nominal)) return onEditing(false);
      onManual(value);
    };
    return (
      <>
        <form
          class="hint rate-line rate-form"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <button class="link" type="button" onClick={() => onEditing(false)} aria-label={t('Отмена', 'Cancel', 'Annulla')}>
            ×
          </button>
          <input
            type="text"
            inputMode="decimal"
            value={text}
            autoFocus
            aria-invalid={invalid}
            aria-label={`${t('Рублей за', 'Rubles per', 'Rubli per')} ${nominal} ${currency}`}
            onInput={(e) => {
              setInvalid(false);
              setText((e.target as HTMLInputElement).value);
            }}
            onKeyDown={(e) => e.key === 'Escape' && onEditing(false)}
          />
          <span>
            ₽ / {nominal.toLocaleString(locale())} {currency}
          </span>
          <button type="submit" class="link strong">
            {t('Готово', 'Done', 'Fine')}
          </button>
        </form>
        {invalid && (
          <div class="hint is-error" role="alert">
            {currency === 'EUR'
              ? t('Укажи, сколько рублей стоит 1 €', 'Enter the ruble price of €1', 'Indica quanti rubli vale 1 €')
              : t('Введи курс больше нуля', 'Enter a positive rate', 'Inserisci un cambio maggiore di zero')}
          </div>
        )}
      </>
    );
  }

  if (!info) {
    const loading = state.status === 'loading';
    return (
      <div class={`hint rate-line ${loading ? '' : 'is-warning'}`}>
        {loading
          ? t('Загружаю курс ЦБ…', 'Loading exchange rate…', 'Caricamento del cambio…')
          : `${t('Нет курса', 'Rate unavailable', 'Cambio non disponibile')} ${currency} · ${shortDay(date)}`}{' '}
        <button class="link strong" onClick={openEditor}>
          {t('Ввести курс', 'Enter rate', 'Inserisci cambio')}
        </button>
      </div>
    );
  }

  // В сохранённой записи есть дата траты, но нет точной даты курса (например, в выходные).
  const provider = info.source === 'stale' ? t('сохранённый курс', 'cached rate', 'cambio salvato') : t('ЦБ', 'CBR', 'Banca di Russia');
  const source = info.source === 'manual' ? t('вручную', 'manual', 'manuale') : saved ? provider : `${provider} · ${shortDay(info.date)}`;
  const units = displayNominal(info.rate);
  const rate =
    info.source === 'manual'
      ? `${units.toLocaleString(locale())} ${currency} = ${numberText(info.rate * units)} ₽`
      : formatRate(info.rate, currency, 6);
  return (
    <div class={`hint rate-line ${info.source === 'stale' ? 'is-warning' : ''}`} data-testid="rate-line">
      {alt && <b>≈ {alt} · </b>}
      {rate} · {source}{' '}
      <button class="link" onClick={openEditor}>
        {t('изменить', 'edit', 'modifica')}
      </button>
    </div>
  );
}
