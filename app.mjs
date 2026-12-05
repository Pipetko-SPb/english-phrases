import { phraseInExam } from './exam-context.mjs?v=3.12';
import { nextReviewAt } from './review-schedule.mjs?v=3.12';
import { loadProgress, saveProgress, resetBlockProgress } from './browser-progress.mjs?v=3.7';
import { phraseById, phrases, blocks, allPhrases, byId } from './phrases.mjs?v=3.14';
import {
  profileId, freshProgress, updateCourseProgress, currentPhrase, learnedCount, chooseAnswer,
  continueStudy, startExam, repeatErrors, examErrors, shuffle, shuffleStudyQueue,
} from './engine.mjs?v=3.14';

const screen = document.querySelector('#screen');
const storage = document.querySelector('#storage');
const progress = document.querySelector('.progress');

let documentState;
let state;
let pending;
let working = false;
const params = new URLSearchParams(location.search);
const blockId = params.get('block') ?? 'test';
const mode = params.get('mode');
let inBlock = params.has('block');
let enteringBlock = inBlock;
const localNamespace = new URL('.', location.href).pathname;
const favoriteKey = 'english-phrases:favorites:' + localNamespace;
const randomKey = 'english-phrases:random:' + localNamespace;
const reviewKey = 'english-phrases:review:' + localNamespace;
let showingOrder;
let practice;

const workspace = document.querySelector('.workspace');
const blockActions = document.querySelector('#block-actions');
const lessonColumn = document.querySelector('.lesson-column');
blockActions.append(
  button('К выбору блока', () => { location.href = './'; }, 'secondary'),
  button('Сбросить прогресс блока', () => {
    if (confirm('Начать этот блок с нуля? Его ответы и результат контрольной будут сброшены.')) {
      save(freshProgress());
    }
  }, 'reset-block'),
);

function element(tag, text, className) {
  const part = document.createElement(tag);
  if (text) part.textContent = text;
  if (className) part.className = className;
  return part;
}

function heading(text, english = false) {
  const title = element('h1', text);
  title.id = 'screen-title';
  title.tabIndex = -1;
  if (english) title.lang = 'en';
  screen.append(title);
}

function button(label, handler, className = 'primary') {
  const action = element('button', label, className);
  action.type = 'button';
  action.addEventListener('click', handler);
  return action;
}

function showStorage(message = '', actionLabel, action) {
  storage.replaceChildren();
  storage.classList.toggle('has-message', Boolean(message));
  if (message) storage.append(element('p', message));
  if (action) {
    const recovery = button(actionLabel, action, 'secondary');
    storage.append(recovery);
    recovery.focus();
  }
}

function updateProgress() {
  progress.hidden = false;
  const count = learnedCount(state);
  document.querySelector('#learned').textContent = count;
  const progressMeter = document.getElementById('progress-meter');
  const first = Object.values(state.stats).filter(item => item.streak === 1).length;
  progressMeter.style.setProperty('--mastered', count / phrases.length * 100 + '%');
  progressMeter.style.setProperty('--answered', (count + first) / phrases.length * 100 + '%');
  progressMeter.setAttribute('aria-label', 'Освоено: ' + count + ', один верный ответ: ' + first + ', всего: ' + phrases.length);
  document.getElementById('course-size').textContent = phrases.length;
  const currentStep = ['study', 'ready'].includes(state.stage) ? 'study-step' : 'exam-step';
  for (const id of ['study-step', 'exam-step']) {
    const item = document.getElementById(id);
    if (id === currentStep) item.setAttribute('aria-current', 'step');
    else item.removeAttribute('aria-current');
  }
}

