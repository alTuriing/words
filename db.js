// Хранение в памяти телефона (IndexedDB): наборы (один набор = одна запись) и служебные данные.
// ponytail: набор сохраняется целиком при каждой правке; для личных наборов (сотни слов) это быстро.

let dbp;
const open = () => new Promise((ok, fail) => {
  const r = indexedDB.open('words', 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore('sets', { keyPath: 'id' });
    r.result.createObjectStore('meta', { keyPath: 'id' });
  };
  r.onsuccess = () => {
    r.result.onclose = () => { dbp = null; }; // iPhone иногда закрывает базу, пока приложение в фоне
    ok(r.result);
  };
  r.onerror = () => fail(r.error);
});

function once(store, mode, fn) {
  dbp ??= open();
  return dbp.then(db => new Promise((ok, fail) => {
    const t = db.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => ok(req.result);
    t.onerror = t.onabort = () => fail(t.error);
  }));
}

// Если соединение умерло — открываем заново и пробуем ещё раз.
const tx = (store, mode, fn) => once(store, mode, fn).catch(() => { dbp = null; return once(store, mode, fn); });

export const allSets = () => tx('sets', 'readonly', s => s.getAll());
export const saveSet = set => tx('sets', 'readwrite', s => s.put(set));
export const deleteSet = id => tx('sets', 'readwrite', s => s.delete(id));
export const getMeta = () => tx('meta', 'readonly', s => s.get('main')).then(m => m ?? { id: 'main', days: [] });
export const saveMeta = m => tx('meta', 'readwrite', s => s.put(m));

// Просим браузер не чистить наши данные сам.
navigator.storage?.persist?.();
