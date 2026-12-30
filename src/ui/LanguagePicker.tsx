import { LANGUAGES, language, setLanguage, t, type Language } from '../lib/i18n';
import { IconGlobe } from './icons';

export function LanguagePicker({ compact = false }: { compact?: boolean }) {
  return (
    <label class={compact ? 'language-picker compact' : 'language-picker row'}>
      <IconGlobe size={20} />
      {!compact && <span class="row-main row-title">{t('Язык', 'Language', 'Lingua')}</span>}
      {compact && <span>{language().toUpperCase()}</span>}
      <select
        value={language()}
        aria-label={t('Язык приложения', 'App language', 'Lingua dell’app')}
        onChange={(e) => setLanguage(e.currentTarget.value as Language)}
      >
        {Object.entries(LANGUAGES).map(([code, name]) => (
          <option key={code} lang={code} value={code}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}
