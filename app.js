import * as S from './store.js';
import * as DB from './db.js';
import * as L from './learn.js';
import * as R from './srs.js';
import * as Q from './quiz.js';
import * as P from './pron.js';
import * as SFX from './sfx.js';
import * as T from './translate.js';

const app = document.getElementById('app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
let sets = [];
let meta = { id: 'main', days: [] };
const find = id => sets.find(s => s.id === id);

// ---------- сохранение ----------
async function save(set) {
  sets = sets.some(s => s.id === set.id) ? sets.map(s => (s.id === set.id ? set : s)) : [...sets, set];
  try { await DB.saveSet(set); } catch (e) { alert('Не сохранилось: ' + e.message); throw e; }
}
function markDay() {
  const k = R.dayKey();
  if (meta.days.includes(k)) return;
  meta = { ...meta, days: [...meta.days, k] };
  DB.saveMeta(meta).catch(e => console.error(e));
}
function tryDo(fn) { try { return fn(); } catch (e) { alert(e.message); } }

// ---------- мелочи ----------
const speak = text => P.say(text);
const ipaAll = (root, queued) => root.querySelectorAll('[data-ipa]').forEach(el => P.ipaInto(el, el.dataset.ipa, queued));
const pref = (k, v) => {
  try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { /* приватный режим */ }
};
const back = set => `<a href="#/set/${set.id}" class="back">‹ ${esc(set.title)}</a>`;
const pic = c => (c.img ? `<img class="pic" src="${esc(c.img)}" alt="">` : '');
const word = (n, a, b, c) => (n % 10 === 1 && n % 100 !== 11 ? a : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? b : c);
const plural = (n, a, b, c) => `${n} ${word(n, a, b, c)}`;

// Фото: уменьшаем до 600px и JPEG, чтобы не забивать память телефона.
async function readPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, 600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.75);
  } finally { URL.revokeObjectURL(url); }
}
// Кнопка «📷» + превью. get() → undefined (не трогали) | null (убрали) | dataURL.
function photoPicker(box, current) {
  let val;
  const draw = () => {
    const src = val === undefined ? current : val;
    box.innerHTML = `<label class="btn ghost photo">📷 ${src ? 'Другое фото' : 'Фото'}<input type="file" accept="image/*" hidden></label>
      ${src ? `<img class="thumb" src="${esc(src)}" alt=""><button type="button" class="ghost icon" data-rm>✕</button>` : ''}`;
    box.querySelector('input').onchange = async e => {
      const f = e.target.files[0];
      if (!f) return;
      try { val = await readPhoto(f); } catch { alert('Не получилось открыть фото'); }
      draw();
    };
    const rm = box.querySelector('[data-rm]');
    if (rm) rm.onclick = () => { val = null; draw(); };
  };
  draw();
  return { get: () => val, reset: () => { val = undefined; current = undefined; draw(); } };
}

// ---------- маршруты ----------
function route() {
  const [, view, id] = location.hash.split('/');
  if (view === 'review') return viewReview();
  const set = id && find(id);
  if (view && !set) { location.hash = '#/'; return; }
  P.stop();
  ({ set: viewSet, cards: viewCards, learn: viewLearn, test: viewTest, match: viewMatch }[view] || viewHome)(set);
  window.scrollTo(0, 0);
}

// ---------- главная ----------
function viewHome() {
  const all = sets.flatMap(s => s.cards);
  const due = all.filter(c => R.isDue(c)).length;
  const learned = all.filter(c => (c.lvl ?? 0) >= 2).length;
  const days = R.streak(meta.days);
  app.innerHTML = `<h1>Мои слова</h1>
  <div class="stats">
    <div><b>${days}</b><small>${word(days, 'день', 'дня', 'дней')} подряд</small></div>
    <div><b>${learned}</b><small>выучено из ${all.length}</small></div>
    <div><b>${due}</b><small>повторить сегодня</small></div>
  </div>
  <div class="row between"><span></span><button id="sfx" class="ghost small">${SFX.enabled() ? '🔔 Звуки: вкл' : '🔕 Звуки: выкл'}</button></div>
  ${due ? `<a class="btn big" href="#/review">Повторить сегодняшние (${due})</a>` : ''}
  <ul class="list">${sets.map(s => `<li><a href="#/set/${s.id}"><b>${esc(s.title)}</b><small>${plural(s.cards.length, 'слово', 'слова', 'слов')}</small></a></li>`).join('') || '<p class="muted">Наборов пока нет — создай первый.</p>'}</ul>
  <form id="f" class="row"><input name="t" placeholder="Название нового набора"><button>Создать</button></form>
  <div id="ready"></div>
  <h2>Резервная копия</h2>
  <p class="muted">Слова хранятся только в этом телефоне. Время от времени сохраняй копию в «Файлы» или iCloud.</p>
  <div class="row"><button id="exp" class="ghost">Сохранить копию</button><label class="btn ghost">Восстановить<input id="imp" type="file" accept=".json,application/json" hidden></label></div>`;
  app.querySelector('#f').onsubmit = async e => {
    e.preventDefault();
    const set = tryDo(() => S.newSet(e.target.t.value));
    if (!set) return;
    await save(set);
    location.hash = `#/set/${set.id}`;
  };
  app.querySelector('#exp').onclick = exportAll;
  app.querySelector('#imp').onchange = e => importFile(e.target.files[0]);
  app.querySelector('#sfx').onclick = e => {
    const on = !SFX.enabled();
    SFX.setEnabled(on);
    e.target.textContent = on ? '🔔 Звуки: вкл' : '🔕 Звуки: выкл';
    if (on) SFX.play('right'); // сразу слышно, как звучит
  };
  readySets(app.querySelector('#ready'));
}

