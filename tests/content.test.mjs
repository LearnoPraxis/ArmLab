import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { modules, projects, roadmap } from '../lessons.js';
import { toleranceOf, buildCards } from '../logic.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const byId = new Map(modules.map((m) => [m.id, m]));
const files = ['fundamentals', 'motion', 'sensing', 'research'];

function loadQuestions() {
  const out = [];
  for (const file of files) {
    const rows = JSON.parse(readFileSync(join(root, `${file}.json`), 'utf8'));
    for (const q of rows) out.push(q);
  }
  return out;
}

test('内置题 200 道且都能映射到所属课的合法小节', () => {
  const questions = loadQuestions();
  assert.equal(questions.length, 200);
  const ids = new Set();
  for (const q of questions) {
    const m = byId.get(q.module);
    assert.ok(m, q.id);
    assert.ok(Number.isInteger(q.lesson) && q.lesson >= 0 && q.lesson < m.lessons.length, q.id);
    const lesson = m.lessons[q.lesson];
    assert.ok(Number.isInteger(q.section), `${q.id} missing section`);
    assert.ok(q.section >= 0 && q.section < lesson.sections.length, `${q.id} section out of range`);
    assert.ok(lesson.sections[q.section].heading.trim().length > 0, q.id);
    assert.ok(!ids.has(q.id), `duplicate id ${q.id}`);
    ids.add(q.id);
    if (q.choices) {
      assert.ok(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.choices.length, q.id);
    } else {
      assert.ok(Number.isInteger(q.digits), `${q.id} digits`);
      assert.ok(typeof q.unit === 'string' && q.unit.trim(), `${q.id} unit`);
      const tol = toleranceOf(q);
      assert.ok(tol >= 0, `${q.id} tolerance`);
      assert.ok(Math.abs(q.answer - Math.round(q.answer * 10 ** q.digits) / 10 ** q.digits) < 1e-9, q.id);
    }
  }
});

test('选择题正确项分布均匀，四选项题占比稳定', () => {
  const counts = { 0: 0, 1: 0, 2: 0, 3: 0 };
  for (const q of loadQuestions()) if (q.choices) counts[q.answer]++;
  assert.deepEqual(counts, { 0: 37, 1: 37, 2: 37, 3: 37 });
});

test('改错题覆盖四元数取反、伸直转肩和最近秩 P95 的边界', () => {
  const coding = JSON.parse(readFileSync(join(root, 'coding.json'), 'utf8'));
  const rotation = coding.find((q) => q.id === 'debug02');
  const { args: [a, b], expected } = rotation.tests[0];
  const dot = a.reduce((sum, x, i) => sum + x * b[i], 0);
  assert.equal(dot, -1);
  assert.equal(expected, 0);
  assert.ok(rotation.q.includes(`${2 * Math.acos(dot) * 180 / Math.PI}°`));

  const arm = coding.find((q) => q.id === 'debug03');
  const straight = arm.tests.find(({ args: [, , shoulder, elbow] }) => shoulder === Math.PI / 2 && elbow === 0);
  const [upper, lower] = straight.args;
  assert.deepEqual(straight.expected, [0, upper + lower]);
  assert.ok(arm.check.includes(`(${lower},${upper})`));

  const p95 = coding.find((q) => q.id === 'debug07');
  for (const n of [20, 40]) {
    const { args: [xs], expected } = p95.tests.find(({ args: [values] }) => values.length === n);
    const rank = n * 19 / 20;
    const sorted = [...xs].sort((x, y) => x - y);
    assert.equal(expected, sorted[rank - 1]);
    assert.notEqual(expected, sorted[rank]);
  }
});

