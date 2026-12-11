// Shared question bank logic. A bank question is a reusable bilingual
// multiple-choice item. Composing a quiz SNAPSHOTS the question into the course,
// so editing a bank entry never rewrites a quiz a learner has already taken.
import { normalizeText } from './logic.mjs';

export const DIFFICULTIES = ['easy', 'medium', 'hard'];
export const OPTION_COUNT = 4;
const MAX_QUESTION = 400;
const MAX_OPTION = 200;
const MAX_TOPIC = 40;

function clean(value, max) {
  return String(value ?? '').trim().slice(0, max);
}

/** Trim, clamp and shape raw input into a bank question (no validation). */
export function sanitizeQuestion(input = {}) {
  const options = Array.from({ length: OPTION_COUNT }, (_, i) => {
    const o = Array.isArray(input.options) ? input.options[i] || {} : {};
    return { en: clean(o.en, MAX_OPTION), ar: clean(o.ar, MAX_OPTION) };
  });
  const answer = Number.isInteger(input.answer) ? input.answer : Number(input.answer);
  return {
    topic: clean(input.topic, MAX_TOPIC),
    difficulty: DIFFICULTIES.includes(input.difficulty) ? input.difficulty : 'medium',
    q: { en: clean(input.q?.en, MAX_QUESTION), ar: clean(input.q?.ar, MAX_QUESTION) },
    options,
    answer: Number.isInteger(answer) ? answer : -1,
    explanation: { en: clean(input.explanation?.en, MAX_QUESTION), ar: clean(input.explanation?.ar, MAX_QUESTION) },
  };
}

/** Field-level validation. Returns error codes the UI can translate. */
export function validateQuestion(input) {
  const question = sanitizeQuestion(input);
  const errors = [];
  if (question.q.en.length < 5) errors.push('question_en');
  if (question.q.ar.length < 5) errors.push('question_ar');
  if (!question.topic) errors.push('topic');
  if (question.options.some((o) => !o.en || !o.ar)) errors.push('options');
  if (!Number.isInteger(question.answer) || question.answer < 0 || question.answer >= OPTION_COUNT) errors.push('answer');
  return { ok: errors.length === 0, errors, question };
}

/** Search + filter the bank. Arabic search folds diacritics and alef forms. */
export function searchBank(items, { q = '', topic = '', difficulty = '' } = {}) {
  const needle = normalizeText(q);
  return (Array.isArray(items) ? items : [])
    .filter((item) => {
      if (topic && item.topic !== topic) return false;
      if (difficulty && item.difficulty !== difficulty) return false;
      if (!needle) return true;
      const hay = normalizeText([
        item.q?.en, item.q?.ar, item.topic,
        ...(item.options || []).flatMap((o) => [o.en, o.ar]),
      ].filter(Boolean).join(' '));
      return hay.includes(needle);
    })
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
}

/** Which course quizzes reference each bank question: { bankId: [{id,slug,title}] }. */
export function bankUsage(courses) {
  const map = {};
  for (const course of courses || []) {
    const seen = new Set();
    for (const q of course.quiz?.questions || []) {
      if (!q.bankId || seen.has(q.bankId)) continue;
      seen.add(q.bankId);
      (map[q.bankId] ||= []).push({ id: course.id, slug: course.slug, title: course.title });
    }
  }
  return map;
}

/** Counts for the bank header. */
export function bankStats(items) {
  const list = Array.isArray(items) ? items : [];
  const topics = [...new Set(list.map((i) => i.topic).filter(Boolean))].sort();
  const byDifficulty = { easy: 0, medium: 0, hard: 0 };
  for (const item of list) if (byDifficulty[item.difficulty] != null) byDifficulty[item.difficulty]++;
  return { total: list.length, topics, byDifficulty };
}

/** Build a course quiz from selected bank questions, in the order given. */
export function composeQuiz({ course, bank, ids, passScore = 70 } = {}) {
  const list = Array.isArray(bank) ? bank : [];
  const wanted = Array.isArray(ids) ? [...new Set(ids.map(String))] : [];
  const picked = wanted.map((id) => list.find((b) => b.id === id)).filter(Boolean);
  if (!picked.length) return { ok: false, error: 'no_questions' };
  const score = Math.min(100, Math.max(1, Math.round(Number(passScore) || 70)));
  return {
    ok: true,
    quiz: {
      id: course?.quiz?.id || 'qz-1',
      passScore: score,
      composedAt: new Date().toISOString(),
      questions: picked.map((b, i) => ({
        id: `q${i + 1}`,
        bankId: b.id,
        q: { en: b.q.en, ar: b.q.ar },
        options: b.options.map((o) => ({ en: o.en, ar: o.ar })),
        answer: b.answer,
      })),
    },
  };
}