// Готовые наборы: списки слов лежат на сайте в sets/ (sets/index.json — их перечень).
// Нет сети — раздел просто не показывается.
async function readySets(box) {
  let list;
  try { list = await getJSON('sets/index.json'); } catch { return; }
  list = (Array.isArray(list) ? list : [])
    .filter(r => typeof r?.title === 'string' && r.title.trim() && /^[a-z0-9_-]+\.txt$/i.test(r.file))
    .map(r => ({ ...r, images: /^[a-z0-9_-]+$/i.test(r.images ?? '') ? r.images : null }));
  if (!list.length || !box.isConnected) return;
  // Перечни картинок «слово → файл» (если у набора они есть).
  const maps = await Promise.all(list.map(r => (r.images ? getJSON(`sets/img/${r.images}/index.json`).catch(() => null) : null)));
  if (!box.isConnected) return;
  const row = (r, i) => {
    const have = sets.find(s => s.src === r.file);
    const n = have && maps[i] ? S.imagesToAdd(have, maps[i]).length : 0;
    const btn = !have ? `<button data-add="${i}" class="small">Добавить</button>`
      : n ? `<button data-img="${i}" class="small">🖼 Картинки (${n})</button>` : '<span class="muted small">уже добавлен</span>';
    const credits = r.images ? ` · <a href="sets/img/${r.images}/credits.html" target="_blank">авторы картинок</a>` : '';
    return `<li class="word"><div class="w"><b>${esc(r.title)}</b><span>${esc(r.note ?? '')}${credits}</span></div>${btn}</li>`;
  };
  box.innerHTML = `<h2>Готовые наборы</h2><ul class="list">${list.map(row).join('')}</ul>`;
  box.onclick = async e => {
    const b = e.target.closest('[data-add],[data-img]');
    if (!b) return;
    b.disabled = true;
    const i = Number(b.dataset.add ?? b.dataset.img), r = list[i];
    let setId = sets.find(s => s.src === r.file)?.id;
    if (b.dataset.add != null) {
      let txt;
      try {
        const res = await fetch(`sets/${r.file}`, { cache: 'no-cache' });
        if (!res.ok) throw new Error(res.status); // иначе сохранили бы страницу ошибки как «слова»
        txt = await res.text();
      } catch { b.disabled = false; return alert('Не получилось загрузить набор — попробуй позже'); }
      const { cards } = S.parseList(txt);
      if (!cards.length) { b.disabled = false; return alert('В этом наборе пока нет слов'); }
      const set = cards.reduce((s, c) => S.addCard(s, c.term, c.def), { ...S.newSet(r.title), src: r.file });
      await save(set);
      setId = set.id;
    }
    if (setId && maps[i]) {
      const { got, total } = await attachImages(setId, r.images, maps[i], (k, t) => { b.textContent = `Картинки ${k}/${t}…`; });
      if (total && !got) alert('Не получилось скачать картинки — попробуй позже');
    }
    if (box.isConnected) location.hash = `#/set/${setId}`; // ушёл на другой экран, пока качалось, — не выдёргиваем
  };
}

const getJSON = url => fetch(url, { cache: 'no-cache' }).then(r => (r.ok ? r.json() : Promise.reject(new Error(r.status))));
const blobToDataURL = blob => new Promise((ok, fail) => {
  const fr = new FileReader();
  fr.onload = () => ok(fr.result);
  fr.onerror = () => fail(fr.error);
  fr.readAsDataURL(blob);
});

// Скачать картинки и вписать в набор. Пишем в самый свежий вариант набора и только туда,
// где своей фотографии так и нет (пока качали, человек мог поставить своё фото).
// ponytail: если во время скачивания открыть заучивание этого набора, его сохранения могут затереть картинки —
// тогда кнопка «Картинки (N)» появится снова. Качается ~1 МБ, это секунды.
async function attachImages(setId, dir, map, progress) {
  const todo = S.imagesToAdd(find(setId), map);
  const got = [];
  for (const [k, t] of todo.entries()) {
    progress(k, todo.length);
    try {
      const res = await fetch(`sets/img/${dir}/${t.file}`);
      const blob = res.ok ? await res.blob() : null;
      if (blob?.type.startsWith('image/')) got.push({ id: t.id, img: await blobToDataURL(blob) });
    } catch { /* нет сети — остальное всё равно сохраним */ }
  }
  let cur = find(setId);
  if (cur && got.length) {
    const free = new Set(S.imagesToAdd(cur, map).map(t => t.id));
    for (const g of got) if (free.has(g.id)) cur = S.patchCard(cur, g.id, { img: g.img });
    await save(cur);
  }
  return { got: got.length, total: todo.length };
}