function showPhrase() {
  const exam = state.stage === 'exam';
  const basePhrase = currentPhrase(state);
  const phrase = phraseInExam(basePhrase, takeaways[blockId] ?? [], exam && state.exam.newContexts);
  const review = state.review;
  const label = exam ? `Контрольная · ${state.exam.answers.length + 1} из ${phrases.length}`
    : state.warmup ? 'Тренировка · разминка' : `Тренировка · ${phrase.topic.toLowerCase()}`;
  screen.append(element('p', label, 'stage-label'));
  heading(phrase.english, true);
  screen.append(element('p', phrase.context, 'context'));

  const group = element('div', null, 'options');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Варианты перевода');
  const order = review ? (state.answerOrder ?? [0, 1, 2]) : (showingOrder ??= shuffle([0, 1, 2]));
  for (const [position, choice] of order.entries()) {
    const option = button(null, event => {
      // A second click can land on the newly rendered question after a fast save.
      if (exam && event.detail > 1) return;
      const next = chooseAnswer(state, choice);
      if (next === state) return;
      const mistake = choice !== phrase.answer && !state.warmup;
      const inNewContext = exam && phrase !== basePhrase;
      const mistakeRecord = inNewContext ? { choice, newContext: true } : choice;
      const lastMistakes = mistake ? { ...state.lastMistakes, [phrase.id]: mistakeRecord } : state.lastMistakes;
      const completed = next.stage === 'result' && examErrors(next).length === 0;
      save({ ...next, ...(lastMistakes ? { lastMistakes } : {}), ...(completed ? { completedAt: Date.now() } : {}), answerOrder: order });
    }, 'option');
    option.append(element('span', ['А', 'Б', 'В'][position], 'option-index'));
    option.append(element('span', phrase.options[choice][0]));
    if (review) {
      option.disabled = true;
      if (choice === phrase.answer) {
        option.classList.add('correct');
        option.append(element('span', 'Верно', 'option-note'));
      }
      if (choice === review.choice && choice !== phrase.answer) {
        option.classList.add('incorrect');
        option.append(element('span', 'Ваш ответ', 'option-note'));
      }
    }
    group.append(option);
  }
  screen.append(group);

  if (!exam) {
    const next = button(review && !state.queue.length ? 'К контрольной' : 'Следующая фраза',
      () => { showingOrder = null; save(continueStudy(state)); }, 'primary next-phrase');
    next.disabled = !review;
    const controls = element('div', null, 'lesson-controls');
    controls.append(next);
    screen.append(controls);
  }
  if (!exam) {
    const feedbackSlot = element('div', null, 'feedback-slot');
    for (const [choice, option] of phrase.options.entries()) {
      const correct = choice === phrase.answer;
      const visible = review?.choice === choice;
      const feedback = element('div', null, `feedback ${correct ? 'positive' : 'negative'}`);
      if (visible) {
        feedback.id = 'feedback';
        feedback.tabIndex = -1;
      } else {
        feedback.classList.add('feedback-placeholder');
        feedback.setAttribute('aria-hidden', 'true');
      }
      feedback.append(element('h2', correct ? 'Верно' : 'Почти'));
      if (!correct) feedback.append(element('p', `Точный перевод — ${phrase.options[phrase.answer][0]}`));
      feedback.append(element('p', option[1]));
      feedbackSlot.append(feedback);
    }
    screen.append(feedbackSlot);
  }
  screen.append(favoriteButton(phrase));
}

function showReady() {
  screen.append(element('p', 'Контрольная', 'stage-label'));
  heading(`Все ${phrases.length} фраз освоены`);
  screen.append(element('p', 'В контрольной каждая фраза встретится один раз. Балл и разбор появятся после последнего ответа.', 'context'));
  screen.append(button('Начать контрольную', () => {
    const next = startExam(state);
    save({ ...next, exam: { ...next.exam, newContexts: true } });
  }));
}

