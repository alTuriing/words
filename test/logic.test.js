import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../store.js';
import * as L from '../learn.js';
import * as R from '../srs.js';
import * as Q from '../quiz.js';

// Живой список в том виде, как его вставляют: из Quizlet (через таб) и вручную (разные тире).
const PASTE = [
  'achieve\tдостигать',
  'to run - бежать, управлять',
  'well-known — известный',
  'reliable – надёжный',
  'though = хотя',
  'meaningful-значимый',            // дефис без пробелов — не разделитель
  '',
  'ab - ',                           // нет перевода
  'look forward to - с нетерпением ждать',
  'get used to — привыкать',
  'appointment - встреча (по записи)',
];

const seeded = (seed = 1) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

function demoSet() {
  const { cards } = S.parseList(PASTE.join('\n'));
  return cards.reduce((s, c) => S.addCard(s, c.term, c.def), S.newSet('Unit 5'));
}

test('вставка списка: все разделители и плохие строки', () => {
  const { cards, bad } = S.parseList(PASTE.join('\r\n'));
  assert.equal(cards.length, 8);
  assert.deepEqual(cards[0], { term: 'achieve', def: 'достигать' });
  assert.deepEqual(cards[2], { term: 'well-known', def: 'известный' });
  assert.deepEqual(cards[1], { term: 'to run', def: 'бежать, управлять' });
  assert.deepEqual(bad, ['meaningful-значимый', 'ab -']);
});

test('готовый набор из Quizlet: ровно 70 слов, все распознаны, без повторов', async () => {
  const { readFileSync } = await import('node:fs');
  const txt = readFileSync(new URL('../sets/quizlet-1.txt', import.meta.url), 'utf8');
  const { cards, bad } = S.parseList(txt);
  assert.deepEqual(bad, []);
  assert.equal(cards.length, 70);
  assert.equal(new Set(cards.map(c => L.norm(c.term))).size, 70, 'нет повторов');
  assert.deepEqual([cards[0].term, cards[69].term], ['relic', 'hangover']);
  // фразы и особые случаи принимаются как ответ
  const t = term => cards.find(c => c.term === term).term;
  assert.ok(L.isCorrect('hunch', t('to hunch')));
  assert.ok(L.isCorrect('say what', t('say what?')));
  assert.ok(L.isCorrect('I couldn’t agree more', t("I couldn't agree more")));
  assert.ok(L.isCorrect('knelt', t('kneel, knelt, knelt')));
  assert.ok(L.isCorrect('here you are', t('Here you are')));
  const idx = JSON.parse(readFileSync(new URL('../sets/index.json', import.meta.url), 'utf8'));
  assert.ok(idx.every(r => /^[a-z0-9_-]+\.txt$/i.test(r.file) && r.title.trim()), 'перечень проходит фильтр приложения');
});

test('картинки готового набора: на все 70 слов, свои фото не трогаем, опасные имена отбрасываем', async () => {
  const { readFileSync, existsSync } = await import('node:fs');
  const txt = readFileSync(new URL('../sets/quizlet-1.txt', import.meta.url), 'utf8');
  const map = JSON.parse(readFileSync(new URL('../sets/img/quizlet-1/index.json', import.meta.url), 'utf8'));
  let set = S.parseList(txt).cards.reduce((s, c) => S.addCard(s, c.term, c.def), S.newSet('Q'));
  const todo = S.imagesToAdd(set, map);
  assert.equal(todo.length, 70, 'картинка есть для каждого слова');
  for (const t of todo) assert.ok(existsSync(new URL(`../sets/img/quizlet-1/${t.file}`, import.meta.url)), `файл ${t.file} на месте`);
  const own = set.cards.find(c => c.term === 'deer');
  set = S.editCard(set, own.id, own.term, own.def, 'data:image/jpeg;base64,MINE');
  assert.ok(!S.imagesToAdd(set, map).some(t => t.id === own.id), 'своё фото не заменяем');
  assert.equal(S.imagesToAdd(set, map).length, 69);
  set = S.editCard(set, set.cards[0].id, 'RELIC', set.cards[0].def);
  assert.ok(S.imagesToAdd(set, map).some(t => t.id === set.cards[0].id), 'регистр букв не мешает');
  const evil = S.imagesToAdd(set, { relic: '../../x.jpg', herring: 'a.png', deer: '01.jpg', plague: 5 });
  assert.deepEqual(evil, [], 'чужие пути и не-jpg отброшены, у deer своё фото');
  assert.deepEqual(S.imagesToAdd(set, null), []);
  // убрал картинку сам — кнопка её не возвращает, и это переживает резервную копию
  const herring = set.cards.find(c => c.term === 'herring');
  set = S.editCard(set, herring.id, herring.term, herring.def, null);
  assert.ok(!S.imagesToAdd(set, map).some(t => t.id === herring.id), 'убранную картинку не возвращаем');
  const back = S.readBackup(JSON.parse(JSON.stringify({ app: 'words', sets: [set] })));
  assert.ok(!S.imagesToAdd(back.sets[0], map).some(t => t.id === herring.id), 'и после восстановления из копии');
  set = S.editCard(set, herring.id, herring.term, herring.def, 'data:image/jpeg;base64,NEW');
  assert.equal(set.cards.find(c => c.id === herring.id).noImg, undefined, 'поставил новое фото — отметка снята');
});