async function exportAll() {
  const data = JSON.stringify({ app: 'words', v: 1, at: Date.now(), sets, days: meta.days, ipa: P.ipaMap() });
  const file = new File([data], `words-${R.dayKey()}.json`, { type: 'application/json' });
  if (navigator.maxTouchPoints > 0 && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); } catch (e) { if (e.name !== 'AbortError') alert('Не получилось: ' + e.message); }
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function importFile(f) {
  if (!f) return;
  let data;
  try { data = S.readBackup(JSON.parse(await f.text())); } catch (e) { return alert('Не получилось прочитать файл: ' + e.message); }
  const words = data.sets.reduce((n, s) => n + s.cards.length, 0);
  if (!confirm(`В копии ${plural(data.sets.length, 'набор', 'набора', 'наборов')} и ${plural(words, 'слово', 'слова', 'слов')}. Восстановить? Наборы из копии заменят такие же наборы здесь, остальные не тронем.`)) return;
  for (const s of data.sets) await save(s);
  meta = { ...meta, days: [...new Set([...meta.days, ...data.days])] };
  await DB.saveMeta(meta);
  P.loadIpa(data.ipa);
  await DB.saveIpa(P.ipaMap()).catch(() => {}); // транскрипции — приятное дополнение, их сбой не мешает восстановлению
  alert('Готово!');
  viewHome();
}

