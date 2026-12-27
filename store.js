// Логика наборов без DOM и без базы — чтобы проверять в Node.
// Все функции возвращают НОВЫЙ набор и не меняют старый.

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const clean = s => String(s ?? '').trim().replace(/\s+/g, ' ');

export function newSet(title) {
  const t = clean(title);
  if (!t) throw new Error('Напиши название набора');
  return { id: uid(), title: t, cards: [], created: Date.now() };
}

export function renameSet(set, title) {
  const t = clean(title);
  if (!t) throw new Error('Напиши название набора');
  return { ...set, title: t };
}

function card(term, def) {
  const c = { term: clean(term), def: clean(def) };
  if (!c.term || !c.def) throw new Error('Нужны и слово, и перевод');
  return c;
}

export function addCard(set, term, def, img) {
  return { ...set, cards: [...set.cards, { id: uid(), ...card(term, def), ...(img ? { img } : {}) }] };
}

// img: undefined — фото не трогаем, null — убрать фото, строка — новое фото.
export function editCard(set, id, term, def, img) {
  if (!set.cards.some(c => c.id === id)) throw new Error('Слово не найдено');
  const upd = card(term, def);
  return {
    ...set,
    cards: set.cards.map(c => {
      if (c.id !== id) return c;
      const n = { ...c, ...upd };
      if (img === null) { delete n.img; n.noImg = true; } // убрал сам — готовые картинки сюда больше не ставим
      else if (img) { n.img = img; delete n.noImg; }
      return n;
    }),
  };
}

export function removeCard(set, id) {
  return { ...set, cards: set.cards.filter(c => c.id !== id) };
}

// Служебные поля карточки (уровень заучивания, расписание повторений).
export function patchCard(set, id, fields) {
  return { ...set, cards: set.cards.map(c => (c.id === id ? { ...c, ...fields } : c)) };
}

// Список «слово - перевод» по строке. Таб — формат экспорта Quizlet.
// Дефис без пробелов не считается разделителем, чтобы не ломать «well-known».
const SEPS = ['\t', ' — ', ' – ', ' - ', '—', '–', ' = ', '='];
export function parseList(text) {
  const cards = [], bad = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const sep = SEPS.find(s => line.includes(s));
    const i = sep ? line.indexOf(sep) : -1;
    const term = clean(line.slice(0, i)), def = clean(line.slice(i + (sep?.length ?? 0)));
    if (sep && term && def) cards.push({ term, def });
    else bad.push(line.trim());
  }
  return { cards, bad };
}

// Картинки готового набора: map — {слово: файл}. Берём только слова без своей фотографии
// (свои фото не трогаем) и только безопасные имена файлов.
export function imagesToAdd(set, map) {
  const m = new Map(Object.entries(map && typeof map === 'object' ? map : {})
    .filter(([, f]) => typeof f === 'string' && /^[a-z0-9_-]+\.jpg$/i.test(f))
    .map(([t, f]) => [clean(t).toLowerCase(), f]));
  return set.cards.filter(c => !c.img && !c.noImg && m.has(c.term.toLowerCase())).map(c => ({ id: c.id, file: m.get(c.term.toLowerCase()) }));
}

// Резервная копия: файл приходит снаружи, поэтому берём только known-поля нужных типов.
const str = v => typeof v === 'string';
const num = v => typeof v === 'number' && Number.isFinite(v);
const okId = v => str(v) && /^[a-z0-9_-]{1,40}$/i.test(v); // id попадает в HTML и адрес — только безопасные символы
export function readBackup(obj) {
  if (!obj || obj.app !== 'words' || !Array.isArray(obj.sets)) throw new Error('Это не файл копии «Слов»');
  const sets = obj.sets
    .filter(s => s && okId(s.id) && str(s.title) && Array.isArray(s.cards))
    .map(s => ({
      id: s.id, title: s.title, created: num(s.created) ? s.created : Date.now(),
      ...(num(s.best) ? { best: s.best } : {}),
      ...(str(s.src) ? { src: s.src } : {}),
      cards: s.cards
        .filter(c => c && okId(c.id) && str(c.term) && str(c.def))
        .map(c => ({
          id: c.id, term: c.term, def: c.def,
          ...(str(c.img) && c.img.startsWith('data:image/') ? { img: c.img } : {}),
          ...(c.noImg === true ? { noImg: true } : {}),
          ...Object.fromEntries(['lvl', 'box', 'due'].filter(k => num(c[k])).map(k => [k, c[k]])),
        })),
    }));
  const days = Array.isArray(obj.days) ? obj.days.filter(d => str(d) && /^\d{4}-\d\d-\d\d$/.test(d)) : [];
  // транскрипции: слово → «/əˈtʃiːv/» (только строки разумной длины)
  const ipa = Object.fromEntries(Object.entries(obj.ipa && typeof obj.ipa === 'object' && !Array.isArray(obj.ipa) ? obj.ipa : {})
    .filter(([k, v]) => k.length <= 60 && str(v) && v.trim() && v.length <= 80));
  return { sets, days, ipa };
}