test('все готовые наборы: слова распознаются, без повторов, картинка на каждое слово', async () => {
  const { readFileSync, existsSync } = await import('node:fs');
  const read = p => readFileSync(new URL(`../sets/${p}`, import.meta.url), 'utf8');
  const idx = JSON.parse(read('index.json'));
  const expect = { 'quizlet-1.txt': 70, 'quizlet-2.txt': 35 };
  for (const r of idx) {
    const { cards, bad } = S.parseList(read(r.file));
    assert.deepEqual(bad, [], `${r.file}: все строки поняты`);
    if (expect[r.file]) assert.equal(cards.length, expect[r.file], `${r.file}: число слов`);
    assert.equal(new Set(cards.map(c => L.norm(c.term))).size, cards.length, `${r.file}: без повторов`);
    if (!r.images) continue;
    const map = JSON.parse(read(`img/${r.images}/index.json`));
    const todo = S.imagesToAdd(cards.reduce((s, c) => S.addCard(s, c.term, c.def), S.newSet('x')), map);
    assert.equal(todo.length, cards.length, `${r.file}: картинка на каждое слово`);
    for (const t of todo) assert.ok(existsSync(new URL(`../sets/img/${r.images}/${t.file}`, import.meta.url)), `${r.images}/${t.file}`);
  }
  // в новом наборе: фразы и слова-обороты принимаются как ответ
  const q2 = S.parseList(read('quizlet-2.txt')).cards;
  const t = term => q2.find(c => c.term === term).term;
  assert.ok(L.isCorrect('drag', t('to drag')));
  assert.ok(L.isCorrect('In 2 hours', t('in 2 hours')));
  assert.ok(L.isCorrect('my g', t('my G')));
});

test('набор: добавить, исправить, удалить, фото', () => {
  let s = S.newSet('  Мой   набор ');
  assert.equal(s.title, 'Мой набор');
  assert.throws(() => S.newSet('  '));
  s = S.addCard(s, ' apple ', 'яблоко', 'data:image/jpeg;base64,AAA');
  assert.throws(() => S.addCard(s, 'pear', ' '));
  const id = s.cards[0].id;
  const before = s;
  s = S.editCard(s, id, 'apple', 'яблоко (фрукт)');
  assert.equal(s.cards[0].img, 'data:image/jpeg;base64,AAA', 'фото сохраняется, если не трогали');
  assert.equal(before.cards[0].def, 'яблоко', 'старый набор не меняется');
  s = S.editCard(s, id, 'apple', 'яблоко', null);
  assert.equal(s.cards[0].img, undefined, 'фото убрано');
  assert.throws(() => S.editCard(s, 'нет', 'a', 'b'));
  assert.equal(S.removeCard(s, id).cards.length, 0);
});

test('проверка ответа: регистр, ё, to, варианты', () => {
  assert.ok(L.isCorrect('Achieve ', 'achieve'));
  assert.ok(L.isCorrect('run', 'to run'));
  assert.ok(L.isCorrect('to run', 'run'));
  assert.ok(L.isCorrect('get used to', 'get used to'));
  assert.ok(L.isCorrect('look forward to', 'look forward to'));
  assert.ok(L.isCorrect('colour', 'color / colour'));
  assert.ok(!L.isCorrect('', 'achieve'));
  assert.ok(!L.isCorrect('achive', 'achieve'));
  assert.ok(L.isCorrect('ещё', 'еще'));
});

