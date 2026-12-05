const baseKey = 'english-phrases:progress:v1:' + new URL('.', import.meta.url).pathname;
const activeBlock = new URLSearchParams(location.search).get('block');

function storageKey(block) {
  return block === 'travel' ? baseKey + ':travel' : baseKey;
}

function readProgress(block) {
  const serialized = localStorage.getItem(storageKey(block));
  if (serialized === null) return { version: 1, revision: null, profiles: {} };

  const saved = JSON.parse(serialized);
  if (saved?.version !== 1 || typeof saved.revision !== 'string'
      || !saved.profiles || typeof saved.profiles !== 'object' || Array.isArray(saved.profiles)) {
    throw new Error('Сохранённый прогресс не удалось прочитать.');
  }
  return saved;
}

export function loadProgress(block = activeBlock) {
  return readProgress(block);
}

export function saveProgress(pending) {
  const current = readProgress(activeBlock);
  if (current.revision !== pending.revision) {
    const error = new Error('Прогресс изменился в другой вкладке.');
    error.code = 'conflict';
    throw error;
  }

  const saved = { ...pending, revision: crypto.randomUUID() };
  localStorage.setItem(storageKey(activeBlock), JSON.stringify(saved));
  return saved;
}
