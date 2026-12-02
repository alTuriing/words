// Режим «Тест»: вопросы разных типов делятся поровну, проверка — после ответа на все.
import { shuffle, isCorrect } from './learn.js';

export const TYPES = { choice: 'Выбор ответа', write: 'Ввод слова', tf: 'Верно / неверно', match: 'Пары' };

export function makeQuiz(cards, count, types, rnd = Math.random) {
  const picked = shuffle(cards, rnd).slice(0, count);
  const defs = [...new Set(cards.map(c => c.def))];
  const others = c => shuffle(defs.filter(d => d !== c.def), rnd);
  const choice = c => ({ type: 'choice', card: c, options: shuffle([c.def, ...others(c).slice(0, 3)], rnd) });
  const qs = [];
  let i = 0;
  types.forEach((t, ti) => {
    const n = Math.floor(picked.length / types.length) + (ti < picked.length % types.length ? 1 : 0);
    const chunk = picked.slice(i, (i += n));
    if (t === 'match') {
      for (let g = 0; g < chunk.length; g += 5) {
        const grp = chunk.slice(g, g + 5);
        if (grp.length < 2) { qs.push(...grp.map(choice)); continue; } // одно слово в пары не соединишь
        const options = shuffle([...new Set(grp.map(c => c.def))], rnd);
        qs.push(...grp.map(c => ({ type: 'match', card: c, options, group: g })));
      }
    } else {
      for (const c of chunk) {
        if (t === 'choice') qs.push(choice(c));
        else if (t === 'write') qs.push({ type: 'write', card: c });
        else {
          const o = others(c);
          const truth = !o.length || rnd() < 0.5;
          qs.push({ type: 'tf', card: c, shown: truth ? c.def : o[0], truth });
        }
      }
    }
  });
  return qs;
}

// Что показать как правильный ответ после ошибки.
export const correctText = q => (q.type === 'write' ? q.card.term
  : q.type === 'tf' ? (q.truth ? 'Верно' : `Неверно, «${q.card.term}» — это «${q.card.def}»`) : q.card.def);

// results[i]: undefined — ещё не ответил, true/false — верно/неверно.
export function tally(results) {
  const answered = results.filter(r => r !== undefined).length;
  return { answered, right: results.filter(r => r === true).length, done: answered === results.length };
}

// a — то, что ответил человек: текст, выбранный перевод или 'true' / 'false'.
export function check(q, a) {
  if (q.type === 'write') return isCorrect(a, q.card.term);
  if (q.type === 'tf') return a === String(q.truth);
  return a === q.card.def;
}