test('заучивание: доходит до конца, ошибка возвращает слово', () => {
  const set = demoSet();
  const s = L.startLearn(set.cards, seeded(7));
  let steps = 0, firstWrong = true;
  for (let q; (q = L.next(s)); steps++) {
    assert.ok(steps < 1000, 'зациклилось');
    assert.ok(s.queue.length <= L.ROUND);
    if (q.type === 'choice') {
      assert.ok(q.options.includes(q.card.def));
      assert.equal(new Set(q.options).size, q.options.length, 'варианты не повторяются');
      assert.equal(q.options.length, Math.min(4, set.cards.length));
    }
    const ok = !(firstWrong && q.type === 'write');
    if (!ok) { firstWrong = false; assert.equal(s.level.get(q.card.id), 1); }
    L.answer(s, ok);
    if (!ok) assert.equal(s.queue.at(-1).id, q.card.id, 'ошибка уходит в конец раунда');
  }
  assert.equal(L.learned(s), set.cards.length);
  assert.equal(steps, set.cards.length * 2 + 1);
});

test('заучивание продолжается с сохранённого уровня', () => {
  const set = demoSet();
  const cards = set.cards.map((c, i) => ({ ...c, lvl: i < 3 ? 2 : 1 }));
  const s = L.startLearn(cards, seeded(3));
  assert.equal(L.learned(s), 3);
  assert.equal(L.next(s).type, 'write');
});

test('расписание: интервалы, ошибка — на завтра, серия дней', () => {
  const now = new Date(2026, 11, 2, 21, 30).getTime();
  const day = n => new Date(2026, 11, 2 + n).getTime();
  assert.deepEqual(R.schedule(now), { box: 0, due: day(1) });
  let c = { ...R.schedule(now) };
  assert.ok(!R.isDue(c, now));
  assert.ok(R.isDue(c, day(1)));
  const got = [];
  for (let i = 0; i < 8; i++) { c = R.review(c, true, now); got.push((c.due - day(0)) / 864e5); }
  assert.deepEqual(got.map(Math.round), [3, 7, 14, 30, 60, 120, 120, 120]);
  assert.deepEqual(R.review(c, false, now), { box: 0, due: day(1) });
  assert.equal(R.dayKey(now), '2026-12-02');
  assert.equal(R.streak(['2026-11-30', '2026-12-01', '2026-12-02'], now), 3);
  assert.equal(R.streak(['2026-11-30', '2026-12-01'], now), 2, 'сегодня ещё не занимался — серия жива');
  assert.equal(R.streak(['2026-11-29'], now), 0);
});

test('тест: нужное число вопросов, все типы, проверка', () => {
  const set = demoSet();
  const types = Object.keys(Q.TYPES);
  const qs = Q.makeQuiz(set.cards, 8, types, seeded(5));
  assert.equal(qs.length, 8);
  assert.equal(new Set(qs.map(q => q.card.id)).size, 8, 'слова не повторяются');
  for (const t of types) assert.ok(qs.some(q => q.type === t), `есть тип ${t}`);
  for (const q of qs) {
    const right = q.type === 'write' ? q.card.term : q.type === 'tf' ? String(q.truth) : q.card.def;
    assert.ok(Q.check(q, right), `${q.type}: верный ответ принят`);
    assert.ok(!Q.check(q, q.type === 'tf' ? String(!q.truth) : 'ерунда'), `${q.type}: неверный отклонён`);
    if (q.type === 'tf' && !q.truth) assert.notEqual(q.shown, q.card.def);
    if (q.type === 'match') assert.ok(q.options.includes(q.card.def));
  }
  assert.equal(Q.makeQuiz(set.cards, 3, ['match'], seeded(1)).length, 3);
  assert.equal(Q.makeQuiz(set.cards, 1, ['match'], seeded(1))[0].type, 'choice', 'одно слово в пары не соединить');
});

test('тест: счётчик ответов и текст правильного ответа', () => {
  const r = new Array(4);
  assert.deepEqual(Q.tally(r), { answered: 0, right: 0, done: false });
  r[0] = true; r[2] = false;
  assert.deepEqual(Q.tally(r), { answered: 2, right: 1, done: false });
  r[1] = true; r[3] = true;
  assert.deepEqual(Q.tally(r), { answered: 4, right: 3, done: true });
  const card = { term: 'lure', def: 'приманивать' };
  assert.equal(Q.correctText({ type: 'write', card }), 'lure');
  assert.equal(Q.correctText({ type: 'choice', card }), 'приманивать');
  assert.equal(Q.correctText({ type: 'match', card }), 'приманивать');
  assert.equal(Q.correctText({ type: 'tf', card, truth: true }), 'Верно');
  assert.equal(Q.correctText({ type: 'tf', card, truth: false }), 'Неверно, «lure» — это «приманивать»');
});

