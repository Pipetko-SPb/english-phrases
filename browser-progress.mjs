const storageKey = 'english-phrases:progress:v1:' + new URL('.', import.meta.url).pathname;

function readProgress() {
  const serialized = localStorage.getItem(storageKey);
  if (serialized === null) return { version: 1, revision: null, profiles: {} };

  const saved = JSON.parse(serialized);
  if (saved?.version !== 1 || typeof saved.revision !== 'string'
      || !saved.profiles || typeof saved.profiles !== 'object' || Array.isArray(saved.profiles)) {
    throw new Error('Сохранённый прогресс не удалось прочитать.');
  }
  return saved;
}

export function loadProgress() {
  return readProgress();
}

export function saveProgress(pending) {
  const current = readProgress();
  if (current.revision !== pending.revision) {
    const error = new Error('Прогресс изменился в другой вкладке.');
    error.code = 'conflict';
    throw error;
  }

  const saved = { ...pending, revision: crypto.randomUUID() };
  localStorage.setItem(storageKey, JSON.stringify(saved));
  return saved;
}
