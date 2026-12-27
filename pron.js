// Произношение: настоящая запись носителя (Wikimedia Commons, найденная через открытый словарь
// dictionaryapi.dev — его собственные mp3 сейчас недоступны) + транскрипция из словаря.
// Нет записи или нет интернета — читает английский голос iPhone.
// iPhone разрешает звук только сразу по нажатию, поэтому запись подгружаем заранее (prefetch),
// а по нажатию играем то, что уже готово.

const pending = new Map(); // слово → Promise
const ready = new Map();   // слово → {audio, ipa} | null

const key = w => String(w ?? '').trim().toLowerCase();

// Транскрипции, сохранённые в телефоне: слово → «/əˈtʃiːv/». Видны и без интернета.
// Приложение загружает их при запуске (loadIpa) и сохраняет новые (onNewIpa).
const known = new Map();
let onNew = () => {};
const okIpa = v => typeof v === 'string' && v.trim() && v.length <= 80;
export function loadIpa(obj) {
  for (const [k, v] of Object.entries(obj && typeof obj === 'object' ? obj : {})) if (okIpa(v) && k.length <= 60) known.set(key(k), v);
}
export const ipaMap = () => Object.fromEntries(known);
export function onNewIpa(fn) { onNew = fn; }

// Из ответа словаря: номер записи на Commons (американская, потом британская, потом любая) и транскрипция.
export function pickPron(data) {
  const entries = Array.isArray(data) ? data : [];
  const ph = entries.flatMap(e => [...(Array.isArray(e?.phonetics) ? e.phonetics : []), { text: e?.phonetic }]);
  const withId = ph.map(p => ({ a: String(p?.audio ?? ''), id: /[?&]curid=(\d+)$/.exec(String(p?.sourceUrl ?? ''))?.[1] }))
    .filter(x => x.id && String(x.a).includes('dictionaryapi.dev'));
  const best = ['-us.mp3', '-uk.mp3'].map(s => withId.find(x => x.a.endsWith(s))).find(Boolean) ?? withId[0];
  const ipa = ph.map(p => p?.text).find(t => typeof t === 'string' && t.trim()) ?? null;
  return best || ipa ? { curid: best?.id ?? null, ipa } : null;
}

// Из ответа Commons: mp3-версия записи (сам файл там .ogg, а его iPhone не везде играет).
export function pickMp3(data, curid) {
  const d = data?.query?.pages?.[curid]?.videoinfo?.[0]?.derivatives;
  const m = Array.isArray(d) && d.find(x => /^audio\/mpeg/.test(x?.type) && /^https:\/\/upload\.wikimedia\.org\//.test(x?.src));
  return m ? m.src : null;
}

// 404 «слово не найдено» — честный ответ, запоминаем. Любой другой сбой (429, 500) — ошибка, попробуем снова позже.
const getJson = url => fetch(url).then(r => (r.ok ? r.json() : r.status === 404 ? null : Promise.reject(new Error(r.status))));

async function resolve(w) {
  const p = pickPron(await getJson(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(w)}`));
  if (!p) return null;
  const audio = p.curid ? pickMp3(await getJson(
    `https://commons.wikimedia.org/w/api.php?action=query&pageids=${p.curid}&prop=videoinfo&viprop=derivatives&format=json&origin=*`), p.curid) : null;
  return { audio, ipa: p.ipa };
}

export function lookup(word) {
  const w = key(word);
  if (!/^[a-z][a-z' -]{0,40}$/.test(w)) return Promise.resolve(null); // только английские слова и фразы
  if (ready.has(w)) return Promise.resolve(ready.get(w));
  if (!pending.has(w)) {
    pending.set(w, resolve(w)
      .then(p => {
        ready.set(w, p);
        if (okIpa(p?.ipa) && known.get(w) !== p.ipa) { known.set(w, p.ipa); onNew(w, p.ipa); } // запомнить в телефоне
        return p;
      })
      .catch(() => null) // нет сети — не запоминаем, попробуем в другой раз
      .finally(() => pending.delete(w)));
  }
  return pending.get(w);
}

// Подгрузить заранее по одному, чтобы не заваливать словарь запросами.
let chain = Promise.resolve();
export function prefetch(words) {
  for (const w of words) chain = chain.then(() => lookup(w));
}

// Лучший английский голос телефона: американский «улучшенный», потом любой американский, потом британский.
let voice;
function pickVoice() {
  const vs = speechSynthesis.getVoices().filter(v => /^en[-_]/i.test(v.lang));
  const us = vs.filter(v => /^en[-_]US/i.test(v.lang));
  voice = us.find(v => /enhanced|premium/i.test(v.name)) ?? us.find(v => /samantha|ava|alex/i.test(v.name))
    ?? us[0] ?? vs.find(v => /^en[-_]GB/i.test(v.lang)) ?? vs[0] ?? null;
}
if (globalThis.speechSynthesis) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }

function tts(text) {
  if (!globalThis.speechSynthesis) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = voice?.lang ?? 'en-US';
  if (voice) u.voice = voice;
  u.rate = 0.9;
  speechSynthesis.speak(u);
}

let player;
export function say(text) {
  const p = ready.get(key(text));
  player?.pause();
  globalThis.speechSynthesis?.cancel();
  if (!p?.audio) { lookup(text); return tts(text); } // запись подтянется к следующему разу
  const a = player = new Audio(p.audio);
  // iPhone не дал играть или нет сети — голос телефона. Но не если мы сами остановили (AbortError) или уже играет другое.
  a.play().catch(e => { if (e?.name !== 'AbortError' && player === a) tts(text); });
}

export const stop = () => { player?.pause(); globalThis.speechSynthesis?.cancel(); };

// Транскрипция в элемент, когда (если) придёт.
// queued — для длинного списка: в общую очередь, по одному запросу. Иначе (слово на экране) — сразу.
export function ipaInto(el, word, queued = false) {
  if (!el) return;
  const show = p => { if (p?.ipa && el.isConnected) el.textContent = p.ipa; };
  const saved = known.get(key(word));
  if (saved) show({ ipa: saved }); // уже есть в телефоне — показываем сразу, даже без интернета
  else if (ready.has(key(word))) show(ready.get(key(word)));
  // запрос всё равно нужен: он заодно подгружает запись голоса (без сети просто тихо не пройдёт)
  if (ready.has(key(word))) return;
  if (queued) chain = chain.then(() => lookup(word)).then(show);
  else lookup(word).then(show);
}
