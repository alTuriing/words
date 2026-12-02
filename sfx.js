// Звуки ответов: синтезируются прямо в телефоне (Web Audio) — без файлов, работают и без интернета.
// На iPhone звук «включается» только по нажатию: первый play() всегда вызывается из обработчика нажатия.

// [частота Гц, начало с, длительность с, форма волны, громкость]
export const SOUNDS = {
  right: [[659.25, 0, 0.12, 'sine', 0.22], [987.77, 0.09, 0.25, 'sine', 0.22]],          // ми → си: «дин-дон»
  wrong: [[220, 0, 0.14, 'triangle', 0.3], [164.81, 0.13, 0.28, 'triangle', 0.3]],       // вниз: «бу-бу»
  done: [[523.25, 0, 0.16, 'sine', 0.2], [659.25, 0.12, 0.16, 'sine', 0.2],
    [783.99, 0.24, 0.16, 'sine', 0.2], [1046.5, 0.36, 0.45, 'sine', 0.22]],             // до-ми-соль-до
};

const KEY = 'sfx';
export function enabled() {
  try { return globalThis.localStorage?.getItem(KEY) !== '0'; } catch { return true; } // приватный режим — звуки включены
}
export function setEnabled(on) {
  try { globalThis.localStorage?.setItem(KEY, on ? '1' : '0'); } catch { /* не сохранилось — не страшно */ }
}

let ctx;
// delay — через сколько секунд начать (чтобы мелодия конца не наложилась на «дин-дон» последнего ответа).
export function play(kind, delay = 0) {
  const notes = SOUNDS[kind];
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!notes || !AC || !enabled()) return;
  try {
    ctx ??= new AC();
    // после сворачивания приложения iPhone «усыпляет» звук; отказ (звонок, не по нажатию) — просто тишина
    if (ctx.state !== 'running') Promise.resolve(ctx.resume()).catch(() => {});
    const t0 = ctx.currentTime + 0.01 + delay;
    for (const [freq, start, dur, type, vol] of notes) {
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      const t = t0 + start;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(vol, t + 0.015); // мягкое начало — без щелчка
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    }
  } catch { /* звук — украшение, ошибка не должна ломать учёбу */ }
}
