import { t, expenseCount, categoryName } from '../lib/i18n';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { db, type Category, type Expense, type Rule } from '../db/db';
import {
  allRules,
  alreadyImported,
  expensesNear,
  findImportProfile,
  importExpenses,
  importRates,
  ImportError,
  learnRules,
  saveImportProfile,
} from '../db/imports';
import { suggestCategory, type Suggestion } from '../lib/autocat';
import { CBR_CURRENCIES, currencyName } from '../lib/rates';
import { formatMoney, plural, RUB } from '../lib/money';
import { formatShortDate, monthShort } from '../lib/dates';
import { readStatementFile } from '../lib/spreadsheet';
import {
  findTable,
  guessMapping,
  headerSignature,
  importIds,
  isOwnTransfer,
  matchManual,
  parseRows,
  statementCurrency,
  type Mapping,
  type StatementRow,
  type Table,
} from '../lib/statement';
import { showToast } from './toast';
import { IconBack } from './icons';

type Stage =
  | { kind: 'pick'; error?: string }
  | { kind: 'loading'; fileName: string }
  | { kind: 'review'; fileName: string; table: Table; signature: string; bank: string | null; known: boolean; mapping: Mapping }
  | { kind: 'done'; count: number; total: number; learned: number; currency: string };

const ACCEPT = '.csv,.txt,.xlsx,.xls,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const PAGE = 150;

const shortDay = (iso: string) => `${Number(iso.slice(8, 10))} ${monthShort(iso.slice(0, 7))}`;

export function Import({ categoryList, onBack, onShowHistory }: { categoryList: Category[]; onBack: () => void; onShowHistory: () => void }) {
  const [stage, setStage] = useState<Stage>({ kind: 'pick' });
  const fileInput = useRef<HTMLInputElement>(null);

  const openFile = async () => {
    const file = fileInput.current?.files?.[0];
    if (!file) return;
    fileInput.current!.value = '';
    if (/\.pdf$/i.test(file.name)) {
      setStage({
        kind: 'pick',
        error: t(
          'PDF пока не читается. В приложении банка выбери выгрузку в Excel или CSV.',
          'PDF isn’t supported. Export an Excel or CSV file from your bank.',
          'Il PDF non è supportato. Esporta un file Excel o CSV dall’app della banca.',
        ),
      });
      return;
    }
    setStage({ kind: 'loading', fileName: file.name });
    try {
      const grid = await readStatementFile(file.name, await file.arrayBuffer());
      const table = findTable(grid);
      if (!table) {
        setStage({
          kind: 'pick',
          error: t(
            'Не нашёл в файле таблицу с датой и суммой операций. Это точно выписка по карте или счёту?',
            'No table with dates and amounts found. Choose a card or account statement.',
            'Nessuna tabella con date e importi. Scegli un estratto conto della carta o del conto corrente.',
          ),
        });
        return;
      }
      const signature = headerSignature(table.headers);
      const guess = guessMapping(table);
      const saved = await findImportProfile(signature);
      setStage({
        kind: 'review',
        fileName: file.name,
        table,
        signature,
        bank: guess.bank,
        known: guess.confident || saved !== null,
        mapping: saved ?? guess.mapping,
      });
    } catch (err) {
      console.error(err);
      setStage({
        kind: 'pick',
        error: t(
          'Файл не читается. Сохрани выписку заново в формате CSV или XLSX.',
          'Couldn’t read the file. Export the statement again as CSV or XLSX.',
          'Impossibile leggere il file. Esporta di nuovo l’estratto conto in CSV o XLSX.',
        ),
      });
    }
  };

  return (
    <div class="screen-body">
      <header class="nav-head">
        <button class="link nav-back" onClick={onBack}>
          <IconBack size={20} /> {t('Настройки', 'Settings', 'Impostazioni')}
        </button>
        <h1 class="nav-title">{t('Импорт выписки', 'Import statement', 'Importa estratto conto')}</h1>
      </header>

      {stage.kind === 'pick' && (
        <>
          <p class="footnote lead">
            {t(
              'Выбери выписку CSV или Excel из приложения банка. Проверь валюту, суммы и категории перед загрузкой.',
              'Choose a CSV or Excel statement from your bank. Check the currency, amounts and categories before importing.',
              'Scegli un estratto conto CSV o Excel della banca. Verifica valuta, importi e categorie prima di importare.',
            )}
          </p>
          {stage.error && (
            <div class="banner banner-error" role="alert">
              {stage.error}
            </div>
          )}
          <button class="btn" onClick={() => fileInput.current?.click()}>
            {t('Выбрать файл выписки', 'Choose statement', 'Scegli estratto conto')}
          </button>
          <p class="footnote">
            {t(
              'Одна валюта на файл. Т-Банк распознаётся автоматически, для других банков сохраним выбранные колонки. Файл остаётся на телефоне.',
              'Use one currency per file. T-Bank is detected automatically. Column choices are saved for other banks. The file stays on your phone.',
              'Usa una valuta per file. T-Bank viene riconosciuta automaticamente. Per le altre banche salviamo le colonne scelte. Il file resta sul telefono.',
            )}
          </p>
        </>
      )}

      {stage.kind === 'loading' && (
        <p class="footnote lead">
          {t('Читаю', 'Reading', 'Lettura di')} {stage.fileName}…
        </p>
      )}

      {stage.kind === 'review' && (
        <Review
          key={stage.fileName}
          stage={stage}
          categoryList={categoryList}
          onMapping={(mapping) => setStage({ ...stage, mapping })}
          onDone={(count, total, learned, currency) => setStage({ kind: 'done', count, total, learned, currency })}
          onCancel={() => setStage({ kind: 'pick' })}
        />
      )}

      {stage.kind === 'done' && (
        <div class="card import-done">
          <div class="import-done-title">{t('Готово', 'Import complete', 'Importazione completata')}</div>
          <p>
            {expenseCount(stage.count)} · {formatMoney(stage.total, stage.currency)}
            {stage.learned > 0 &&
              t(
                `. Запомнил категории для ${stage.learned} ${plural(stage.learned, 'магазина', 'магазинов', 'магазинов')}.`,
                `. Saved categories for ${stage.learned} ${stage.learned === 1 ? 'merchant' : 'merchants'}.`,
                `. Categorie salvate per ${stage.learned} ${stage.learned === 1 ? 'negozio' : 'negozi'}.`,
              )}
          </p>
          <button class="btn" onClick={onShowHistory}>
            {t('Открыть историю', 'View history', 'Apri cronologia')}
          </button>
          <button class="btn btn-plain" onClick={() => setStage({ kind: 'pick' })}>
            {t('Загрузить ещё выписку', 'Import another statement', 'Importa un altro estratto conto')}
          </button>
        </div>
      )}

      <input ref={fileInput} type="file" accept={ACCEPT} hidden onChange={() => void openFile()} data-testid="statement-file" />
    </div>
  );
}

