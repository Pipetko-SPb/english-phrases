import { phrases, phraseById } from './phrases.mjs?v=3.14';

export const profileId = 'default';
const ids = phrases.map(phrase => phrase.id);

export function freshProgress() {
  return {
    stage: 'study',
    queue: [...ids],
    review: null,
    warmup: null,
    stats: Object.fromEntries(ids.map(id => [id, { streak: 0, studyErrors: 0, examErrors: 0 }])),
    exam: null,
    examAttempts: 0,
  };
}

export function updateCourseProgress(previous) {
  const savedIds = Object.keys(previous.stats);
  if (savedIds.length === ids.length && ids.every(id => Object.hasOwn(previous.stats, id))) {
    return previous;
  }

  const next = freshProgress();
  for (const id of ids) {
    if (Object.hasOwn(previous.stats, id)) next.stats[id] = previous.stats[id];
  }

  const unlearned = ids.filter(id => next.stats[id].streak < 2);
  const queued = new Set(previous.queue.filter(id => unlearned.includes(id)));
  next.queue = [...queued, ...unlearned.filter(id => !queued.has(id))];
  next.stage = next.queue.length ? 'study' : 'ready';
  next.examAttempts = previous.examAttempts;
  return next;
}

export function currentPhrase(state) {
  const id = state.stage === 'study'
    ? state.review?.id ?? state.warmup ?? state.queue[0]
    : state.stage === 'exam' ? state.exam.items[state.exam.answers.length] : null;
  return phraseById[id] ?? null;
}

export function learnedCount(state) {
  return ids.filter(id => state.stats[id].streak === 2).length;
}

export function optionOrder(state) {
  if (state.stage !== 'exam') return [0, 1, 2];
  return state.examAttempts % 2 ? [2, 0, 1] : [1, 2, 0];
}

export function chooseAnswer(state, choice) {
  const phrase = currentPhrase(state);
  if (!phrase || state.review || ![0, 1, 2].includes(choice)) return state;
  if (state.stage === 'exam') return recordExamAnswer(state, phrase, choice);

  const review = { id: phrase.id, choice };
  if (state.warmup) return { ...state, review };

  const correct = choice === phrase.answer;
  const previous = state.stats[phrase.id];
  const streak = correct ? previous.streak + 1 : 0;
  const studyErrors = previous.studyErrors + Number(!correct);
  const stats = { ...state.stats, [phrase.id]: { ...previous, streak, studyErrors } };
  const queue = state.queue.slice(1);
  if (streak < 2) queue.push(phrase.id);
  return { ...state, review, stats, queue };
}

export function continueStudy(state) {
  if (!state.review) return state;
  const stage = state.queue.length ? 'study' : 'ready';
  const lastPhrase = state.queue.length === 1 && state.queue[0] === state.review.id;
  const previousIndex = ids.indexOf(state.review.id);
  const warmup = lastPhrase ? ids[(previousIndex + 1) % ids.length] : null;
  return { ...state, stage, review: null, warmup };
}

export function startExam(state) {
  if (state.stage !== 'ready') return state;
  const examAttempts = state.examAttempts + 1;
  const offset = (examAttempts * 5) % ids.length;
  const items = [...ids.slice(offset), ...ids.slice(0, offset)];
  return { ...state, stage: 'exam', exam: { items, answers: [] }, examAttempts };
}

function recordExamAnswer(state, phrase, choice) {
  const exam = { ...state.exam, answers: [...state.exam.answers, choice] };
  if (exam.answers.length < exam.items.length) return { ...state, exam };

  const result = { ...state, stage: 'result', exam };
  const stats = { ...result.stats };
  const errors = examErrors(result);
  for (const { id } of errors) {
    stats[id] = { ...stats[id], streak: 0, examErrors: stats[id].examErrors + 1 };
  }
  return { ...result, stats };
}

export function repeatErrors(state) {
  const errors = examErrors(state);
  if (!errors.length) return state;
  return { ...state, stage: 'study', exam: null, queue: errors.map(error => error.id) };
}

export function examErrors(state) {
  if (state.stage !== 'result') return [];
  return state.exam.items
    .map((id, index) => ({ id, choice: state.exam.answers[index] }))
    .filter(({ id, choice }) => phraseById[id].answer !== choice);
}

export function shuffle(items) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function shuffleStudyQueue(state) {
  if (state.stage !== 'study' || state.queue.length < 2) return state;

  const queue = shuffle(state.queue);
  if (queue.every((id, index) => id === state.queue[index])) {
    [queue[0], queue[1]] = [queue[1], queue[0]];
  }
  // Keep the just-reviewed phrase behind another question.
  if (!state.warmup && queue[0] === state.review?.id) {
    queue.push(queue.shift());
  }
  return { ...state, queue };
}
