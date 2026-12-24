import test from 'node:test';
import assert from 'node:assert/strict';
import {
  toleranceOf,
  latestAttempt,
  isMastered,
  isDue,
  tagSummary,
  weakestTags,
  lessonKey,
  nextLesson,
  dailyPlan,
  nextStamp,
  buildCards,
  gradeCard,
  dueCards,
} from '../logic.js';

const NOW = new Date('2026-12-24T10:00:00Z').getTime();
const PAST = '2026-12-23T10:00:00Z';
const FUTURE = '2026-12-30T10:00:00Z';

test('toleranceOf 优先使用显式 tol，其次按 digits 取半个末位，最后回退 1e-4', () => {
  assert.equal(toleranceOf({ tol: 0 }), 0);
  assert.equal(toleranceOf({ tol: 0.005, digits: 1 }), 0.005);
  assert.equal(toleranceOf({ digits: 1 }), 0.05);
  assert.equal(toleranceOf({ digits: 0 }), 0.5);
  assert.equal(toleranceOf({ digits: 3 }), 0.0005);
  assert.equal(toleranceOf({}), 0.0001);
  assert.ok(Math.abs(toleranceOf({ digits: 2 }) - 0.005) < 1e-12);
});

test('latestAttempt 取时间字符串最大的记录，相同时间取数组里靠后的', () => {
  const attempts = [
    { qid: 'a', time: '2026-12-20T00:00:00Z', id: '1' },
    { qid: 'b', time: '2026-12-25T00:00:00Z', id: '2' },
    { qid: 'a', time: '2026-12-21T00:00:00Z', id: '3' },
    { qid: 'a', time: '2026-12-21T00:00:00Z', id: '4' },
  ];
  assert.equal(latestAttempt(attempts, 'a').id, '4');
  assert.equal(latestAttempt(attempts, 'b').id, '2');
  assert.equal(latestAttempt(attempts, 'c'), null);
  assert.equal(latestAttempt(undefined, 'a'), null);
});

test('isMastered 与 isDue 区分独立答对、使用帮助和到期', () => {
  const ok = { qid: 'q', time: PAST, due: FUTURE, correct: true, hinted: false, revealed: false };
  assert.equal(isMastered([ok], 'q'), true);
  assert.equal(isDue([ok], 'q', NOW), false);
  const hinted = { ...ok, hinted: true };
  assert.equal(isMastered([hinted], 'q'), false);
  assert.equal(isDue([hinted], 'q', NOW), false);
  const wrong = { ...ok, correct: false, due: FUTURE };
  assert.equal(isMastered([wrong], 'q'), false);
  assert.equal(isDue([wrong], 'q', NOW), true);
  const dueNow = { ...ok, due: '2026-12-24T10:00:00Z' };
  assert.equal(isDue([dueNow], 'q', NOW), true);
});

test('tagSummary 聚合最新作答、帮助次数与近 7 天练习，并排除暂停题', () => {
  const questions = [
    { id: 'q1', tag: '向量', module: 'math' },
    { id: 'q2', tag: '向量', module: 'math' },
    { id: 'q3', tag: '积分', module: 'math' },
    { id: 'q4', tag: '向量', module: 'math' },
  ];
  const attempts = [
    { qid: 'q1', time: '2026-12-20T00:00:00Z', correct: true, hinted: false, revealed: false },
    { qid: 'q1', time: '2026-12-23T00:00:00Z', correct: true, hinted: true, revealed: false },
    { qid: 'q2', time: '2026-12-24T09:00:00Z', correct: true, hinted: false, revealed: false },
    { qid: 'q3', time: '2026-12-01T00:00:00Z', correct: false, hinted: false, revealed: true },
  ];
  const summary = tagSummary(questions, attempts, NOW, (id) => id === 'q4');
  const vectors = summary.find((t) => t.tag === '向量');
  assert.deepEqual(
    { total: vectors.total, practiced: vectors.practiced, mastered: vectors.mastered, helped: vectors.helped, recent: vectors.recent },
    { total: 2, practiced: 2, mastered: 1, helped: 1, recent: 3 },
  );
  const integrals = summary.find((t) => t.tag === '积分');
  assert.deepEqual(
    { total: integrals.total, practiced: integrals.practiced, mastered: integrals.mastered, helped: integrals.helped, recent: integrals.recent },
    { total: 1, practiced: 1, mastered: 0, helped: 1, recent: 0 },
  );
  assert.equal(summary.some((t) => t.tag === '向量') && vectors.total, 2);
  const weak = weakestTags(summary, 5);
  assert.equal(weak[0].tag, '积分');
  assert.equal(weak[1].tag, '向量');
});