const takeaways = {
  test: [
    ['get-around', 'I finally got around to calling the supplier.', 'У меня наконец дошли руки позвонить поставщику.'],
    ['hold-off', 'Let’s hold off on ordering the materials.', 'Давайте пока не будем заказывать материалы.'],
    ['sign-off', 'The client needs to sign off on the final design.', 'Заказчик должен утвердить окончательный дизайн.'],
  ],
  travel: [
    ['travel-3', 'Could we get separate bills for the food?', 'Можно отдельные счета за еду?'],
    ['travel-8', 'Could you hold my suitcase until this evening?', 'Можете оставить мой чемодан у себя до вечера?'],
    ['travel-12', 'Could you drop me off at the corner?', 'Можете высадить меня на углу?'],
  ],
  help: [
    ['help-1', 'Could you give me a hand with the table?', 'Можешь помочь мне со столом?'],
    ['help-3', 'Could you keep an eye on the oven?', 'Можешь присмотреть за духовкой?'],
    ['help-12', 'Could you get back to me by Friday?', 'Можешь ответить мне к пятнице?'],
  ],
  shopping: [
    ['shopping-3', 'Could you set these shoes aside for me?', 'Можете отложить эти туфли для меня?'],
    ['shopping-9', 'Could you look up my order by email address?', 'Можете найти мой заказ по адресу электронной почты?'],
    ['shopping-14', 'The refund should show up tomorrow.', 'Возврат должен отобразиться завтра.'],
  ],
  trouble: [
    ['trouble-3', 'One of the wheels came off on the way home.', 'По дороге домой отвалилось одно из колёс.'],
    ['trouble-9', 'We ended up at the wrong station.', 'В итоге мы оказались не на той станции.'],
    ['trouble-17', 'I haven’t heard back from the hotel yet.', 'Я пока не получил ответа от гостиницы.'],
  ],
  reactions: [
    ['reactions-4', 'I’m not sold on the new layout yet.', 'Новая планировка меня пока не убедила.'],
    ['reactions-9', 'This neighborhood is growing on me.', 'Этот район мне постепенно начинает нравиться.'],
    ['reactions-15', 'I wouldn’t rule out going by train.', 'Я бы не исключал поездку на поезде.'],
  ],
};

function showTakeaways() {
  const section = element('section', null, 'takeaways');
  section.append(
    element('h2', 'Три фразы, которые стоит взять с собой'),
    element('p', 'Попробуй одну из них в следующем разговоре.', 'context'),
  );
  const list = element('ul', null, 'error-list');
  for (const [id, example, translation] of takeaways[blockId] ?? []) {
    const phrase = byId[id];
    const row = element('li');
    const original = element('h3', phrase.english);
    original.lang = 'en';
    const usage = element('p', example, 'takeaway-example');
    usage.lang = 'en';
    row.append(original, element('p', phrase.options[phrase.answer][0]), usage, element('p', translation));
    list.append(row);
  }
  section.append(list);
  screen.append(section);
}

function showResult() {
  const errors = examErrors(state);
  screen.append(element('p', 'Итог контрольной', 'stage-label'));
  heading(`${phrases.length - errors.length} из ${phrases.length}`);
  if (!errors.length) {
    screen.append(element('p', 'Тема пройдена. Результат сохранён.', 'context'));
    showTakeaways();
    return;
  }
  screen.append(element('p', 'Повторите фразы, в которых ошиблись. Затем откроется новая контрольная по всей теме.', 'context'));
  const list = element('ul', null, 'error-list');
  for (const { id, choice } of errors) {
    const phrase = phraseInExam(phraseById[id], takeaways[blockId] ?? [], state.exam.newContexts);
    const item = element('li');
    const title = element('h2', phrase.english);
    title.lang = 'en';
    item.append(
      title,
      element('p', `Ваш ответ — ${phrase.options[choice][0]}`),
      element('p', `Точный перевод — ${phrase.options[phrase.answer][0]}`),
      element('p', phrase.options[choice][1]),
    );
    list.append(item);
  }
  screen.append(list, button('Повторить ошибки', () => save(repeatErrors(state))));
}

function revealFeedback(feedback) {
  feedback.focus({ preventScroll: true });
  const bottom = feedback.getBoundingClientRect().bottom + 8;
  const viewportBottom = window.visualViewport?.height ?? window.innerHeight;
  const overflow = bottom - viewportBottom;
  if (overflow <= 0) return;
  const next = screen.querySelector('.next-phrase');
  const progressBottom = progress.hidden ? 0 : progress.getBoundingClientRect().bottom;
  const room = next ? next.getBoundingClientRect().top - progressBottom - 8 : overflow;
  const offset = Math.min(overflow, Math.max(0, room));
  if (offset > 0) window.scrollBy({
    top: offset,
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  });
}