// ---------- набор ----------
function viewSet(set) {
  const n = set.cards.length;
  app.innerHTML = `<a href="#/" class="back">‹ Наборы</a>
  <h1>${esc(set.title)}</h1>
  <div class="modes">
    <a class="btn" href="#/cards/${set.id}">🃏 Карточки</a>
    <a class="btn" href="#/learn/${set.id}">🧠 Заучивание</a>
    <a class="btn" href="#/test/${set.id}">📝 Тест</a>
    <a class="btn" href="#/match/${set.id}">⏱ Пары</a>
  </div>
  <form id="add" class="stack card-form">
    <input name="term" placeholder="Слово (English)" autocapitalize="none" autocorrect="off" spellcheck="false" lang="en">
    <input name="def" placeholder="Перевод">
    <div class="sugg" id="sugg"></div>
    <div class="row" id="ph"></div>
    <button>Добавить слово</button>
  </form>
  <details${n ? '' : ' open'}><summary>Вставить сразу много слов</summary>
    <form id="bulk" class="stack">
      <textarea name="txt" rows="8" placeholder="apple - яблоко&#10;to run - бежать&#10;По одному слову на строку. Можно вставить экспорт из Quizlet."></textarea>
      <button>Добавить все</button>
    </form>
  </details>
  <h2 id="cnt"></h2>
  <ul id="cards" class="list"></ul>
  <div class="row"><button id="ren" class="ghost">Переименовать</button><button id="del" class="ghost danger">Удалить набор</button></div>`;

  let editing = null, editPhoto = null;
  const list = app.querySelector('#cards');
  const draw = () => {
    app.querySelector('#cnt').textContent = `Слов: ${set.cards.length}`;
    list.innerHTML = set.cards.slice().reverse().map(c => (c.id === editing
      ? `<li data-id="${c.id}"><form class="stack edit">
          <input name="term" value="${esc(c.term)}" lang="en" autocapitalize="none" autocorrect="off" spellcheck="false">
          <input name="def" value="${esc(c.def)}">
          <div class="row eph"></div>
          <div class="row"><button>Сохранить</button><button type="button" data-act="cancel" class="ghost">Отмена</button></div>
        </form></li>`
      : `<li data-id="${c.id}" class="word">${c.img ? `<img class="thumb" src="${esc(c.img)}" alt="">` : ''}
          <div class="w"><b data-act="say" lang="en">${esc(c.term)} <small class="ipa" data-ipa="${esc(c.term)}"></small></b><span>${esc(c.def)}</span></div>
          <button data-act="say" class="icon ghost" aria-label="Озвучить">🔊</button>
          <button data-act="edit" class="icon ghost" aria-label="Изменить">✎</button>
          <button data-act="del" class="icon ghost" aria-label="Удалить">✕</button></li>`)).join('');
    ipaAll(list, true);
    const eph = list.querySelector('.eph');
    if (eph) editPhoto = photoPicker(eph, set.cards.find(c => c.id === editing).img);
  };
  draw();

  list.onclick = async e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    const id = e.target.closest('li').dataset.id;
    if (act === 'say') return speak(set.cards.find(c => c.id === id).term);
    if (act === 'edit') { editing = id; return draw(); }
    if (act === 'cancel') { editing = null; return draw(); }
    if (act === 'del' && confirm('Удалить это слово?')) {
      set = S.removeCard(set, id);
      draw();
      await save(set);
    }
  };
  list.onsubmit = async e => {
    e.preventDefault();
    const upd = tryDo(() => S.editCard(set, editing, e.target.term.value, e.target.def.value, editPhoto.get()));
    if (!upd) return;
    set = upd;
    editing = null;
    draw();
    await save(set);
  };

  const add = app.querySelector('#add');
  const addPhoto = photoPicker(app.querySelector('#ph'));
  // Подсказки перевода: набрал английское слово — под «Переводом» варианты, нажал — вписался.
  const sugg = app.querySelector('#sugg');
  let suggTimer;
  const showSugg = async () => {
    const term = add.term.value.trim();
    if (!term) { sugg.innerHTML = ''; return; }
    sugg.innerHTML = '<span class="muted small">ищу перевод…</span>';
    const list = await T.suggest(term);
    if (add.term.value.trim() !== term || !sugg.isConnected) return; // пока искали, слово уже поменяли
    sugg.innerHTML = list.length
      ? list.map(t => `<button type="button" class="chip" data-t="${esc(t)}">${esc(t)}</button>`).join('')
      : '<span class="muted small">подсказок нет — впиши перевод сам</span>';
  };
  add.term.addEventListener('input', () => {
    clearTimeout(suggTimer);
    sugg.innerHTML = ''; // подсказки прошлого слова сразу убираем — чтобы не нажать чужой перевод
    suggTimer = setTimeout(showSugg, 500);
  });
  sugg.onclick = e => {
    const c = e.target.closest('[data-t]');
    if (!c) return;
    add.def.value = c.dataset.t;
    sugg.querySelectorAll('.chip').forEach(x => x.classList.toggle('on', x === c));
  };
  add.onsubmit = async e => {
    e.preventDefault();
    const upd = tryDo(() => S.addCard(set, add.term.value, add.def.value, addPhoto.get()));
    if (!upd) return;
    add.term.value = add.def.value = '';
    clearTimeout(suggTimer); sugg.innerHTML = '';
    add.term.focus(); // сразу, пока не ушли в await, — иначе iPhone спрячет клавиатуру
    addPhoto.reset();
    set = upd;
    draw();
    await save(set);
  };

  const bulk = app.querySelector('#bulk');
  bulk.onsubmit = async e => {
    e.preventDefault();
    const { cards, bad } = S.parseList(bulk.txt.value);
    if (!cards.length) return alert('Не нашёл ни одной строки вида «слово - перевод».');
    set = cards.reduce((s, c) => S.addCard(s, c.term, c.def), set);
    bulk.txt.value = '';
    draw();
    await save(set);
    alert(`Добавлено: ${cards.length}` + (bad.length ? `\n\nНе понял строки (добавь их вручную):\n${bad.join('\n')}` : ''));
  };

  app.querySelector('#ren').onclick = async () => {
    const t = prompt('Новое название', set.title);
    if (t == null) return;
    const upd = tryDo(() => S.renameSet(set, t));
    if (upd) { await save(upd); viewSet(upd); }
  };
  app.querySelector('#del').onclick = async () => {
    if (!confirm(`Удалить набор «${set.title}» и все ${set.cards.length} слов? Это нельзя отменить.`)) return;
    await DB.deleteSet(set.id);
    sets = sets.filter(s => s.id !== set.id);
    location.hash = '#/';
  };
}

const empty = (set, need = 1) => {
  if (set.cards.length >= need) return false;
  app.innerHTML = `${back(set)}<p class="muted">Сначала добавь в набор ${need > 1 ? `хотя бы ${need} слова` : 'слова'}.</p>`;
  return true;
};

