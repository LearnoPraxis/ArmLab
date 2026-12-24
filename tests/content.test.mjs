import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { modules } from '../lessons.js';
import { toleranceOf } from '../logic.js';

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
