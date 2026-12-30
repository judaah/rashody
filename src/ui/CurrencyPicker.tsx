import { useState } from 'preact/hooks';
import { recentCurrencies } from '../db/rates';
import { RUB } from '../lib/money';
import { CBR_CURRENCIES, currencyName, currencySymbol } from '../lib/rates';
import { useLive } from '../lib/hooks';
import { t } from '../lib/i18n';
import { IconSearch } from './icons';

function CurrencyRow({ code, selected, onPick }: { code: string; selected: boolean; onPick: (code: string) => void }) {
  const symbol = currencySymbol(code);
  return (
    <button class={`row currency-row ${selected ? 'is-on' : ''}`} onClick={() => onPick(code)} aria-pressed={selected}>
      <span class="currency-symbol" aria-hidden="true">
        {symbol.length <= 2 ? symbol : code.slice(0, 1)}
      </span>
      <span class="row-main">
        <span class="row-title">{currencyName(code)}</span>
      </span>
      <span class="row-value">{code}</span>
      {selected && (
        <span class="check" aria-hidden="true">
          ✓
        </span>
      )}
    </button>
  );
}

export function CurrencyPicker({
  value,
  onPick,
  onClose,
  linkInput,
}: {
  value: string;
  onPick: (code: string, linked: boolean) => void;
  onClose: () => void;
  linkInput?: boolean;
}) {
  const [linked, setLinked] = useState(linkInput ?? false);
  const [query, setQuery] = useState('');
  const recent = useLive(() => recentCurrencies(), []) ?? [];
  const q = query.trim().toLowerCase();
  const all = [RUB, ...CBR_CURRENCIES];
  const matches = q
    ? all.filter((c) => c.toLowerCase().includes(q) || currencyName(c).toLowerCase().includes(q) || currencySymbol(c) === q)
    : all;
  const top = q ? [] : [...new Set([value, RUB, 'EUR', ...recent])];
  const rest = matches.filter((c) => !top.includes(c));
  const pick = (code: string) => {
    onPick(code, linked);
    onClose();
  };

  return (
    <div class="sheet" role="dialog" aria-modal="true" aria-label={t('Валюта', 'Currency', 'Valuta')}>
      <header class="sheet-head">
        <button class="link" onClick={onClose}>
          {t('Отмена', 'Cancel', 'Annulla')}
        </button>
        <span class="sheet-title">{t('Валюта', 'Currency', 'Valuta')}</span>
        <span class="link-placeholder" />
      </header>
      <label class="search">
        <IconSearch size={18} />
        <input
          type="search"
          placeholder={t('Евро, рубль, USD…', 'Euro, ruble, USD…', 'Euro, rublo, USD…')}
          value={query}
          onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
        />
      </label>
      {linkInput !== undefined && (
        <label class="input-link">
          <input type="checkbox" checked={linked} onChange={(e) => setLinked(e.currentTarget.checked)} />
          {t('Также использовать для новых трат', 'Also use for new expenses', 'Usa anche per le nuove spese')}
        </label>
      )}
      <div class="form">
        {top.length > 0 && (
          <section class="group">
            <h3 class="group-head">
              <span>{t('Быстрый выбор', 'Quick picks', 'Scelta rapida')}</span>
            </h3>
            <div class="card">
              {top.map((c) => (
                <CurrencyRow key={c} code={c} selected={c === value} onPick={pick} />
              ))}
            </div>
          </section>
        )}
        <section class="group">
          {!q && (
            <h3 class="group-head">
              <span>{t('Другие валюты ЦБ', 'Other Bank of Russia currencies', 'Altre valute della Banca di Russia')}</span>
            </h3>
          )}
          {rest.length === 0 ? (
            <p class="footnote">{t('Такой валюты нет в списке ЦБ.', 'No matching currency.', 'Nessuna valuta trovata.')}</p>
          ) : (
            <div class="card">
              {rest.map((c) => (
                <CurrencyRow key={c} code={c} selected={c === value} onPick={pick} />
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