test('звуки: правильно/неправильно/конец, выключатель, без звука в браузере — без ошибок', async () => {
  const SFX = await import('../sfx.js');
  const store = {};
  globalThis.localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } };
  const started = [];
  class FakeAudio {
    constructor() { this.state = 'suspended'; this.currentTime = 10; this.destination = {}; FakeAudio.n++; FakeAudio.last = this; }
    resume() { this.state = 'running'; FakeAudio.resumed++; }
    createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: x => x }; }
    createOscillator() { const o = { frequency: {}, connect: g => g, start: t => started.push({ f: o.frequency.value, t, type: o.type }), stop() {} }; return o; }
  }
  FakeAudio.n = 0; FakeAudio.resumed = 0;
  try {
    SFX.play('right'); // в Node нет AudioContext — просто тишина
    globalThis.AudioContext = FakeAudio;
    assert.equal(SFX.enabled(), true, 'по умолчанию звуки включены');
    SFX.play('right');
    assert.deepEqual(started.map(s => s.f), [659.25, 987.77], '«дин-дон»: вторая нота выше');
    assert.equal(FakeAudio.resumed, 1, 'усыплённый звук будим');
    started.length = 0;
    SFX.play('wrong');
    assert.ok(started[1].f < started[0].f, '«бу-бу»: вниз');
    started.length = 0;
    SFX.play('done', 0.3);
    assert.equal(started.length, 4);
    assert.ok(started[0].t >= 10.3, 'мелодия конца начинается с задержкой');
    started.length = 0;
    SFX.setEnabled(false);
    SFX.play('right'); SFX.play('nope');
    assert.equal(started.length, 0, 'выключено — тишина');
    SFX.setEnabled(true);
    assert.equal(SFX.enabled(), true);
    assert.equal(FakeAudio.n, 1, 'один звуковой движок на всё приложение');
    // iPhone отказал разбудить звук (звонок, вызов не по нажатию) — без необработанной ошибки
    let unhandled = 0;
    const onUnhandled = () => { unhandled++; };
    process.on('unhandledRejection', onUnhandled);
    FakeAudio.last.state = 'interrupted';
    FakeAudio.last.resume = () => Promise.reject(new Error('NotAllowedError'));
    SFX.play('right');
    await new Promise(r => setTimeout(r, 20));
    process.off('unhandledRejection', onUnhandled);
    assert.equal(unhandled, 0, 'отказ iPhone не превращается в ошибку');
  } finally { delete globalThis.AudioContext; delete globalThis.localStorage; }
});

test('резервная копия: туда-обратно и защита от мусора', () => {
  let set = demoSet();
  set = S.addCard(set, 'cat', 'кот', 'data:image/jpeg;base64,AAA');
  set = S.patchCard(set, set.cards[0].id, { lvl: 2, box: 1, due: 123 });
  set = { ...set, src: 'unit1.txt', best: 4200 };
  const file = JSON.parse(JSON.stringify({ app: 'words', v: 1, sets: [set], days: ['2026-12-02'] }));
  const back = S.readBackup(file);
  assert.deepEqual(back.sets[0].cards, set.cards);
  assert.equal(back.sets[0].title, set.title);
  assert.equal(back.sets[0].src, 'unit1.txt', 'отметка «готовый набор» переживает копию');
  assert.equal(back.sets[0].best, 4200);
  assert.deepEqual(back.days, ['2026-12-02']);
  assert.throws(() => S.readBackup({ sets: [] }));
  const junk = S.readBackup({ app: 'words', sets: [{ id: 'x', title: 't', cards: [
    { id: 'a', term: 'a', def: 'b', img: 'javascript:alert(1)', lvl: 'NaN', evil: 1 }, { id: 1 }] }, null], days: ['x', 5] });
  assert.deepEqual(junk.sets[0].cards, [{ id: 'a', term: 'a', def: 'b' }]);
  assert.deepEqual(junk.days, []);
  const evil = S.readBackup({ app: 'words', sets: [
    { id: 'x"><img src=x onerror=alert(1)>', title: 't', cards: [] },
    { id: 'a/b', title: 't', cards: [] },
    { id: 'ok', title: 't', cards: [{ id: '"><svg onload=1>', term: 'a', def: 'b' }] }] });
  assert.deepEqual(evil.sets.map(s => s.id), ['ok'], 'опасные id наборов отброшены');
  assert.deepEqual(evil.sets[0].cards, [], 'опасные id слов отброшены');
});

