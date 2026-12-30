import { locale } from '../lib/i18n';

/** Рельеф на карточке итогов. Все кривые декоративные и не зависят от величины трат. */
export function CardArt() {
  return (
    <svg class="card-art" viewBox="0 0 360 210" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="satin" x1="0" y1="1" x2="1" y2="0">
          <stop offset=".14" stop-color="#700220" stop-opacity="0" />
          <stop offset=".62" stop-color="#d72247" stop-opacity=".42" />
          <stop offset="1" stop-color="#ff809e" stop-opacity=".68" />
        </linearGradient>
        <linearGradient id="edge">
          <stop offset=".22" stop-color="white" stop-opacity="0" />
          <stop offset=".72" stop-color="white" stop-opacity=".22" />
          <stop offset="1" stop-color="white" stop-opacity=".03" />
        </linearGradient>
      </defs>
      <path d="M70 0C224 156 259 22 390 -11L390 230H0V0Z" fill="#5b0220" opacity=".16" />
      {Array.from({ length: 7 }, (_, i) => (
        <path
          key={i}
          d={`M${10 + i * 6} 214 C ${244 + i * 10} ${96 - i * 7}, ${190 + i * 17} ${136 + i * 9}, 384 ${-45 + i * 25}V220H0Z`}
          fill="url(#satin)"
          stroke="url(#edge)"
          stroke-width=".8"
        />
      ))}
      <path d="M0 77Q117 268 386 66V220H0Z" fill="#5b0220" opacity=".17" />
    </svg>
  );
}

/** Оставляем исходную локализацию и точность, меняем только размер дробной части. */
export function AmountType({ text }: { text: string }) {
  const decimal = new Intl.NumberFormat(locale()).formatToParts(1.5).find((p) => p.type === 'decimal')?.value;
  const index = decimal ? text.lastIndexOf(decimal) : -1;
  if (index < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, index)}
      <span class="cents">{text.slice(index)}</span>
    </>
  );
}