test('nextLesson 按模块顺序找第一节未标记已读的课', () => {
  const modules = [
    { id: 'math', name: '数学', lessons: [{ title: 'm0' }, { title: 'm1' }, { title: 'm2' }] },
    { id: 'python', name: '编程', lessons: [{ title: 'p0' }, { title: 'p1' }, { title: 'p2' }] },
  ];
  const lessons = {
    [lessonKey('math', 0)]: { value: true, ts: 1 },
    [lessonKey('math', 1)]: { value: false, ts: 1 },
    [lessonKey('math', 2)]: { value: false, ts: 1 },
  };
  assert.deepEqual(nextLesson(modules, lessons), { moduleId: 'math', moduleName: '数学', index: 1, title: 'm1' });
  lessons[lessonKey('math', 1)] = { value: true, ts: 2 };
  lessons[lessonKey('math', 2)] = { value: true, ts: 2 };
  assert.deepEqual(nextLesson(modules, lessons), { moduleId: 'python', moduleName: '编程', index: 0, title: 'p0' });
  lessons[lessonKey('python', 0)] = { value: true, ts: 2 };
  lessons[lessonKey('python', 1)] = { value: true, ts: 2 };
  lessons[lessonKey('python', 2)] = { value: true, ts: 2 };
  assert.equal(nextLesson(modules, lessons), null);
});

test('dailyPlan 按到期复习→下一节→实验→编程→项目排序并按分钟数截断', () => {
  const modules = [
    { id: 'math', name: '数学', lessons: [{ title: 'm0' }, { title: 'm1' }, { title: 'm2' }] },
  ];
  const questions = [
    { id: 'q1', module: 'math', tag: 'a' },
    { id: 'q2', module: 'math', tag: 'a' },
  ];
  const coding = [{ id: 'code01', title: '从首帧开始计时' }];
  const projects = [{ title: '项目', steps: ['s1', 's2'] }];
  const state = {
    attempts: [{ qid: 'q1', time: PAST, due: PAST, correct: false, hinted: false, revealed: false }],
    lessons: {},
    labs: { 0: { value: true, ts: 1 } },
    suspended: { q2: { value: true, ts: 1 } },
    projects: { 0: { value: [0], ts: 1 } },
  };
  const plan = dailyPlan({ modules, questions, coding, projects, state, labNames: ['实验一', '实验二'], minutes: 30, now: NOW });
  assert.deepEqual(plan.tasks.map((t) => t.kind), ['review', 'lesson', 'lab']);
  assert.deepEqual(plan.tasks[0].ids, ['q1']);
  assert.equal(plan.tasks[1].href, '#lesson/math/0');
  assert.equal(plan.tasks[2].href, '#labs/1');
  assert.equal(plan.tasks.some((t) => t.kind === 'code'), false);
  const generous = dailyPlan({ modules, questions, coding, projects, state, labNames: ['实验一', '实验二'], minutes: 120, now: NOW });
  assert.deepEqual(generous.tasks.map((t) => t.kind), ['review', 'lesson', 'lab', 'code']);
  const everything = {
    ...state,
    attempts: [],
    lessons: Object.fromEntries(['0', '1', '2'].map((i) => [lessonKey('math', +i), { value: true, ts: 1 }])),
    labs: { 0: { value: true, ts: 1 }, 1: { value: true, ts: 1 } },
    projects: { 0: { value: [0, 1], ts: 1 } },
  };
  const empty = dailyPlan({ modules, questions, coding: [], projects, state: everything, labNames: ['实验一', '实验二'], minutes: 60, now: NOW });
  assert.deepEqual(empty.tasks, []);
  assert.equal(empty.totalMinutes, 0);
});