function render(focus = true) {
  workspace.classList.toggle('block-home', !inBlock);
  lessonColumn.append(blockActions);
  blockActions.hidden = !inBlock;
  if (!inBlock) {
    renderBlocks(focus);
    return;
  }
  updateProgress();
  screen.replaceChildren();
  screen.setAttribute('aria-busy', 'false');
  if (state.stage === 'result') showResult();
  else if (state.stage === 'ready') showReady();
  else showPhrase();
  if (focus) {
    const feedback = screen.querySelector('#feedback');
    if (feedback) revealFeedback(feedback);
    else screen.querySelector('h1').focus();
  }
}

async function load(focus = true) {
  if (working) return;
  working = true;
  showStorage();
  screen.setAttribute('aria-busy', 'true');
  try {
    const saved = loadProgress();
    const previous = saved.profiles[profileId];
    const current = previous ? updateCourseProgress(previous) : freshProgress();
    const profile = enteringBlock ? shuffleStudyQueue(current) : current;
    documentState = profile !== (previous ?? current)
      ? saveProgress({ ...saved, profiles: { ...saved.profiles, [profileId]: profile } })
      : saved;
    enteringBlock = false;
    state = profile;
    pending = null;
    render(focus);
  } catch (error) {
    screen.replaceChildren();
    progress.hidden = true;
    screen.setAttribute('aria-busy', 'false');
    heading('Прогресс недоступен');
    showStorage('Не удалось прочитать прогресс в этом браузере. Проверьте, разрешено ли хранение данных сайта.',
      'Повторить загрузку', load);
  } finally {
    working = false;
  }
}

async function save(next) {
  if (working || pending || next === state) return;
  pending = { ...documentState, profiles: { [profileId]: next } };
  await commit();
}

async function commit() {
  if (working || !pending) return;
  working = true;
  for (const action of screen.querySelectorAll('button')) action.disabled = true;
  screen.setAttribute('aria-busy', 'true');
  showStorage('Сохраняем прогресс…');
  try {
    const saved = saveProgress(pending);
    documentState = saved;
    if (currentPhrase(state)?.id !== currentPhrase(saved.profiles[profileId])?.id || !saved.profiles[profileId].review) showingOrder = null;
    state = saved.profiles[profileId];
    pending = null;
    showStorage();
    render();
  } catch (error) {
    if (error.code === 'conflict') {
      showStorage(`${error.message} Откройте свежий прогресс, чтобы продолжить.`, 'Перечитать прогресс', load);
    } else {
      const message = 'Браузер не смог сохранить ответ. Проверьте, разрешено ли хранение данных сайта.';
      showStorage(message, 'Повторить сохранение', commit);
    }
    screen.setAttribute('aria-busy', 'false');
  } finally {
    working = false;
  }
}

function readFavorites() {
  try {
    return new Set(JSON.parse(localStorage.getItem(favoriteKey)) ?? []);
  } catch {
    return new Set();
  }
}

function favoriteButton(phrase) {
  const control = button('', () => {
    const favorites = readFavorites();
    if (favorites.has(phrase.id)) favorites.delete(phrase.id);
    else favorites.add(phrase.id);
    try {
      localStorage.setItem(favoriteKey, JSON.stringify([...favorites]));
      update();
    } catch {
      showStorage('Не удалось сохранить избранное.');
    }
  }, 'secondary favorite-action');
  function update() {
    const saved = readFavorites().has(phrase.id);
    control.textContent = saved ? 'В избранном' : 'В избранное';
    control.setAttribute('aria-pressed', String(saved));
  }
  update();
  return control;
}

function openMode(mode, id) {
  const query = new URLSearchParams({ mode });
  if (id) query.set('block', id);
  location.href = '?' + query;
}

