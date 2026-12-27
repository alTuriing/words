// Подсказки перевода EN → RU при добавлении слова.
// 1) Викисловарь: раздел переводов английской статьи (по всем значениям слова) — лучше всего.
//    У частых слов основные переводы вынесены на подстраницу «слово/translations» ({{see translation subpage}}),
//    у британских написаний — ссылка на американское ({{trans-see|color}}): идём туда.
// 2) Нет переводов или Викисловарь недоступен — запасной переводчик MyMemory, только уверенные варианты.

// «поро́к» → «порок»: убираем знаки ударения и вики-ссылки [[слово]].
const clean = s => String(s).normalize('NFD').replace(/́/g, '').normalize('NFC')
  .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/\s+/g, ' ').trim();

const english = data => {
  const wt = data?.parse?.wikitext;
  return typeof wt === 'string' ? (wt.split(/^==English==[ \t]*$/m)[1]?.split(/^==[^=]/m)[0] ?? '') : '';
};

export function fromWiktionary(data) {
  const out = [];
  // перевод — до следующей «|» или «}}», но «|» внутри ссылки [[делать|делает]] не считается
  for (const m of english(data).matchAll(/\{\{tt?\+?\|ru\|((?:\[\[[^\]]*\]\]|[^|}[])+)/g)) {
    const t = clean(m[1]);
    if (t && !out.includes(t)) out.push(t);
  }
  return out;
}

// Куда ещё смотреть: подстраница переводов и/или статья с другим написанием.
export function wikiRefs(data) {
  const en = english(data);
  // {{trans-see|color}} или {{trans-see|пояснение|color}} — страница в последнем параметре
  const see = en.match(/\{\{trans-see\|([^}]+)\}\}/)?.[1]?.split('|').pop().trim() || null;
  return { sub: /\{\{see translation subpage/i.test(en), see };
}

export function fromMyMemory(data, term) {
  if (Number(data?.responseStatus) !== 200) throw new Error('MyMemory: ' + data?.responseStatus); // кончился лимит — не запоминать
  const list = [data?.responseData?.translatedText,
    ...(Array.isArray(data?.matches) ? data.matches : []).filter(m => Number(m?.quality) >= 70).map(m => m?.translation)];
  const seen = new Set(), out = [];
  for (const s of list) {
    if (typeof s !== 'string') continue;
    const t = s.trim().replace(/[.!]+$/, '');
    // только по-русски, без латиницы и без «перевода» тем же словом
    if (!t || !/[а-яё]/i.test(t) || /[a-z]/i.test(t) || t.toLowerCase() === term.toLowerCase()) continue;
    if (!seen.has(t.toLowerCase())) { seen.add(t.toLowerCase()); out.push(t); }
  }
  return out;
}

const cache = new Map();
const getJson = url => fetch(url, { signal: globalThis.AbortSignal?.timeout?.(6000) }) // плохая сеть — не висим вечно
  .then(r => (r.ok ? r.json() : Promise.reject(new Error(r.status))));
const wikiPage = w => getJson(`https://en.wiktionary.org/w/api.php?action=parse&format=json&prop=wikitext&formatversion=2&redirects=1&origin=*&page=${encodeURIComponent(w)}`);

// st.partial = true, если часть страниц не загрузилась (тогда результат не запоминаем).
async function wiki(w, st, depth = 0) {
  const data = await wikiPage(w);
  let out = fromWiktionary(data);
  const { sub, see } = wikiRefs(data);
  if (sub) { // основные значения — первыми; не загрузилась подстраница — оставляем то, что уже нашли
    const main = await wikiPage(`${w}/translations`).then(fromWiktionary, () => { st.partial = true; return []; });
    out = [...main, ...out.filter(t => !main.includes(t))];
  }
  if (!out.length && see && see !== w && depth < 1) out = await wiki(see, st, depth + 1);
  return out;
}

export async function suggest(term) {
  const w = String(term ?? '').trim().replace(/^to\s+/i, ''); // «to drag» ищем как «drag»
  if (!/^[a-z][a-z' -]{0,40}$/i.test(w)) return [];
  if (cache.has(w)) return cache.get(w); // с учётом регистра: Polish ≠ polish
  let out = [], failed = false;
  const st = {};
  try {
    out = await wiki(w, st);
    if (!out.length && w !== w.toLowerCase()) out = await wiki(w.toLowerCase(), st); // «Here you are» → «here you are»
  } catch { failed = true; } // Викисловарь недоступен — всё равно спросим запасной
  if (st.partial) failed = true;
  if (!out.length) {
    try { out = fromMyMemory(await getJson(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(w)}&langpair=en%7Cru`), w); } catch { failed = true; }
  }
  out = out.slice(0, 6);
  if (!failed) cache.set(w, out); // сбой не запоминаем — в другой раз спросим снова
  return out;
}