// ---------- карточки ----------
function viewCards(set) {
  if (empty(set)) return;
  P.prefetch(set.cards.map(c => c.term));
  let deck = L.shuffle(set.cards), known = 0, flipped = false;
  let ruFirst = pref('ruFirst') === '1';
  const draw = () => {
    if (!deck.length) {
      app.innerHTML = `${back(set)}<div class="done"><h2>Все карточки пройдены 🎉</h2>
        <button id="again">Ещё раз</button> <a class="btn ghost" href="#/learn/${set.id}">Заучивание</a></div>`;
      app.querySelector('#again').onclick = () => viewCards(set);
      return;
    }
    const c = deck[0];
    const front = ruFirst ? c.def : c.term, backSide = ruFirst ? c.term : c.def;
    app.innerHTML = `${back(set)}
    <div class="row between"><span class="muted">Осталось ${deck.length} · знаю ${known}</span>
      <button id="side" class="ghost small">${ruFirst ? 'Сначала: русский' : 'Сначала: English'}</button></div>
    <button id="flip" class="flash${flipped ? ' flipped' : ''}">${flipped || !ruFirst ? pic(c) : ''}<span>${esc(flipped ? backSide : front)}</span>
      ${(flipped ? backSide : front) === c.term ? `<small class="ipa" data-ipa="${esc(c.term)}"></small>` : ''}
      <small>${flipped ? '' : 'нажми, чтобы перевернуть'}</small></button>
    <div class="row three"><button id="no" class="ghost">← Ещё раз</button><button id="say" class="ghost">🔊</button><button id="yes">Знаю →</button></div>
    <p class="muted center">Можно смахивать карточку влево и вправо</p>`;
    const card = app.querySelector('#flip');
    ipaAll(card);
    card.onclick = () => { flipped = !flipped; draw(); if (flipped && ruFirst) speak(c.term); };
    app.querySelector('#say').onclick = () => speak(c.term);
    const yes = () => { markDay(); deck.shift(); known++; flipped = false; draw(); };
    const no = () => { markDay(); deck.push(deck.shift()); flipped = false; draw(); };
    app.querySelector('#yes').onclick = yes;
    app.querySelector('#no').onclick = no;
    app.querySelector('#side').onclick = () => { ruFirst = !ruFirst; pref('ruFirst', ruFirst ? '1' : '0'); flipped = false; draw(); };
    let x0 = null;
    card.ontouchstart = e => { x0 = e.touches[0].clientX; };
    card.ontouchend = e => {
      const dx = e.changedTouches[0].clientX - x0;
      if (Math.abs(dx) > 60) { e.preventDefault(); (dx > 0 ? yes : no)(); }
    };
    if (!ruFirst && !flipped) speak(c.term);
  };
  draw();
}

// ---------- общий «опросник» для заучивания и повторения ----------
// next() → {card, type: 'choice'|'write', options} | null; onAnswer(q, ok); head() → html сверху.
function runner({ next, onAnswer, head, done }) {
  const ask = note => {
    const q = next();
    if (!q) { if (answered) SFX.play('done', 0.3); return done(); } // открыл уже выученный набор — без мелодии
    if (q.type === 'choice') return askChoice(q);
    askWrite(q, note);
  };
  let answered = false;
  const go = (q, ok) => { answered = true; markDay(); onAnswer(q, ok); return ok; };

  const askChoice = q => {
    app.innerHTML = `${head()}<p class="muted">Выбери перевод</p>
      <div class="q">${pic(q.card)}<span id="term" lang="en">${esc(q.card.term)}</span><small class="ipa" data-ipa="${esc(q.card.term)}"></small><button id="say" class="icon ghost">🔊</button></div>
      <div class="stack opts">${q.options.map((o, i) => `<button class="opt" data-i="${i}">${esc(o)}</button>`).join('')}</div>
      <div id="fb"></div>`;
    ipaAll(app);
    app.querySelector('#say').onclick = app.querySelector('#term').onclick = () => speak(q.card.term);
    speak(q.card.term);
    const opts = app.querySelector('.opts');
    opts.onclick = e => {
      const b = e.target.closest('.opt');
      if (!b || opts.dataset.done) return;
      opts.dataset.done = 1;
      const ok = q.options[b.dataset.i] === q.card.def;
      SFX.play(ok ? 'right' : 'wrong');
      [...opts.children].forEach(x => q.options[x.dataset.i] === q.card.def && x.classList.add('good'));
      if (!ok) b.classList.add('bad');
      go(q, ok);
      if (ok) {
        // Если дальше ввод — переходим сразу, внутри нажатия: иначе iPhone не покажет клавиатуру.
        if (next()?.type === 'write') return ask('<p class="good">Верно ✓</p>');
        return setTimeout(() => opts.isConnected && ask(), 500); // ушёл с экрана — не догоняем
      }
      app.querySelector('#fb').innerHTML = '<button id="nx" class="big">Дальше</button>';
      app.querySelector('#nx').onclick = () => ask();
    };
  };

  // Поле ввода не пересоздаём между вопросами подряд — так iPhone не прячет клавиатуру.
  const askWrite = (q, note) => {
    let form = app.querySelector('#w');
    if (!form) {
      app.innerHTML = `<div id="hd"></div><p class="muted">Напиши по-английски</p><div id="qq" class="q"></div>
        <form id="w" class="stack">
          <input name="a" autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="off" lang="en" placeholder="Ответ">
          <div id="fb"></div>
          <div class="row"><button type="button" id="skip" class="ghost">Не знаю</button><button id="ok">Проверить</button></div>
        </form>`;
      form = app.querySelector('#w');
    }
    const input = form.a, fb = app.querySelector('#fb'), okBtn = app.querySelector('#ok'), skip = app.querySelector('#skip');
    app.querySelector('#hd').innerHTML = head();
    app.querySelector('#qq').innerHTML = `${pic(q.card)}<span>${esc(q.card.def)}</span>`;
    fb.innerHTML = note || '';
    input.value = '';
    input.readOnly = false;
    okBtn.textContent = 'Проверить';
    skip.hidden = false;
    input.focus();
    let wrong = false;
    const fail = () => {
      SFX.play('wrong');
      wrong = true;
      input.readOnly = true;
      skip.hidden = true;
      okBtn.textContent = 'Дальше';
      speak(q.card.term);
      fb.innerHTML = `<p class="bad">Правильно: <b lang="en">${esc(q.card.term)}</b> <small class="ipa" data-ipa="${esc(q.card.term)}"></small></p>${input.value.trim() ? '<button type="button" id="right" class="ghost small">Я ответил правильно</button>' : ''}`;
      ipaAll(fb);
      const r = app.querySelector('#right');
      if (r) r.onclick = () => { go(q, true); ask('<p class="good">Засчитано ✓</p>'); };
    };
    form.onsubmit = e => {
      e.preventDefault();
      if (wrong) { go(q, false); return ask(); }
      if (!input.value.trim()) return;
      if (L.isCorrect(input.value, q.card.term)) { SFX.play('right'); go(q, true); speak(q.card.term); ask('<p class="good">Верно ✓</p>'); } else fail();
    };
    skip.onclick = fail;
  };
  ask();
}

