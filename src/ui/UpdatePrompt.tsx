import { t } from '../lib/i18n';
import { useEffect } from 'preact/hooks';
import { useRegisterSW } from 'virtual:pwa-register/preact';
import { showToast } from './toast';

const CHECK_EVERY_MS = 60 * 60 * 1000;

/** Плашка обновления. Данные в IndexedDB обновление не трогает. */
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      if (registration)
        setInterval(() => {
          if (navigator.onLine) void registration.update().catch(() => undefined);
        }, CHECK_EVERY_MS);
    },
  });

  useEffect(() => {
    if (!offlineReady) return;
    showToast(t('Готово: приложение работает и без интернета', 'The app is ready to use offline', 'L’app è pronta per l’uso offline'));
    setOfflineReady(false);
  }, [offlineReady]);

  if (!needRefresh) return null;
  return (
    <div class="update-bar">
      <span>{t('Доступна новая версия', 'Update available', 'Aggiornamento disponibile')}</span>
      <button class="link" onClick={() => setNeedRefresh(false)}>
        {t('Позже', 'Later', 'Più tardi')}
      </button>
      <button class="btn btn-small" onClick={() => void updateServiceWorker(true)}>
        {t('Обновить', 'Update', 'Aggiorna')}
      </button>
    </div>
  );
}