test('апострофы: прямой и «умный» с iPhone считаются одинаковыми', () => {
  assert.ok(L.isCorrect("don't", 'don’t'));
  assert.ok(L.isCorrect('don’t', "don't"));
});

test('произношение: из настоящих ответов словаря и Commons берём американскую запись mp3 и транскрипцию', async () => {
  const { pickPron, pickMp3 } = await import('../pron.js');
  const { readFileSync } = await import('node:fs');
  const fx = n => JSON.parse(readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url), 'utf8'));
  assert.deepEqual(pickPron(fx('achieve')), { curid: '1755100', ipa: '/əˈtʃiːv/' });
  assert.equal(pickPron(fx('reliable')).curid, '1316229');
  assert.equal(pickPron(fx('look_forward_to')).curid, '79048941', 'у фразы есть хоть какая-то запись');
  assert.equal(pickMp3(fx('commons_1755100'), '1755100'),
    'https://upload.wikimedia.org/wikipedia/commons/transcoded/8/83/En-us-achieve.ogg/En-us-achieve.ogg.mp3');
  assert.equal(pickMp3(fx('commons_1755100'), '999'), null, 'чужой номер — нет записи');
  assert.equal(pickMp3({ query: { pages: { 1: { videoinfo: [{ derivatives: [{ type: 'audio/mpeg', src: 'https://evil.example/x.mp3' }] }] } } } }, '1'), null, 'только с upload.wikimedia.org');
  assert.equal(pickPron({ title: 'No Definitions Found' }), null, 'слова нет в словаре — читает голос телефона');
  assert.equal(pickPron([{ phonetics: [{ audio: '' }] }]), null);
});

test('произношение: сбой сервиса не запоминается, «слово не найдено» — запоминается', async () => {
  const { lookup } = await import('../pron.js');
  const { readFileSync } = await import('node:fs');
  const fx = n => readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url), 'utf8');
  const calls = [];
  let mode = 500;
  const orig = globalThis.fetch;
  globalThis.fetch = async url => {
    calls.push(url);
    if (url.includes('dictionaryapi') && url.includes('zzqx')) return new Response('{}', { status: 404 });
    if (mode !== 200) return new Response('busy', { status: mode });
    return new Response(fx(url.includes('commons') ? 'commons_1755100' : 'achieve'), { status: 200 });
  };
  try {
    assert.equal(await lookup('achieve'), null, 'словарь занят (500) — пока без записи');
    mode = 200;
    const p = await lookup('Achieve');
    assert.ok(p?.audio?.endsWith('En-us-achieve.ogg.mp3'), 'после сбоя пробуем снова и получаем запись');
    assert.equal(p.ipa, '/əˈtʃiːv/');
    assert.equal(await lookup('zzqx'), null);
    const n = calls.length;
    assert.equal(await lookup('zzqx'), null);
    assert.equal(calls.length, n, '404 запомнили — второй раз не спрашиваем');
  } finally { globalThis.fetch = orig; }
});