// ---------- заучивание ----------
function viewLearn(set) {
  if (empty(set)) return;
  const s = L.startLearn(set.cards);
  const total = set.cards.length;
  P.prefetch(set.cards.map(c => c.term));
  runner({
    next: () => L.next(s),
    head: () => `${back(set)}<progress max="${total * 2}" value="${L.progress(s)}"></progress>
      <p class="muted small">Выучено ${L.learned(s)} из ${total}</p>`,
    onAnswer: (q, ok) => {
      L.answer(s, ok);
      const lvl = s.level.get(q.card.id);
      const cur = set.cards.find(c => c.id === q.card.id);
      set = S.patchCard(set, q.card.id, { lvl, ...(lvl >= 2 && cur.due == null ? R.schedule() : {}) });
      save(set).catch(() => {});
    },
    done: () => {
      app.innerHTML = `${back(set)}<div class="done"><h2>Выучено: ${plural(total, 'слово', 'слова', 'слов')} 🎉</h2>
        <p>Завтра они появятся на главной в «Повторить сегодняшние».</p>
        <button id="reset" class="ghost">Учить заново</button> <a class="btn" href="#/test/${set.id}">Пройти тест</a></div>`;
      app.querySelector('#reset').onclick = async () => {
        set = { ...set, cards: set.cards.map(c => ({ ...c, lvl: 0 })) };
        await save(set);
        viewLearn(set);
      };
    },
  });
}

// ---------- повторение по расписанию (все наборы) ----------
function viewReview() {
  const now = Date.now();
  let queue = L.shuffle(sets.flatMap(s => s.cards.filter(c => R.isDue(c, now)).map(c => ({ setId: s.id, card: c }))));
  const total = queue.length, failed = new Set();
  let doneN = 0;
  const top = '<a href="#/" class="back">‹ Наборы</a>';
  if (!total) { app.innerHTML = `${top}<p class="muted">На сегодня повторять нечего 👍</p>`; return; }
  runner({
    next: () => (queue.length ? { ...queue[0], type: 'write' } : null),
    head: () => `${top}<progress max="${total}" value="${doneN}"></progress><p class="muted small">Повторено ${doneN} из ${total}</p>`,
    onAnswer: (q, ok) => {
      const item = queue.shift();
      // Расписание решает первая попытка; ошибка возвращает слово в конец, пока не напишешь верно.
      if (!failed.has(item.card.id)) {
        const set = find(item.setId);
        save(S.patchCard(set, item.card.id, R.review(item.card, ok))).catch(() => {});
      }
      if (ok) doneN++;
      else { failed.add(item.card.id); queue.push(item); }
    },
    done: () => {
      app.innerHTML = `${top}<div class="done"><h2>Повторение на сегодня закончено 🎉</h2>
        <p>С первого раза: ${total - failed.size} из ${total}.</p><a class="btn" href="#/">На главную</a></div>`;
    },
  });
}

// ---------- тест ----------
function viewTest(set) {
  if (empty(set, 2)) return;
  const n = set.cards.length;
  app.innerHTML = `${back(set)}<h1>Тест</h1>
  <form id="cfg" class="stack">
    <label>Вопросов: <input name="count" type="number" min="1" max="${n}" value="${Math.min(20, n)}" inputmode="numeric"></label>
    ${Object.entries(Q.TYPES).map(([k, v]) => `<label class="check"><input type="checkbox" name="t" value="${k}" checked> ${v}</label>`).join('')}
    <button>Начать</button>
  </form>`;
  app.querySelector('#cfg').onsubmit = e => {
    e.preventDefault();
    const types = [...e.target.querySelectorAll('[name=t]:checked')].map(x => x.value);
    if (!types.length) return alert('Выбери хотя бы один тип вопросов');
    const count = Math.max(1, Math.min(n, parseInt(e.target.count.value, 10) || n));
    runTest(set, Q.makeQuiz(set.cards, count, types));
  };
}