function finishAuxiliary(title) {
  workspace.classList.add('block-home');
  progress.hidden = true;
  blockActions.hidden = true;
  screen.replaceChildren();
  screen.setAttribute('aria-busy', 'false');
  heading(title);
}

function showSavedList() {
  const favorites = mode === 'favorites';
  const recorded = loadProgress(blockId).profiles[profileId];
  const rows = favorites
    ? [...readFavorites()].filter(id => byId[id]).map(id => [id, null])
    : Object.entries(recorded?.lastMistakes ?? {}).filter(([id]) => byId[id]);
  finishAuxiliary(favorites ? 'Избранные фразы' : 'Мои ошибки · ' + blocks[blockId].title);
  if (!rows.length) screen.append(element('p', favorites ? 'Здесь появятся сохранённые фразы.' : 'Здесь будут ошибки из новых попыток.', 'context'));
  const list = element('ul', null, 'error-list');
  for (const [id, record] of rows) {
    const choice = record?.choice ?? record;
    const phrase = phraseInExam(byId[id], takeaways[blockId] ?? [], record?.newContext);
    const row = element('li');
    row.append(element('h2', phrase.english));
    if (choice !== null) row.append(element('p', 'Ваш ответ — ' + phrase.options[choice][0]));
    row.append(element('p', 'Точный перевод — ' + phrase.options[phrase.answer][0]), element('p', phrase.options[choice ?? phrase.answer][1]));
    if (favorites) {
      const remove = button('Убрать из избранного', () => {
        const saved = readFavorites();
        saved.delete(id);
        localStorage.setItem(favoriteKey, JSON.stringify([...saved]));
        showSavedList();
      }, 'secondary favorite-action');
      row.append(remove);
    }
    list.append(row);
  }
  screen.append(list);
  if (!favorites && rows.length) {
    screen.append(button('Потренировать эти фразы', () => openMode('mistakes', blockId)));
  }
  screen.append(button('К выбору блока', () => location.href = './', 'secondary aux-back'));
}

function readLocal(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

function writeLocal(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    showStorage('Браузер не смог сохранить результат.');
  }
}

function resumeRandom() {
  const saved = readLocal(randomKey, null);
  if (!saved || !Array.isArray(saved.ids) || saved.ids.length !== 17
    || new Set(saved.ids).size !== 17 || saved.ids.some(id => !byId[id])
    || !Number.isInteger(saved.index) || saved.index < 0 || saved.index >= 17
    || !Array.isArray(saved.order) || saved.order.length !== 3
    || new Set(saved.order).size !== 3 || saved.order.some(choice => ![0, 1, 2].includes(choice))
    || ![null, 0, 1, 2].includes(saved.choice)
    || !Number.isInteger(saved.correct) || saved.correct < 0 || saved.correct > saved.index + 1) return null;
  return { ...saved, items: saved.ids.map(id => byId[id]) };
}

function saveRandom() {
  const { items, ...position } = practice;
  writeLocal(randomKey, { ...position, ids: items.map(item => item.id) });
}

function collectDueReviews() {
  const log = readLocal(reviewKey, {});
  const now = Date.now();
  const due = [];
  let changed = false;
  for (const [id, block] of Object.entries(blocks)) {
    const profile = loadProgress(id).profiles[profileId];
    if (profile?.stage !== 'result' || !block.phrases.every(phrase => profile.stats[phrase.id]?.streak === 2)) continue;
    if (!profile.completedAt && !log[id]?.firstSeenAt) {
      log[id] = { ...log[id], firstSeenAt: now };
      changed = true;
    }
    const next = nextReviewAt(log[id], profile.completedAt);
    if (next !== null && next <= now) due.push(id);
  }
  if (changed) writeLocal(reviewKey, log);
  return due;
}

function recordReview(id) {
  const log = readLocal(reviewKey, {});
  writeLocal(reviewKey, { ...log, [id]: { ...log[id], lastReviewedAt: Date.now() } });
}