test('подсказки перевода: из настоящих ответов Викисловаря и MyMemory', async () => {
  const T = await import('../translate.js');
  const { readFileSync } = await import('node:fs');
  const fx = n => JSON.parse(readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url), 'utf8'));
  assert.deepEqual(T.fromWiktionary(fx('wiktionary_carve')).slice(0, 3), ['резать', 'вырезать', 'разрезать'], 'без знаков ударения');
  assert.ok(T.fromWiktionary(fx('wiktionary_vice')).includes('порок'));
  assert.deepEqual(T.fromWiktionary({ parse: { wikitext: '==Russian==\n{{t|ru|не то}}' } }), [], 'только английская часть статьи');
  assert.deepEqual(T.fromWiktionary({ parse: { wikitext: '==English==\n{{t+|ru|[[делать|делает]] [[вид]]}}\n==French==' } }), ['делает вид'], 'вики-ссылки чистим');
  assert.deepEqual(T.fromWiktionary({ error: 'missingtitle' }), []);
  const mm = T.fromMyMemory({ responseStatus: 200, responseData: { translatedText: 'Звучит неплохо.' }, matches: [
    { translation: 'Звучит неплохо', quality: 74 }, { translation: 'Отличная идея', quality: '74' },
    { translation: 'Sziasztok!', quality: 80 }, { translation: 'мусор', quality: 0 }, { translation: 'sounds good', quality: 90 }] }, 'sounds good');
  assert.deepEqual(mm, ['Звучит неплохо', 'Отличная идея'], 'без латиницы, без повторов, только уверенные');
  assert.throws(() => T.fromMyMemory({ responseStatus: 403, responseData: { translatedText: 'MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS' } }, 'x'),
    'кончился лимит — это сбой, а не «подсказок нет»');
  // частое слово: основные переводы на подстранице
  assert.deepEqual(T.wikiRefs(fx('wiktionary_water')), { sub: true, see: null });
  assert.ok(T.fromWiktionary(fx('wiktionary_water_translations')).includes('вода'));
  assert.equal(T.wikiRefs(fx('wiktionary_colour')).see, 'color', 'британское написание → американское');
  assert.equal(T.wikiRefs({ parse: { wikitext: '==English==\n{{trans-see|hue, tint|color}}' } }).see, 'color', 'с пояснением — страница последней');
});

test('подсказки перевода: подстраница переводов первой, trans-see, сбой Викисловаря → MyMemory', async () => {
  const T = await import('../translate.js');
  const { readFileSync } = await import('node:fs');
  const raw = n => readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url), 'utf8');
  const orig = globalThis.fetch;
  const calls = [];
  let wikiDown = false, subDown = false;
  globalThis.fetch = async url => {
    const u = decodeURIComponent(url);
    calls.push(u);
    const page = u.match(/page=([^&]+)/)?.[1];
    if (u.includes('wiktionary')) {
      if (wikiDown) return new Response('busy', { status: 429 });
      if (page === 'water' || page === 'Water') return new Response(raw('wiktionary_water'));
      if (page === 'water/translations' || page === 'Water/translations') {
        return subDown ? new Response('busy', { status: 429 }) : new Response(raw('wiktionary_water_translations'));
      }
      if (page === 'colour') return new Response(raw('wiktionary_colour'));
      if (page === 'color') return new Response(JSON.stringify({ parse: { wikitext: '==English==\n{{t+|ru|цвет}}' } }));
      return new Response(JSON.stringify({ error: { code: 'missingtitle' } }));
    }
    return new Response(JSON.stringify({ responseStatus: 200, responseData: { translatedText: 'Кот' }, matches: [] }));
  };
  try {
    const water = await T.suggest('water');
    assert.equal(water[0], 'вода', 'главное значение — первым');
    assert.deepEqual(await T.suggest('colour'), ['цвет']);
    // не загрузилась только подстраница — переводы с основной страницы остаются
    subDown = true;
    const partial = await T.suggest('Water');
    subDown = false;
    assert.ok(partial.includes('поливать') && !partial.includes('вода'), 'основная страница не потерялась');
    wikiDown = true;
    assert.deepEqual(await T.suggest('cat'), ['Кот'], 'Викисловарь ограничил запросы — спросили запасной');
    wikiDown = false;
    calls.length = 0;
    await T.suggest('cat');
    assert.ok(calls.some(u => u.includes('wiktionary')), 'результат при сбое не запомнили — спросили снова');
  } finally { globalThis.fetch = orig; }
});

test('подсказки перевода: Викисловарь, иначе MyMemory; кэш; «to drag» → «drag»', async () => {
  const T = await import('../translate.js');
  const calls = [];
  const orig = globalThis.fetch;
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status });
  globalThis.fetch = async url => {
    calls.push(decodeURIComponent(url));
    if (url.includes('wiktionary') && url.includes('page=drag')) return json({ parse: { wikitext: '==English==\n{{t+|ru|тащить}} {{t|ru|волочить}}' } });
    if (url.includes('wiktionary')) return json({ error: { code: 'missingtitle' } });
    if (url.includes('mymemory')) return json({ responseStatus: 200, responseData: { translatedText: 'Договорились' }, matches: [] });
    return json({}, 404);
  };
  try {
    assert.deepEqual(await T.suggest('to drag'), ['тащить', 'волочить']);
    assert.ok(calls.some(u => u.includes('page=drag')), 'ищем без «to»');
    assert.deepEqual(await T.suggest('Sounds Good'), ['Договорились'], 'нет статьи — запасной переводчик');
    assert.ok(calls.some(u => u.includes('page=sounds good')), 'вторая попытка — строчными');
    const n = calls.length;
    await T.suggest('to drag');
    assert.equal(calls.length, n, 'повтор — из кэша');
    assert.deepEqual(await T.suggest('порок'), [], 'русское слово не ищем');
    globalThis.fetch = async () => { throw new Error('offline'); };
    assert.deepEqual(await T.suggest('ostrich'), [], 'нет сети — пусто, без ошибки');
  } finally { globalThis.fetch = orig; }
});