function runTest(set, qs) {
  let lastGroup = null;
  const item = (q, i) => {
    const name = `q${i}`;
    const t = esc(q.card.term);
    let body;
    if (q.type === 'choice') body = `<p class="qt">${pic(q.card)}${t}</p>${q.options.map(o => `<label class="opt"><input type="radio" name="${name}" value="${esc(o)}"> ${esc(o)}</label>`).join('')}`;
    else if (q.type === 'write') body = `<p class="qt">${pic(q.card)}${esc(q.card.def)}</p><div class="row"><input name="${name}" placeholder="По-английски" autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="off" lang="en" enterkeyhint="done"><button type="button" class="small" data-ans>Ответить</button></div>`;
    else if (q.type === 'tf') body = `<p class="qt">${t} — ${esc(q.shown)}</p><div class="row"><label class="opt"><input type="radio" name="${name}" value="true"> Верно</label><label class="opt"><input type="radio" name="${name}" value="false"> Неверно</label></div>`;
    else body = `<div class="row between"><span class="qt">${t}</span><select name="${name}"><option value="">—</option>${q.options.map(o => `<option>${esc(o)}</option>`).join('')}</select></div>`;
    let hdr = '';
    if (q.type === 'match' && lastGroup !== q.group) hdr = '<h3>Соедини пары</h3>';
    lastGroup = q.type === 'match' ? q.group : null;
    return `${hdr}<div class="tq" data-i="${i}"><span class="num">${i + 1}</span>${body}<div class="ans"></div></div>`;
  };
  app.innerHTML = `${back(set)}<h1>Тест · ${qs.length}</h1><div id="tprog" class="tprog"></div>
    <form id="quiz">${qs.map(item).join('')}<div id="tend"><button class="big ghost">Закончить тест</button></div></form>`;
  const form = app.querySelector('#quiz');
  const results = new Array(qs.length); // undefined — ещё не ответил
  let finished = false;
  const box = i => form.querySelector(`[data-i="${i}"]`);
  const progress = () => {
    const t = Q.tally(results);
    app.querySelector('#tprog').textContent = `Отвечено ${t.answered} из ${qs.length} · верно ${t.right}`;
    if (t.done) finish();
  };
  const paint = i => {
    const el = box(i), q = qs[i], ok = results[i];
    el.classList.remove('good', 'bad');
    el.classList.add(ok ? 'good' : 'bad');
    el.querySelectorAll('input,select,[data-ans]').forEach(x => { x.disabled = true; });
    const typed = q.type === 'write' && el.querySelector('input').value.trim();
    el.querySelector('.ans').innerHTML = ok ? '<span class="good-text">Верно ✓</span>'
      : `${typed || q.type !== 'write' ? '' : 'Нет ответа. '}Правильно: <b>${esc(Q.correctText(q))}</b>`
        + (typed ? ' <button type="button" class="ghost small" data-right>Я ответил правильно</button>' : '');
  };
  // Проверяем вопрос сразу, как только на него ответили.
  const grade = (i, value, quiet = false) => {
    if (finished || results[i] !== undefined) return;
    if (qs[i].type === 'write' ? !String(value).trim() : !value) return;
    markDay();
    results[i] = Q.check(qs[i], value);
    if (!quiet) SFX.play(results[i] ? 'right' : 'wrong');
    paint(i);
    if (results[i] && qs[i].type === 'write') speak(qs[i].card.term);
    progress();
  };
  const idx = el => Number(el.closest('[data-i]')?.dataset.i);
  form.onchange = e => { if (e.target.type === 'radio' || e.target.tagName === 'SELECT') grade(idx(e.target), e.target.value); };
  form.onkeydown = e => {
    if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
    e.preventDefault(); // Return не сдаёт весь тест — проверяет только этот вопрос
    if (e.target.type !== 'text') return; // Enter на кружке выбора (внешняя клавиатура) ничего не отвечает
    const i = idx(e.target);
    // Следующий вопрос тоже с вводом — сначала переводим туда курсор, потом проверяем
    // (иначе поле блокируется раньше и iPhone может спрятать клавиатуру).
    const nxt = e.target.value.trim() && results[i] === undefined && qs[i + 1]?.type === 'write'
      && results[i + 1] === undefined && box(i + 1).querySelector('input');
    if (nxt) nxt.focus(); else e.target.blur();
    grade(i, e.target.value);
  };
  form.onclick = e => {
    if (e.target.closest('[data-ans]')) { const i = idx(e.target); grade(i, box(i).querySelector('input').value); }
    if (e.target.closest('[data-right]')) {
      const i = idx(e.target);
      results[i] = true;
      paint(i);
      if (finished) score(); else progress(); // и после итога можно поправить — итог пересчитается
    }
  };
  // Итог: когда ответил на всё, или раньше — по кнопке (неотвеченные считаются ошибкой).
  function finish() {
    if (finished) return;
    finished = true;
    qs.forEach((q, i) => { if (results[i] === undefined) results[i] = false; paint(i); });
    SFX.play('done', 0.3);
    score();
  }
  function score() {
    const { right } = Q.tally(results);
    const pct = Math.round((right / qs.length) * 100);
    app.querySelector('#tprog').textContent = `Готово · верно ${right} из ${qs.length}`;
    app.querySelector('#tend').innerHTML = `<div class="score ${pct >= 80 ? 'good' : pct >= 50 ? '' : 'bad'}">
      <b>${pct}%</b><span>Верно ${right} из ${qs.length}${right < qs.length ? ' · ошибки отмечены красным' : ' — без ошибок!'}</span>
      <div class="row"><button type="button" id="again">Новый тест</button><a class="btn ghost" href="#/learn/${set.id}">Заучивание</a></div></div>`;
    app.querySelector('#again').onclick = () => viewTest(set);
  }
  form.onsubmit = e => {
    e.preventDefault();
    // Набранные, но не отправленные слова сначала проверяем — иначе верный ответ ушёл бы в ошибки.
    qs.forEach((q, i) => { if (q.type === 'write') grade(i, box(i).querySelector('input').value, true); }); // без хора звуков
    if (finished) return; // проверка могла сама закончить тест
    const left = qs.length - Q.tally(results).answered;
    if (left && !confirm(`Ещё ${left} без ответа — они засчитаются как ошибки. Закончить?`)) return;
    finish();
  };
  progress();
}

