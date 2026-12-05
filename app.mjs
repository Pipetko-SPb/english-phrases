import { loadProgress, saveProgress } from './browser-progress.mjs?v=3';
import { phraseById, phrases } from './phrases.mjs?v=3';
import {
  profileId, freshProgress, updateCourseProgress, currentPhrase, learnedCount, optionOrder, chooseAnswer,
  continueStudy, startExam, repeatErrors, examErrors,
} from './engine.mjs?v=3';

const screen = document.querySelector('#screen');
const storage = document.querySelector('#storage');
const progress = document.querySelector('.progress');

let documentState;
let state;
let pending;
let working = false;
const travel = new URLSearchParams(location.search).get('block') === 'travel';
let inBlock = travel;
const workspace = document.querySelector('.workspace');
const blockActions = document.querySelector('#block-actions');
blockActions.append(
  button('К выбору блока', () => { if (travel) location.href = './'; else { inBlock = false; load(); } }, 'secondary'),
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
  const phrase = currentPhrase(state);
  const exam = state.stage === 'exam';
  const review = state.review;
  const label = exam ? `Контрольная · ${state.exam.answers.length + 1} из ${phrases.length}`
    : state.warmup ? 'Тренировка · разминка' : `Тренировка · ${phrase.topic.toLowerCase()}`;
  screen.append(element('p', label, 'stage-label'));
  heading(phrase.english, true);
  screen.append(element('p', phrase.context, 'context'));

  const group = element('div', null, 'options');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Варианты перевода');
  for (const [position, choice] of optionOrder(state).entries()) {
    const option = button(null, event => {
      // A second click can land on the newly rendered question after a fast save.
      if (exam && event.detail > 1) return;
      save(chooseAnswer(state, choice));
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

  if (review) {
    const correct = review.choice === phrase.answer;
    const feedback = element('div', null, `feedback ${correct ? 'positive' : 'negative'}`);
    feedback.tabIndex = -1;
    feedback.id = 'feedback';
    feedback.append(element('h2', correct ? 'Верно' : 'Почти'));
    if (!correct) feedback.append(element('p', `Точный перевод — ${phrase.options[phrase.answer][0]}`));
    feedback.append(element('p', phrase.options[review.choice][1]));
    screen.append(feedback, button(state.queue.length ? 'Следующая фраза' : 'К контрольной', () => save(continueStudy(state))));
  }
}

function showReady() {
  screen.append(element('p', 'Контрольная', 'stage-label'));
  heading(`Все ${phrases.length} фраз освоены`);
  screen.append(element('p', 'В контрольной каждая фраза встретится один раз. Балл и разбор появятся после последнего ответа.', 'context'));
  screen.append(button('Начать контрольную', () => save(startExam(state))));
}

function showResult() {
  const errors = examErrors(state);
  screen.append(element('p', 'Итог контрольной', 'stage-label'));
  heading(`${phrases.length - errors.length} из ${phrases.length}`);
  if (!errors.length) {
    screen.append(element('p', 'Контрольная пройдена. Результат сохранён.', 'context'));
    return;
  }
  screen.append(element('p', 'Повторите фразы, в которых ошиблись. Затем откроется новая контрольная по всей теме.', 'context'));
  const list = element('ul', null, 'error-list');
  for (const { id, choice } of errors) {
    const phrase = phraseById[id];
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

function render(focus = true) {
  workspace.classList.toggle('block-home', !inBlock);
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
  if (focus) (screen.querySelector('#feedback') ?? screen.querySelector('h1')).focus();
}

async function load(focus = true) {
  if (working) return;
  working = true;
  showStorage();
  screen.setAttribute('aria-busy', 'true');
  try {
    const saved = loadProgress();
    const previous = saved.profiles[profileId];
    const profile = previous ? updateCourseProgress(previous) : freshProgress();
    documentState = previous && previous !== profile
      ? saveProgress({ ...saved, profiles: { ...saved.profiles, [profileId]: profile } })
      : saved;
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

function renderBlocks(focus) {
  progress.hidden = true;
  screen.replaceChildren();
  screen.setAttribute('aria-busy', 'false');
  heading('Выбери блок');
  const grid = element('div', null, 'block-grid');
  const complete = state.stage === 'result' && examErrors(state).length === 0;
  const started = state.stage !== 'study' || state.review || state.examAttempts
    || Object.values(state.stats).some(item => item.streak || item.studyErrors || item.examErrors);
  const card = element('article', null, 'block-card');
  card.append(
    element('h2', 'Тестовый блок'),
    element('p', complete ? 'Завершён' : started ? 'В процессе' : 'Не начат', 'block-status'),
    element('p', 'Освоено ' + learnedCount(state) + ' из ' + phrases.length),
    button(complete ? 'Посмотреть результат' : started ? 'Продолжить' : 'Начать', () => {
      inBlock = true;
      load();
    }),
  );
  grid.append(card);
  let tripProgress;
  try {
    tripProgress = loadProgress('travel').profiles[profileId];
  } catch {}
  const tripLearned = Object.values(tripProgress?.stats ?? {}).filter(item => item.streak === 2).length;
  const tripDone = tripProgress?.stage === 'result' && tripLearned === 17;
  const tripStarted = tripProgress && (tripProgress.stage !== 'study' || tripProgress.review || tripProgress.examAttempts
    || Object.values(tripProgress.stats).some(item => item.streak || item.studyErrors || item.examErrors));
  const trip = element('article', null, 'block-card');
  trip.append(
    element('h2', 'Путешествие'),
    element('p', tripDone ? 'Завершён' : tripStarted ? 'В процессе' : 'Не начат', 'block-status'),
    element('p', 'Освоено ' + tripLearned + ' из 17'),
    button(tripDone ? 'Посмотреть результат' : tripStarted ? 'Продолжить' : 'Начать', () => location.href = '?block=travel'),
  );
  grid.append(trip);
  const empty = element('article', null, 'block-card empty-block');
  empty.append(element('h2', 'Блок 3'), element('p', 'Пока нет фраз'));
  grid.append(empty);
  screen.append(grid);
  if (focus) screen.querySelector('h1').focus();
}

load(false);