test('транскрипции в телефоне: показываются без сети, новые сохраняются, переживают копию', async () => {
  const P = await import('../pron.js');
  const { readFileSync } = await import('node:fs');
  const raw = n => readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url), 'utf8');
  const orig = globalThis.fetch;
  const saved = [];
  P.onNewIpa((w, ipa) => saved.push([w, ipa]));
  try {
    // 1) без сети, но транскрипция уже сохранена — видна сразу и без запросов
    let fetched = 0;
    globalThis.fetch = async () => { fetched++; throw new Error('offline'); };
    P.loadIpa({ Ostrich: '/ˈɒstrɪtʃ/', bad: 5, long: 'x'.repeat(200) });
    const el = { isConnected: true, textContent: '' };
    P.ipaInto(el, 'ostrich');
    assert.equal(el.textContent, '/ˈɒstrɪtʃ/', 'без сети сохранённая транскрипция видна');
    await new Promise(r => setTimeout(r, 10));
    assert.ok(fetched > 0, 'запрос за записью голоса всё равно ушёл (без сети — тихо не прошёл)');
    assert.equal(el.textContent, '/ˈɒstrɪtʃ/', 'неудачный запрос транскрипцию не стёр');
    const m = P.ipaMap();
    assert.equal(m.ostrich, '/ˈɒstrɪtʃ/', 'ключи строчными');
    assert.ok(!('bad' in m) && !('long' in m) && !('Ostrich' in m), 'мусор не загружаем');
    // 2) с сетью — новая транскрипция из словаря запоминается и отдаётся приложению на сохранение
    globalThis.fetch = async url => new Response(raw(String(url).includes('commons') ? 'commons_1755100' : 'reliable'));
    const el2 = { isConnected: true, textContent: '' };
    P.ipaInto(el2, 'reliable');
    await new Promise(r => setTimeout(r, 20));
    assert.equal(el2.textContent, '/ɹɪˈlaɪəbəl/');
    assert.deepEqual(saved.at(-1), ['reliable', '/ɹɪˈlaɪəbəl/']);
    assert.equal(P.ipaMap().reliable, '/ɹɪˈlaɪəbəl/');
    // 3) резервная копия
    const back = S.readBackup(JSON.parse(JSON.stringify({ app: 'words', sets: [], ipa: { ...P.ipaMap(), evil: { x: 1 }, arr: [1] } })));
    assert.equal(back.ipa.reliable, '/ɹɪˈlaɪəbəl/');
    assert.equal(back.ipa.ostrich, '/ˈɒstrɪtʃ/');
    assert.ok(!('evil' in back.ipa) && !('arr' in back.ipa), 'не-строки из файла отброшены');
    assert.deepEqual(S.readBackup({ app: 'words', sets: [] }).ipa, {}, 'старая копия без транскрипций — тоже ок');
  } finally { globalThis.fetch = orig; P.onNewIpa(() => {}); }
});

test('«Пары»: без одинаковых плиток', () => {
  const cards = [
    { id: '1', term: 'bank', def: 'банк' }, { id: '2', term: 'bank', def: 'берег' },
    { id: '3', term: 'Apple', def: 'яблоко' }, { id: '4', term: 'apple', def: 'яблоко' },
    { id: '5', term: 'run', def: 'бежать' }, { id: '6', term: 'jog', def: 'бежать' },
    { id: '7', term: 'cat', def: 'кот' },
  ];
  for (let seed = 1; seed < 50; seed++) {
    const p = L.pickDistinct(cards, 6, seeded(seed));
    assert.equal(new Set(p.map(c => L.norm(c.term))).size, p.length);
    assert.equal(new Set(p.map(c => L.norm(c.def))).size, p.length);
    assert.equal(p.length, 4);
  }
});
