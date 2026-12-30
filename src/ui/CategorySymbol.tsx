import type { Category } from '../db/db';
import { DEFAULT_CATEGORIES } from '../db/seed';

const drawings: Record<string, string> = {
  groceries:
    'M2 4h2.7l2.5 11a2 2 0 0 0 2 1.5H17a2 2 0 0 0 2-1.45L21.5 7H5.4 M9.6 10.5h7 M10 20a.9.9 0 1 1-1.8 0 .9.9 0 1 1 1.8 0 M18.5 20a.9.9 0 1 1-1.8 0 .9.9 0 1 1 1.8 0',
  cafe: 'M3 8h13v5.2a6.5 6.5 0 0 1-13 0z M16 9h2a3.5 3.5 0 0 1 0 7h-2.4M2 21h17 M6 2l1 2.6M10 2l1 2.6M14 2l1 2.6',
  transport: 'M5 6q0-3.5 7-3.5T19 6v9a3.5 3.5 0 0 1-3.5 3.5h-7A3.5 3.5 0 0 1 5 15z M5 11h14M5 6h14M8.5 14.7h.7m5.6 0h.7M8 19l-2 2.5M16 19l2 2.5',
  taxi: 'M3 12l2.4-6A2 2 0 0 1 7.2 5h9.6a2 2 0 0 1 1.8 1L21 12v6H3zM3 11h18M2 10h1.5M22 10h-1.5M5 18v2.5M19 18v2.5M6.5 14.5h1M16.5 14.5h1M10 3h4',
  home: 'M3.5 10.5a2 2 0 0 1 .7-1.6l6.5-5.6a2 2 0 0 1 2.6 0l6.5 5.6a2 2 0 0 1 .7 1.6v8a2.5 2.5 0 0 1-2.5 2.5h-3.5v-7h-5v7H6a2.5 2.5 0 0 1-2.5-2.5z',
  subscriptions:
    'M8 2.2h8a2.4 2.4 0 0 1 2.4 2.4v14.8a2.4 2.4 0 0 1-2.4 2.4H8a2.4 2.4 0 0 1-2.4-2.4V4.6A2.4 2.4 0 0 1 8 2.2z M10.5 5h3M10.5 18.4h3',
  health: 'M12 21 4.3 13C-1.5 6.5 6 0 11 5l1 1 1-1c5-5 12.5 1.5 6.7 8zM9 12h6m-3-3v6',
  clothes: 'M8 3a4.1 4.1 0 0 0 8 0l5.8 3-2 5-2.3-1v11h-11V10l-2.3 1-2-5z',
  fun: 'M3 10h18v8.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 18.5zM3 10l-.8-4.5L20 2l.8 4.5zM7 5l3 3.5M13 3.7l3 3.5M10.5 13l4 2.5-4 2.5z',
  gifts: 'M3 8h18v5H3z M4.5 13v8h15v-8M12 8v13M12 8C3 8 4 1 8 2.5 10 3 11 5 12 8c9 0 8-7 4-5.5C14 3 13 5 12 8',
  other: 'M12 2 3 7v10l9 5 9-5V7z M3 7l9 5 9-5M12 12v10M7.5 4.5l9 5',
};
const original = new Map(DEFAULT_CATEGORIES.map((c) => [c.id, c.emoji]));

/** Не заменяем значки, которые человек выбрал сам. */
export function CategorySymbol({ category }: { category?: Category }) {
  const path = category && category.emoji === original.get(category.id) && drawings[category.id];
  if (!path) return <span aria-hidden="true">{category?.emoji ?? '❔'}</span>;
  return (
    <svg
      viewBox="0 0 24 24"
      width="1.08em"
      height="1.08em"
      fill="none"
      stroke="currentColor"
      stroke-linecap="round"
      stroke-linejoin="round"
      stroke-width="1.85"
      aria-hidden="true"
    >
      <path d={path} />
    </svg>
  );
}
