// Повторение по расписанию (коробки Лейтнера).
// box — номер интервала: после верного ответа слово уходит дальше, после ошибки — снова на завтра.
export const INTERVALS = [1, 3, 7, 14, 30, 60, 120]; // дней

export function today(now = Date.now()) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

// Через setDate, а не +N*24ч — чтобы перевод часов не сдвигал день.
function inDays(n, now) {
  const d = new Date(today(now));
  d.setDate(d.getDate() + n);
  return d.getTime();
}

// Слово только что выучено в «Заучивании» — первый повтор завтра.
export const schedule = (now = Date.now()) => ({ box: 0, due: inDays(INTERVALS[0], now) });

export function review(card, ok, now = Date.now()) {
  const box = ok ? Math.min((card.box ?? 0) + 1, INTERVALS.length - 1) : 0;
  return { box, due: inDays(INTERVALS[box], now) };
}

export const isDue = (c, now = Date.now()) => c.due != null && c.due <= now;

export function dayKey(now = Date.now()) {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Сколько дней подряд занимался. Если сегодня ещё не занимался — серия не сгорела, считаем со вчера.
export function streak(days, now = Date.now()) {
  const has = new Set(days);
  const d = new Date(today(now));
  if (!has.has(dayKey(d))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (has.has(dayKey(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