interface Choice {
  include: boolean;
  categoryId: string;
  /** Категорию поменял человек — запомним правило для этого магазина. */
  changed: boolean;
}

function Review({
  stage,
  categoryList,
  onMapping,
  onDone,
  onCancel,
}: {
  stage: Extract<Stage, { kind: 'review' }>;
  categoryList: Category[];
  onMapping: (m: Mapping) => void;
  onDone: (count: number, total: number, learned: number, currency: string) => void;
  onCancel: () => void;
}) {
  const { table, mapping } = stage;
  const [showMapping, setShowMapping] = useState(!stage.known);
  const [choices, setChoices] = useState(new Map<number, Choice>());
  const [limit, setLimit] = useState(PAGE);
  const [busy, setBusy] = useState(false);
  const [context, setContext] = useState<{ ids: string[]; imported: Set<string>; matches: Map<number, Expense>; rules: Rule[] } | null>(null);
  const [selectedCurrency, setSelectedCurrency] = useState(RUB);
  const [processed, setProcessed] = useState(0);
  const [manualRate, setManualRate] = useState('');
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  const active = useMemo(() => categoryList.filter((c) => !c.archived), [categoryList]);
  const activeIds = useMemo(() => new Set(active.map((c) => c.id)), [active]);
  const parsed = useMemo(() => parseRows(table, mapping), [table, mapping]);
  const detected = useMemo(() => statementCurrency(table, mapping, parsed.rows), [table, mapping, parsed]);
  const blocked = detected === 'mixed' || detected === 'unknown';
  const currency = blocked ? RUB : (detected ?? selectedCurrency);
  const ids = useMemo(() => importIds(parsed.rows, currency), [parsed, currency]);
  useEffect(() => setManualRate(''), [currency]);

  useEffect(() => {
    let cancelled = false;
    setChoices(new Map());
    void (async () => {
      const dates = parsed.rows.map((r) => r.date).sort();
      const [imported, near, rules] = await Promise.all([
        alreadyImported(ids),
        dates.length ? expensesNear(dates[0], dates[dates.length - 1]) : Promise.resolve([]),
        allRules(),
      ]);
      if (!cancelled) setContext({ ids, imported, matches: matchManual(parsed.rows, near, currency), rules });
    })();
    return () => {
      cancelled = true;
    };
  }, [parsed, ids, currency]);

  if (!context || context.ids !== ids)
    return <p class="footnote lead">{t('Сверяю с уже записанными тратами…', 'Checking for duplicates…', 'Verifica dei duplicati…')}</p>;

  const fresh = parsed.rows.map((row, i) => ({ row, id: ids[i] })).filter(({ id }) => !context.imported.has(id));
  const suggestions = new Map<number, Suggestion>(
    fresh.map(({ row }) => [row.index, suggestCategory(row.description, row.bankCategory, context.rules, activeIds)]),
  );
  const choiceOf = (row: StatementRow): Choice =>
    choices.get(row.index) ?? {
      include: !isOwnTransfer(row) && !context.matches.has(row.index),
      categoryId: suggestions.get(row.index)!.categoryId,
      changed: false,
    };
  const update = (row: StatementRow, patch: Partial<Choice>) => setChoices(new Map(choices).set(row.index, { ...choiceOf(row), ...patch }));

  const selected = fresh.filter(({ row }) => choiceOf(row).include);
  const rateDays = new Set(selected.map(({ row }) => row.date)).size;
  const total = selected.reduce((s, { row }) => s + row.amount, 0);
  const dates = fresh.map(({ row }) => row.date).sort();
  const categoriesById = new Map(categoryList.map((c) => [c.id, c]));

  const run = async () => {
    if (selected.length === 0 || busy || blocked || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setProcessed(0);
    setBusy(true);
    try {
      const items = selected.map(({ row, id }) => ({
        date: row.date,
        amount: row.amount,
        categoryId: choiceOf(row).categoryId,
        note: row.description,
        externalId: id,
      }));
      const manual = manualRate.trim().replace(',', '.');
      const rates = await importRates(
        items,
        currency,
        !manual ? undefined : /^\d*\.?\d+$/.test(manual) ? Number(manual) : NaN,
        controller.signal,
        setProcessed,
      );
      if (controller.signal.aborted) return;
      const { count, learned } = await db.transaction('rw', [db.expenses, db.rules, db.importProfiles], async () => {
        const count = await importExpenses(items, currency, rates);
        const learned = await learnRules(
          selected
            .filter(({ row }) => choiceOf(row).changed)
            .map(({ row }) => ({ description: row.description, categoryId: choiceOf(row).categoryId })),
        );
        await saveImportProfile(stage.signature, stage.bank ?? stage.fileName, mapping);
        return { count, learned };
      });
      onDone(count, total, learned, currency);
    } catch (err) {
      if (!(err instanceof ImportError)) console.error(err);
      if (!controller.signal.aborted)
        showToast(
          err instanceof ImportError
            ? err.message
            : t('Не получилось загрузить — попробуй ещё раз', 'Import failed. Try again.', 'Importazione non riuscita. Riprova.'),
        );
    } finally {
      pending.current = null;
      setBusy(false);
    }
  };

  const columnLabel = (i: number) => {
    const sample = table.rows[0]?.[i] ?? '';
    return `${table.headers[i] || `${t('Колонка', 'Column', 'Colonna')} ${i + 1}`}${sample ? ` — ${sample.slice(0, 24)}` : ''}`;
  };
  const columns = Array.from({ length: Math.max(table.headers.length, table.rows[0]?.length ?? 0) }, (_, i) => i);
  const setCol = (key: 'date' | 'amount' | 'description' | 'bankCategory', value: string) =>
    onMapping({ ...mapping, [key]: value === '' ? null : Number(value) });

  const skipped = [
    context.imported.size && `${t('уже загружены', 'already imported', 'già importate')} ${parsed.rows.length - fresh.length}`,
    parsed.skippedIncome && `${t('поступления', 'income', 'entrate')} ${parsed.skippedIncome}`,
    parsed.skippedFailed && `${t('отклонённые', 'declined', 'rifiutate')} ${parsed.skippedFailed}`,
    parsed.skippedInvalid && `${t('прочие строки', 'other rows', 'altre righe')} ${parsed.skippedInvalid}`,
  ].filter(Boolean);

  return (
    <>
      <div class="card import-summary">
        <div class="import-summary-title">{stage.bank ? t('Т-Банк', 'T-Bank', 'T-Bank') : stage.fileName}</div>
        {dates.length > 0 && (
          <div class="row-sub">
            {shortDay(dates[0])}
            {dates[0] !== dates[dates.length - 1] && ` – ${shortDay(dates[dates.length - 1])}`} · {expenseCount(fresh.length)}
          </div>
        )}
        {skipped.length > 0 && (
          <div class="row-sub">
            {t('Пропущено', 'Skipped', 'Escluse')} · {skipped.join(', ')}
          </div>
        )}
        <button class="link" disabled={busy} onClick={() => setShowMapping(!showMapping)}>
          {showMapping
            ? t('Скрыть колонки', 'Hide columns', 'Nascondi colonne')
            : t('Колонки: ', 'Columns: ', 'Colonne: ') +
              [mapping.date, mapping.amount, mapping.description].map((i) => table.headers[i] || `№${i + 1}`).join(' · ')}
        </button>
      </div>

      {showMapping && (
        <div class="card form-card" data-testid="mapping" inert={busy}>
          {(
            [
              ['date', t('Дата', 'Date', 'Data')],
              ['amount', t('Сумма', 'Amount', 'Importo')],
              ['description', t('Описание', 'Description', 'Descrizione')],
              ['bankCategory', t('Категория банка', 'Bank category', 'Categoria della banca')],
            ] as const
          ).map(([key, label]) => (
            <label class="field" key={key}>
              <span>{label}</span>
              <select value={mapping[key] ?? ''} onChange={(e) => setCol(key, (e.target as HTMLSelectElement).value)}>
                {key === 'bankCategory' && <option value="">{t('Нет', 'None', 'Nessuna')}</option>}
                {columns.map((i) => (
                  <option key={i} value={i}>
                    {columnLabel(i)}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <div class="field">
            <span>{t('Траты в выписке', 'Expenses shown as', 'Segno delle spese')}</span>
            <div class="segmented segmented-wide" role="group">
              <button class={mapping.sign === 'negative' ? 'is-on' : ''} onClick={() => onMapping({ ...mapping, sign: 'negative' })}>
                {t('с минусом', 'negative', 'negativo')}
              </button>
              <button class={mapping.sign === 'positive' ? 'is-on' : ''} onClick={() => onMapping({ ...mapping, sign: 'positive' })}>
                {t('без знака', 'unsigned', 'senza segno')}
              </button>
            </div>
          </div>
        </div>
      )}

      {blocked ? (
        <div role="alert" class="banner banner-error">
          {t(
            'Несколько валют или неизвестный код валюты. Выбери колонку с суммами в одной валюте или отдельный файл для каждой валюты.',
            'Mixed or unknown currencies. Select an amount column with one currency or use separate files.',
            'Valute diverse o sconosciute. Scegli una colonna in una sola valuta o usa file separati.',
          )}
        </div>
      ) : (
        parsed.rows.length > 0 && (
          <div class="card form-card" inert={busy}>
            <label class="field">
              <span>{t('Валюта выписки', 'Statement currency', 'Valuta dell’estratto conto')}</span>
              <select
                value={currency}
                disabled={!!detected}
                data-testid="statement-currency"
                onChange={(e) => setSelectedCurrency(e.currentTarget.value)}
              >
                {[RUB, ...CBR_CURRENCIES].map((code) => (
                  <option key={code} value={code}>
                    {code} · {currencyName(code)}
                  </option>
                ))}
              </select>
            </label>
            {currency !== RUB && fresh.length > 0 && (
              <>
                <label class="field">
                  <span>{t(`Единый курс, ₽ за 1 ${currency}`, `Single rate, RUB per ${currency}`, `Cambio unico, RUB per 1 ${currency}`)}</span>
                  <input
                    inputMode="decimal"
                    value={manualRate}
                    onInput={(e) => setManualRate(e.currentTarget.value)}
                    placeholder={t('По умолчанию — курс ЦБ', 'Default: daily CBR rates', 'Predefinito: cambio CBR')}
                    data-testid="statement-rate"
                  />
                </label>
                {!manualRate.trim() && rateDays > 0 && (
                  <p class="footnote">
                    {t(
                      `При загрузке проверим курсы ЦБ за ${rateDays} ${plural(rateDays, 'день', 'дня', 'дней')}. Для большой выписки это может занять время.`,
                      `Import will check CBR rates for ${rateDays} ${rateDays === 1 ? 'day' : 'days'}. Large statements may take a while.`,
                      `Verificheremo i cambi CBR per ${rateDays} ${rateDays === 1 ? 'giorno' : 'giorni'}. Gli estratti lunghi possono richiedere tempo.`,
                    )}
                  </p>
                )}
              </>
            )}
          </div>
        )
      )}

      {blocked ? null : fresh.length === 0 ? (
        <div class="empty">
          <div class="empty-title">
            {parsed.rows.length
              ? t('Всё уже загружено', 'Already imported', 'Già importate')
              : t('Трат не нашлось', 'No expenses found', 'Nessuna spesa trovata')}
          </div>
          <div class="empty-text">
            {parsed.rows.length
              ? t(
                  'Все траты из этой выписки уже есть в истории.',
                  'All expenses from this statement are in your history.',
                  'Tutte le spese di questo estratto conto sono già nella cronologia.',
                )
              : t(
                  'Проверь колонки: дата, сумма и знак трат.',
                  'Check the date, amount and sign settings.',
                  'Controlla data, importo e segno delle spese.',
                )}
          </div>
        </div>
      ) : (
        <div class="card import-list" inert={busy}>
          {fresh.slice(0, limit).map(({ row }) => {
            const choice = choiceOf(row);
            const match = context.matches.get(row.index);
            const transfer = isOwnTransfer(row);
            const suggestion = suggestions.get(row.index)!;
            return (
              <div class={`import-row ${choice.include ? '' : 'is-off'}`} key={row.index}>
                <input
                  type="checkbox"
                  checked={choice.include}
                  aria-label={`${t('Загрузить', 'Import', 'Importa')} ${row.description}, ${formatMoney(row.amount, currency)}`}
                  onChange={(e) => update(row, { include: (e.target as HTMLInputElement).checked })}
                />
                <div class="row-main">
                  <div class="import-line">
                    <span class="row-title">{row.description || t('Без описания', 'No description', 'Nessuna descrizione')}</span>
                    <span class="row-amount num">{formatMoney(row.amount, currency)}</span>
                  </div>
                  <div class="import-line">
                    <span class="muted import-date">{shortDay(row.date)}</span>
                    <select
                      class={`cat-select ${suggestion.via === 'none' && !choice.changed ? 'is-guess' : ''}`}
                      value={choice.categoryId}
                      aria-label={t('Категория', 'Category', 'Categoria')}
                      onChange={(e) => update(row, { categoryId: (e.target as HTMLSelectElement).value, changed: true, include: true })}
                    >
                      {active.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.emoji} {categoryName(c)}
                        </option>
                      ))}
                    </select>
                  </div>
                  {(match || transfer) && (
                    <div class="import-flag">
                      {match
                        ? `${t('уже записано вручную', 'entered manually', 'già inserita a mano')} · ${categoryName(categoriesById.get(match.categoryId))}, ${formatShortDate(match.date)}`
                        : t('перевод между своими счетами — не трата', 'Transfer between your accounts', 'Giroconto tra i tuoi conti')}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          {fresh.length > limit && (
            <button class="btn btn-plain" onClick={() => setLimit(limit + PAGE)}>
              {t('Показать ещё', 'Show more', 'Mostra altre')} · {Math.min(PAGE, fresh.length - limit)}
            </button>
          )}
        </div>
      )}

      <div class="import-bar">
        <button
          class="btn btn-plain"
          onClick={() => {
            pending.current?.abort();
            onCancel();
          }}
        >
          {busy ? t('Отмена', 'Cancel', 'Annulla') : t('Другой файл', 'Change file', 'Altro file')}
        </button>
        <button class="btn" disabled={blocked || selected.length === 0 || busy} onClick={() => void run()} data-testid="import-run">
          {busy
            ? t('Загружаю…', 'Importing…', 'Importazione…') + (currency !== RUB && !manualRate.trim() ? ` ${processed}/${rateDays}` : '')
            : blocked
              ? t('Загрузить', 'Import', 'Importa')
              : `${t('Загрузить', 'Import', 'Importa')} (${selected.length}) · ${formatMoney(total, currency)}`}
        </button>
      </div>
    </>
  );
}
