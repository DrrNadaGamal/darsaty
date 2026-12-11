import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateQuestion, sanitizeQuestion, searchBank, composeQuiz, bankUsage, bankStats,
  OPTION_COUNT,
} from '../../shared/bank.mjs';

function sample(over = {}) {
  return {
    topic: 'web-dev',
    difficulty: 'medium',
    q: { en: 'Which status code means a resource was created?', ar: 'أي رمز حالة يعني إن المورد اتعمل؟' },
    options: [
      { en: '200', ar: '٢٠٠' },
      { en: '201', ar: '٢٠١' },
      { en: '301', ar: '٣٠١' },
      { en: '404', ar: '٤٠٤' },
    ],
    answer: 1,
    explanation: { en: '', ar: '' },
    ...over,
  };
}

test('a complete bilingual question validates', () => {
  const v = validateQuestion(sample());
  assert.equal(v.ok, true);
  assert.deepEqual(v.errors, []);
  assert.equal(v.question.answer, 1);
  assert.equal(v.question.options.length, OPTION_COUNT);
});

test('validation reports each broken field as a code', () => {
  assert.deepEqual(validateQuestion(sample({ q: { en: 'Hi', ar: 'أي رمز حالة يعني إن المورد اتعمل؟' } })).errors, ['question_en']);
  assert.deepEqual(validateQuestion(sample({ q: { en: 'Which status code means created?', ar: '' } })).errors, ['question_ar']);
  assert.deepEqual(validateQuestion(sample({ topic: '  ' })).errors, ['topic']);
  assert.deepEqual(validateQuestion(sample({ answer: 4 })).errors, ['answer']);
  assert.deepEqual(validateQuestion(sample({ answer: -1 })).errors, ['answer']);
  const missingOption = sample();
  missingOption.options[2] = { en: '301', ar: '' };
  assert.deepEqual(validateQuestion(missingOption).errors, ['options']);
});

test('sanitize trims, clamps and defaults', () => {
  const q = sanitizeQuestion({
    topic: '  t  ', difficulty: 'impossible',
    q: { en: 'x'.repeat(900), ar: ' y ' },
    options: [{ en: ' a ', ar: 'ب' }],
    answer: '2',
  });
  assert.equal(q.topic, 't');
  assert.equal(q.difficulty, 'medium');
  assert.equal(q.q.en.length, 400);
  assert.equal(q.q.ar, 'y');
  assert.equal(q.options.length, OPTION_COUNT);
  assert.equal(q.options[1].en, '');
  assert.equal(q.answer, 2);
});

test('search folds Arabic diacritics and alef forms, and filters by topic and level', () => {
  const items = [
    { id: 'b1', topic: 'web-dev', difficulty: 'easy', q: { en: 'HTTP status code', ar: 'رمز الحالة في HTTP' }, options: [{ en: 'a', ar: 'أ' }], updatedAt: '2026-01-01' },
    { id: 'b2', topic: 'design', difficulty: 'hard', q: { en: 'Contrast ratio', ar: 'نسبة التباين في التصميم' }, options: [{ en: 'b', ar: 'ب' }], updatedAt: '2026-02-01' },
  ];
  assert.deepEqual(searchBank(items, { q: 'التباين' }).map((i) => i.id), ['b2']);
  assert.deepEqual(searchBank(items, { q: 'الحاله' }).map((i) => i.id), ['b1']);
  assert.deepEqual(searchBank(items, { q: 'حالة' }).map((i) => i.id), ['b1']);
  assert.deepEqual(searchBank(items, { q: 'contrast' }).map((i) => i.id), ['b2']);
  assert.deepEqual(searchBank(items, { topic: 'design' }).map((i) => i.id), ['b2']);
  assert.deepEqual(searchBank(items, { difficulty: 'easy' }).map((i) => i.id), ['b1']);
  assert.equal(searchBank(items, { q: 'nothing-here' }).length, 0);
  assert.deepEqual(searchBank(items).map((i) => i.id), ['b2', 'b1']);
});

test('compose snapshots the chosen questions in order', () => {
  const bank = [
    { ...sample(), id: 'b1', updatedAt: '2026-01-01' },
    { ...sample({ q: { en: 'Second question text?', ar: 'السؤال الثاني هنا؟' } }), id: 'b2', updatedAt: '2026-01-02' },
  ];
  const course = { id: 'crs-1', quiz: { id: 'qz-9', passScore: 70, questions: [] } };
  const built = composeQuiz({ course, bank, ids: ['b2', 'b1', 'missing'], passScore: 80 });
  assert.equal(built.ok, true);
  assert.equal(built.quiz.id, 'qz-9');
  assert.equal(built.quiz.passScore, 80);
  assert.deepEqual(built.quiz.questions.map((q) => q.bankId), ['b2', 'b1']);
  assert.deepEqual(built.quiz.questions.map((q) => q.id), ['q1', 'q2']);
  assert.equal(built.quiz.questions[0].q.ar, 'السؤال الثاني هنا؟');
  // a later bank edit must not rewrite the quiz that was already composed
  bank[1].q.en = 'Edited after composing';
  assert.equal(built.quiz.questions[0].q.en, 'Second question text?');
});

test('compose refuses an empty selection and clamps the pass mark', () => {
  assert.deepEqual(composeQuiz({ course: {}, bank: [], ids: [] }), { ok: false, error: 'no_questions' });
  assert.deepEqual(composeQuiz({ course: {}, bank: [], ids: ['nope'] }), { ok: false, error: 'no_questions' });
  const built = composeQuiz({ course: {}, bank: [{ ...sample(), id: 'b1' }], ids: ['b1'], passScore: 500 });
  assert.equal(built.quiz.passScore, 100);
  assert.equal(composeQuiz({ course: {}, bank: [{ ...sample(), id: 'b1' }], ids: ['b1'], passScore: 0 }).quiz.passScore, 70);
});

test('usage maps each bank question to the courses that use it, once', () => {
  const courses = [
    { id: 'c1', slug: 'one', title: { en: 'One', ar: 'واحد' }, quiz: { questions: [{ bankId: 'b1' }, { bankId: 'b1' }, { bankId: 'b2' }] } },
    { id: 'c2', slug: 'two', title: { en: 'Two', ar: 'اثنان' }, quiz: { questions: [{ bankId: 'b1' }] } },
    { id: 'c3', slug: 'three', title: { en: 'Three', ar: 'ثلاثة' }, quiz: { questions: [] } },
  ];
  const usage = bankUsage(courses);
  assert.equal(usage.b1.length, 2);
  assert.deepEqual(usage.b1.map((c) => c.slug), ['one', 'two']);
  assert.equal(usage.b2.length, 1);
  assert.equal(usage.b3, undefined);
});

test('stats count totals, topics and difficulty', () => {
  const stats = bankStats([
    { topic: 'web-dev', difficulty: 'easy' },
    { topic: 'design', difficulty: 'hard' },
    { topic: 'web-dev', difficulty: 'easy' },
  ]);
  assert.equal(stats.total, 3);
  assert.deepEqual(stats.topics, ['design', 'web-dev']);
  assert.deepEqual(stats.byDifficulty, { easy: 2, medium: 0, hard: 1 });
});