function runPractice() {
  const random = mode === 'random';
  const mistakes = mode === 'mistakes';
  const scheduled = mode === 'scheduled';
  const title = random ? 'Случайные 17 фраз' : mistakes ? 'Тренировка по ошибкам' : scheduled ? 'Пора повторить' : 'Быстрое повторение';
  if (!practice && random && params.get('new') !== '1') practice = resumeRandom();
  if (!practice) {
    const saved = random ? null : loadProgress(blockId).profiles[profileId];
    const topicPhrases = blocks[blockId]?.phrases ?? [];
    const pool = random ? allPhrases : mistakes
      ? topicPhrases.filter(phrase => Object.hasOwn(saved?.lastMistakes ?? {}, phrase.id))
        .map(phrase => phraseInExam(phrase, takeaways[blockId] ?? [], saved.lastMistakes[phrase.id]?.newContext))
      : topicPhrases.filter(phrase => saved?.stats[phrase.id]?.streak === 2);
    practice = { items: shuffle(pool).slice(0, random || mistakes ? 17 : 5),
      index: 0, correct: 0, choice: null, order: shuffle([0, 1, 2]) };
    if (random) {
      saveRandom();
      if (params.get('new') === '1') history.replaceState(null, '', '?mode=random');
    }
  }
  const phrase = practice.items[practice.index];
  finishAuxiliary(phrase?.english ?? title);
  if (!phrase) {
    screen.append(element('p', practice.items.length ? 'Верно: ' + practice.correct + ' из ' + practice.items.length : (mistakes ? 'В этой теме пока нет сохранённых ошибок.' : 'Сначала освой несколько фраз в этой теме.'), 'context'));
    if (practice.items.length) screen.append(button('Ещё раз', () => { if (random) location.href = '?mode=random&new=1'; else { practice = null; runPractice(); } }));
  } else {
    screen.prepend(element('p', title + ' · ' + (practice.index + 1) + ' из ' + practice.items.length, 'stage-label'));
    if (phrase.context) screen.append(element('p', phrase.context, 'context'));
    const group = element('div', null, 'options');
    for (const index of practice.order) {
      const answer = button(phrase.options[index][0], () => {
        practice.choice = index;
        practice.correct += Number(index === phrase.answer);
        if (random) saveRandom();
        runPractice();
      }, 'option');
      answer.disabled = practice.choice !== null;
      if (answer.disabled && index === phrase.answer) answer.classList.add('correct');
      if (answer.disabled && index === practice.choice && index !== phrase.answer) answer.classList.add('incorrect');
      group.append(answer);
    }
    const next = button(practice.index + 1 === practice.items.length ? 'Посмотреть результат' : 'Следующая фраза', () => {
      practice.index++;
      practice.choice = null;
      practice.order = shuffle([0, 1, 2]);
      if (random) saveRandom();
      if (scheduled && practice.index === practice.items.length) recordReview(blockId);
      runPractice();
    }, 'primary next-phrase');
    next.disabled = practice.choice === null;
    const slot = element('div', null, 'feedback-slot');
    for (const [index, option] of phrase.options.entries()) {
      const visible = practice.choice === index;
      const note = element('div', null, 'feedback' + (visible ? '' : ' feedback-placeholder'));
      if (visible) {
        note.id = 'feedback';
        note.tabIndex = -1;
      } else {
        note.setAttribute('aria-hidden', 'true');
      }
      if (index !== phrase.answer) note.append(element('p', 'Точный перевод — ' + phrase.options[phrase.answer][0]));
      note.append(element('p', option[1]));
      slot.append(note);
    }
    screen.append(group, next, slot, favoriteButton(phrase));
  }
  screen.append(button('К выбору блока', () => location.href = './', 'secondary aux-back'));
  const feedback = screen.querySelector('#feedback');
  if (feedback) revealFeedback(feedback);
  else screen.querySelector('h1').focus({ preventScroll: true });
}

