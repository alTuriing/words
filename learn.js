// Режим «Заучивание»: у слова 3 уровня. 0 — новое, 1 — угадал перевод из 4 вариантов,
// 2 — написал слово сам (выучено). Раунд — до 7 слов; ошибка возвращает слово в конец раунда.

export const ROUND = 7;

export function shuffle(arr, rnd = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Сравнение без учёта регистра, ё/е, знаков препинания и начального «to ».
export const norm = s => String(s ?? '').toLowerCase().replace(/ё/g, 'е').replace(/[’‘ʼ`]/g, "'")
  .replace(/[.!?,;:"«»()]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^to /, '');

// Если в карточке несколько вариантов через «/ , ;» — подходит любой.
export function isCorrect(answer, expected) {
  const a = norm(answer);
  if (!a) return false;
  return [expected, ...String(expected).split(/[/,;]/)].some(v => norm(v) === a);
}

// Для игры «Пары»: n слов без повторов ни в слове, ни в переводе — иначе две одинаковые плитки не различить.
export function pickDistinct(cards, n, rnd = Math.random) {
  const seen = new Set(), out = [];
  for (const c of shuffle(cards, rnd)) {
    if (out.length >= n) break;
    const t = norm(c.term) + '\u0000', d = '\u0000' + norm(c.def);
    if (seen.has(t) || seen.has(d)) continue;
    seen.add(t).add(d);
    out.push(c);
  }
  return out;
}

export function startLearn(cards, rnd = Math.random) {
  return { cards, level: new Map(cards.map(c => [c.id, c.lvl ?? 0])), queue: [], rnd };
}

export const progress = s => [...s.level.values()].reduce((a, b) => a + b, 0);
export const learned = s => [...s.level.values()].filter(v => v >= 2).length;

function options(s, card) {
  const others = [...new Set(s.cards.map(c => c.def))].filter(d => d !== card.def);
  return shuffle([card.def, ...shuffle(others, s.rnd).slice(0, 3)], s.rnd);
}

// Следующий вопрос или null, если всё выучено.
export function next(s) {
  if (!s.queue.length) {
    // Сначала добиваем начатые слова, потом берём новые.
    const left = shuffle(s.cards.filter(c => s.level.get(c.id) < 2), s.rnd)
      .sort((a, b) => s.level.get(b.id) - s.level.get(a.id));
    if (!left.length) return null;
    s.queue = left.slice(0, ROUND);
  }
  const card = s.queue[0];
  const type = s.level.get(card.id) === 0 ? 'choice' : 'write';
  return { card, type, options: type === 'choice' ? options(s, card) : null };
}

export function answer(s, ok) {
  const card = s.queue.shift();
  if (ok) s.level.set(card.id, s.level.get(card.id) + 1);
  else s.queue.push(card);
}