test('nextStamp 保证同一键的写入时间戳严格递增', () => {
  assert.equal(nextStamp(undefined, 1000), 1000);
  assert.equal(nextStamp(900, 1000), 1000);
  assert.equal(nextStamp(1000, 1000), 1001);
  assert.equal(nextStamp(1000, 999), 1001);
  assert.equal(nextStamp(1001, 1000), 1002);
});

test('思考卡片：从课程构建 27+24 张、判分间隔 1/3/7/14/30 天、到期筛选', () => {
  const modules = [
    {
      id: 'math',
      name: '数学',
      lessons: [
        {
          title: '课一',
          sections: [
            { heading: '节一', blocks: [{ ask: '问题甲？', explain: '解释甲' }, { formula: 'x = 1' }] },
            { heading: '节二', blocks: [{ ask: '问题乙？', explain: '解释乙' }] },
          ],
          question: '课末问题？',
          answer: '课末答案',
        },
        { title: '课二', sections: [{ heading: '节一', blocks: ['文字'] }] },
      ],
    },
  ];
  const cards = buildCards(modules);
  assert.deepEqual(cards.map((c) => c.id), ['ask-math-0-0-0', 'ask-math-0-1-0', 'case-math-0']);
  assert.equal(cards[0].front, '问题甲？');
  assert.equal(cards[0].back, '解释甲');
  assert.equal(cards[2].kind, 'case');
  assert.ok(cards[0].source.includes('第 1 节《课一》'));
  const now = 1000000;
  const first = gradeCard(undefined, true, now);
  assert.equal(first.streak, 1);
  assert.equal(first.due, now + 86400000);
  const second = gradeCard(first, true, now);
  assert.equal(second.streak, 2);
  assert.equal(second.due, now + 3 * 86400000);
  let rec = second;
  for (const days of [7, 14, 30, 30]) {
    rec = gradeCard(rec, true, now);
  }
  assert.equal(rec.streak, 5);
  assert.equal(rec.due, now + 30 * 86400000);
  const failed = gradeCard(rec, false, now);
  assert.deepEqual(failed, { known: false, due: now + 600000, streak: 0 });
  const records = {
    [cards[0].id]: { value: { known: true, due: now + 1000, streak: 1 }, ts: 1 },
    [cards[1].id]: { value: { known: false, due: now - 1, streak: 0 }, ts: 1 },
  };
  assert.deepEqual(dueCards(cards, {}, now), []);
  const lessons = { 'lesson-math-0': { value: true } };
  assert.deepEqual(dueCards(cards, { lessons }, now), cards);
  assert.deepEqual(dueCards(cards, { cards: records }, now), [cards[1]]);
  assert.deepEqual(dueCards(cards, { lessons, cards: records }, now), [cards[1], cards[2]]);
  assert.deepEqual(dueCards(cards, { lessons, cards: records }, now + 1000), [cards[1], cards[0], cards[2]]);
});

test('dailyPlan 在有到期卡片时插入卡片任务，顺序在题目复习之后、课程之前', () => {
  const modules = [{ id: 'math', name: '数学', lessons: [{ title: 'm0' }, { title: 'm1' }, { title: 'm2' }] }];
  const questions = [{ id: 'q1', module: 'math', tag: 'a' }];
  const state = {
    attempts: [{ qid: 'q1', time: PAST, due: PAST, correct: false, hinted: false, revealed: false }],
    lessons: {}, labs: {}, suspended: {}, projects: {},
  };
  const plan = dailyPlan({ modules, questions, coding: [], projects: [], state, labNames: [], dueCards: 3, minutes: 60, now: NOW });
  assert.deepEqual(plan.tasks.map((t) => t.kind), ['review', 'cards', 'lesson']);
  assert.equal(plan.tasks[1].href, '#review/cards');
  const backlog = dailyPlan({ modules, questions: [], state, dueCards: 51, now: NOW });
  assert.equal(backlog.tasks[0].label, '复习 5 张思考卡片');
  assert.equal(backlog.tasks[0].minutes, 10);
});