function confirmNewSelection() {
  const dialog = element('dialog', null, 'selection-dialog');
  const prompt = element('p', 'Начать новую подборку вместо текущей?');
  prompt.id = 'selection-prompt';
  dialog.setAttribute('aria-labelledby', prompt.id);
  const actions = element('div', null, 'selection-actions');
  const cancel = button('Отмена', () => dialog.close(), 'secondary');
  const confirmSelection = button('Начать', () => {
    dialog.close();
    location.href = '?mode=random&new=1';
  });
  actions.append(cancel, confirmSelection);
  dialog.append(prompt, actions);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
  cancel.focus();
}

function renderBlocks(focus) {
  finishAuxiliary('Темы для тренировки');
  screen.append(button('Избранные фразы', () => openMode('favorites'), 'secondary favorite-action'));
  const grid = element('div', null, 'block-grid');
  const randomCard = element('article', null, 'block-card');
  randomCard.append(element('h2', 'Случайные 17 фраз'), element('p', 'Из всех тем'));
  const randomSaved = resumeRandom();
  const randomActions = element('div', null, 'card-actions');
  if (randomSaved) {
    randomCard.append(element('p', 'Задание ' + (randomSaved.index + 1) + ' из 17'));
    randomActions.append(button('Продолжить', () => openMode('random'), 'primary card-continue'));
  }
  randomActions.append(button(randomSaved ? 'Новая подборка' : 'Начать', () => {
    if (randomSaved) confirmNewSelection();
    else location.href = '?mode=random&new=1';
  }, randomSaved ? 'secondary' : 'primary card-start'));
  randomCard.append(randomActions);
  grid.append(randomCard);
  const due = collectDueReviews();
  if (due.length) {
    const reminder = element('article', null, 'block-card');
    reminder.append(element('h2', 'Пора повторить'));
    for (const id of due) {
      reminder.append(button(blocks[id].title + ' · 5 фраз', () => openMode('scheduled', id), 'secondary'));
    }
    grid.append(reminder);
  }
  for (const [id, block] of Object.entries(blocks)) {
    const blockProgress = loadProgress(id);
    const saved = blockProgress.profiles[profileId];
    const count = Object.values(saved?.stats ?? {}).filter(item => item.streak === 2).length;
    const mastered = count === block.phrases.length;
    const complete = saved?.stage === 'result' && mastered;
    const started = saved && (saved.stage !== 'study' || saved.review || saved.examAttempts ||
      Object.values(saved.stats).some(item => item.streak || item.studyErrors || item.examErrors));
    const card = element('article', null, 'block-card');
    const actions = element('div', null, 'card-actions');
    const enter = () => { location.href = '?block=' + id; };
    if (mastered) {
      actions.append(button('Повторить', () => {
        if (!confirm('Сбросить прогресс темы «' + block.title + '» и начать заново?')) return;
        try {
          resetBlockProgress(id, profileId, blockProgress);
          enter();
        } catch (error) {
          showStorage(error.message || 'Не удалось сбросить прогресс.');
        }
      }, 'primary card-repeat'));
      const examLabel = complete ? 'Посмотреть результат'
        : saved.stage === 'exam' ? 'Продолжить контрольную' : 'К контрольной';
      actions.append(button(examLabel, enter, 'secondary'));
    } else {
      actions.append(button(started ? 'Продолжить' : 'Начать', enter,
        started ? 'primary card-continue' : 'primary card-start'));
    }
    if (started && !complete) {
      actions.append(button('Мои ошибки', () => openMode('errors', id), 'secondary'));
    }
    if (count) actions.append(button('Быстрое повторение', () => openMode('quick', id), 'secondary'));
    const result = 'Освоено ' + count + ' из ' + block.phrases.length;
    card.append(element('h2', block.title), element('p', complete ? 'Завершён' : started ? 'В процессе' : 'Не начат', 'block-status'),
      element('p', result, mastered ? 'card-mastered' : ''), actions);
    grid.append(card);
  }
  screen.append(grid);
  if (focus) screen.querySelector('h1').focus();
}

if (mode === 'random' || mode === 'quick' || mode === 'mistakes' || mode === 'scheduled') runPractice();
else if (mode === 'favorites' || mode === 'errors') showSavedList();
else load(false);