test('数据诊断题 8 道，两步选项与课程小节引用均合法', () => {
  const items = JSON.parse(readFileSync(join(root, 'diagnosis.json'), 'utf8'));
  assert.equal(items.length, 8);
  const ids = new Set();
  for (const item of items) {
    assert.match(item.id, /^diag\d{2}$/);
    assert.ok(!ids.has(item.id));
    ids.add(item.id);
    const m = byId.get(item.module);
    assert.ok(m, item.id);
    const lesson = m.lessons[item.lesson];
    assert.ok(lesson, item.id);
    assert.ok(Number.isInteger(item.section) && item.section >= 0 && item.section < lesson.sections.length, item.id);
    assert.ok(lesson.sections[item.section].heading.trim().length > 0, item.id);
    for (const field of ['title', 'scenario', 'tag', 'why']) {
      assert.equal(typeof item[field], 'string', item.id);
      assert.ok(item[field].trim().length > 0, item.id);
    }
    for (const [prefix, count] of [['cause', 4], ['check', 4]]) {
      const options = item[prefix + 'Options'];
      assert.equal(options.length, count, item.id);
      assert.ok(options.every((o) => typeof o === 'string' && o.trim().length > 0), item.id);
      assert.ok(Number.isInteger(item[prefix]) && item[prefix] >= 0 && item[prefix] < count, item.id);
    }
    assert.ok(Array.isArray(item.data.head) && item.data.head.length >= 2, item.id);
    assert.ok(Array.isArray(item.data.rows) && item.data.rows.length >= 1, item.id);
    for (const row of item.data.rows) assert.equal(row.length, item.data.head.length, item.id);
  }
  for (const field of ['cause', 'check']) {
    const counts = [0, 0, 0, 0];
    for (const item of items) counts[item[field]]++;
    assert.deepEqual(counts, [2, 2, 2, 2]);
  }
  assert.equal(new Set(items.map((d) => `${d.cause}-${d.check}`)).size, items.length);
  const sync = items.find((d) => d.id === 'diag01');
  for (const [, cam, imu] of sync.data.rows) assert.equal(Math.round(1000 * (cam - imu)), 40);
  assert.match(sync.causeOptions[sync.cause], /时间轴/);
  assert.match(sync.checkOptions[sync.check], /共同事件/);
});

test('每课都有 3 条非空且互不重复的“我能”自评', () => {
  let lessons = 0;
  for (const m of modules) {
    for (const l of m.lessons) {
      lessons++;
      assert.ok(Array.isArray(l.can) && l.can.length === 3, `${m.id}/${l.title}`);
      const texts = l.can.map((t) => t.trim());
      assert.ok(texts.every((t) => t.length >= 10), `${m.id}/${l.title}`);
      assert.equal(new Set(texts).size, 3, `${m.id}/${l.title}`);
    }
  }
  assert.equal(lessons, 24);
});

test('思考卡片共 51 张：27 处“停下来想一想”+ 24 节课末自测，ID 唯一', () => {
  const cards = buildCards(modules);
  const asks = cards.filter((c) => c.kind === 'ask');
  const cases = cards.filter((c) => c.kind === 'case');
  assert.equal(asks.length, 27);
  assert.equal(cases.length, 24);
  assert.equal(cards.length, 51);
  assert.equal(new Set(cards.map((c) => c.id)).size, 51);
  for (const card of cards) {
    assert.ok(card.front.trim() && card.back.trim() && card.source.trim(), card.id);
    assert.match(card.id, /^[A-Za-z0-9_-]{1,180}$/);
    assert.doesNotMatch(card.front, /上例中|上述|上面的原函数|同样三个时刻|表中哪一格|若改成请求/);
    assert.equal(card.lessonKey, card.id.replace(/^(ask|case)-(\w+)-(\d+).*$/, 'lesson-$2-$3'));
  }
});

test('4 个项目都有 6 个模板字段与 4 条自检；8 周交接单字段完整', () => {
  assert.equal(projects.length, 4);
  for (const p of projects) {
    assert.ok(Array.isArray(p.template) && p.template.length === 6, p.title);
    assert.ok(p.template.every((f) => f.label && f.hint), p.title);
    assert.ok(Array.isArray(p.rubric) && p.rubric.length === 4, p.title);
    assert.ok(p.rubric.every((r) => r.trim().length >= 8), p.title);
  }
  assert.equal(roadmap.length, 8);
  roadmap.forEach((w, i) => {
    assert.equal(w.week, i + 1);
    assert.ok(w.title && w.inside && w.practice && w.outside, `week ${w.week}`);
    assert.ok(Array.isArray(w.check) && w.check.length === 3, `week ${w.week}`);
  });
});