// ---------- игра «Пары» ----------
function viewMatch(set) {
  if (empty(set, 2)) return;
  const best = () => (set.best ? `Рекорд: ${(set.best / 1000).toFixed(1)} с` : 'Рекорда пока нет');
  app.innerHTML = `${back(set)}<h1>Пары</h1><p>Соедини слово с переводом как можно быстрее. За ошибку +1 секунда.</p>
    <p class="muted">${best()}</p><button id="go" class="big">Начать</button>`;
  app.querySelector('#go').onclick = () => {
    const picked = L.pickDistinct(set.cards, 6);
    if (picked.length < 3) return alert('Для игры нужно хотя бы 3 разных слова с разными переводами.');
    const tiles = L.shuffle(picked.flatMap(c => [{ id: c.id, text: c.term, en: 1 }, { id: c.id, text: c.def }]));
    const t0 = performance.now();
    let penalty = 0, sel = null, left = picked.length;
    app.innerHTML = `${back(set)}<div class="row between"><b id="time">0.0 с</b><span class="muted">${best()}</span></div>
      <div class="grid">${tiles.map((t, i) => `<button class="tile" data-i="${i}" ${t.en ? 'lang="en"' : ''}>${esc(t.text)}</button>`).join('')}</div>`;
    const time = app.querySelector('#time');
    const tick = setInterval(() => {
      if (!time.isConnected) return clearInterval(tick);
      time.textContent = `${((performance.now() - t0 + penalty) / 1000).toFixed(1)} с`;
    }, 100);
    app.querySelector('.grid').onclick = async e => {
      const b = e.target.closest('.tile');
      if (!b || b.classList.contains('gone')) return;
      if (!sel) { sel = b; b.classList.add('sel'); return; }
      if (sel === b) { b.classList.remove('sel'); sel = null; return; }
      const a = tiles[sel.dataset.i], c = tiles[b.dataset.i];
      const pair = sel;
      sel = null;
      pair.classList.remove('sel');
      if (a.id === c.id && a.en !== c.en) {
        pair.classList.add('gone'); b.classList.add('gone');
        SFX.play('right');
        if (--left) return;
        SFX.play('done', 0.3);
        clearInterval(tick);
        markDay();
        const ms = performance.now() - t0 + penalty;
        const record = !set.best || ms < set.best;
        if (record) { set = { ...set, best: ms }; await save(set); }
        app.innerHTML = `${back(set)}<div class="done"><h2>${(ms / 1000).toFixed(1)} с ${record ? '— новый рекорд! 🏆' : ''}</h2>
          <p class="muted">${best()}</p><button id="again" class="big">Ещё раз</button></div>`;
        app.querySelector('#again').onclick = () => viewMatch(set);
      } else {
        penalty += 1000;
        SFX.play('wrong');
        [pair, b].forEach(x => { x.classList.add('bad'); setTimeout(() => x.classList.remove('bad'), 400); });
      }
    };
  };
}

// ---------- запуск ----------
(async () => {
  try {
    [sets, meta] = await Promise.all([DB.allSets(), DB.getMeta()]);
    sets.sort((a, b) => a.created - b.created);
    P.loadIpa(await DB.getIpa().catch(() => ({})));
    // Новая транскрипция пришла из словаря — сохраняем в телефоне (пачкой, раз в секунду).
    let ipaTimer;
    P.onNewIpa(() => { clearTimeout(ipaTimer); ipaTimer = setTimeout(() => DB.saveIpa(P.ipaMap()).catch(() => {}), 1000); });
  } catch (e) {
    app.innerHTML = `<p class="bad">Не открылась память телефона: ${esc(e.message)}</p>`;
    return;
  }
  window.onhashchange = route;
  route();
})();

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
