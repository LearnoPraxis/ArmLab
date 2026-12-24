// 纯函数模块：不依赖 DOM，浏览器（app.js）与 node 测试共用。
// 所有函数都不修改传入参数。

export function toleranceOf(q) {
  if (typeof q.tol === 'number' && Number.isFinite(q.tol)) return q.tol;
  if (Number.isInteger(q.digits) && q.digits >= 0 && q.digits <= 10) return 0.5 * 10 ** -q.digits;
  return 0.0001;
}

export function latestAttempt(attempts, qid) {
  let best = null;
  for (const a of attempts || []) {
    if (a.qid !== qid) continue;
    if (!best || a.time >= best.time) best = a;
  }
  return best;
}

export function isMastered(attempts, qid) {
  const a = latestAttempt(attempts, qid);
  return !!(a && a.correct && !a.hinted && !a.revealed);
}

export function isDue(attempts, qid, now = Date.now()) {
  const a = latestAttempt(attempts, qid);
  return !!(a && (!a.correct || new Date(a.due || a.time).getTime() <= now));
}

// 同一键在极短时间内被连续修改时，保证时间戳严格递增，避免服务端合并丢弃后写。
export function nextStamp(previous, now = Date.now()) {
  if (Number.isFinite(previous) && previous >= now) return Math.floor(previous) + 1;
  return now;
}

const DAY = 86400000;

export function buildCards(modules) {
  const cards = [];
  for (const m of modules || []) {
    (m.lessons || []).forEach((l, li) => {
      (l.sections || []).forEach((s, si) => {
        (s.blocks || []).forEach((b, bi) => {
          if (b && b.ask && b.explain) {
            cards.push({
              id: `ask-${m.id}-${li}-${si}-${bi}`,
              lessonKey: lessonKey(m.id, li),
              kind: 'ask',
              front: b.ask,
              back: b.explain,
              source: `${m.name} · 第 ${li + 1} 节《${l.title}》 · 第 ${si + 1} 小节「${s.heading}」`,
            });
          }
        });
      });
      if (l.question && l.answer) {
        cards.push({
          id: `case-${m.id}-${li}`,
          lessonKey: lessonKey(m.id, li),
          kind: 'case',
          front: l.question,
          back: l.answer,
          source: `${m.name} · 第 ${li + 1} 节《${l.title}》 · 课末自测`,
        });
      }
    });
  }
  return cards;
}

export const CARD_INTERVALS = [1, 3, 7, 14, 30];

export function gradeCard(previous, known, now = Date.now()) {
  const prevStreak = previous && Number.isInteger(previous.streak) ? previous.streak : 0;
  if (known) {
    const streak = Math.min(prevStreak + 1, CARD_INTERVALS.length);
    const days = CARD_INTERVALS[Math.min(streak - 1, CARD_INTERVALS.length - 1)];
    return { known: true, due: now + days * DAY, streak };
  }
  return { known: false, due: now + 10 * 60 * 1000, streak: 0 };
}

export const CARD_BATCH = 5;

export function dueCards(cards, state, now = Date.now()) {
  const due = [];
  const fresh = [];
  for (const card of cards) {
    const record = state.cards?.[card.id]?.value;
    if (record) {
      if (record.due <= now) due.push(card);
    } else if (state.lessons?.[card.lessonKey]?.value) {
      fresh.push(card);
    }
  }
  due.sort((a, b) => state.cards[a.id].value.due - state.cards[b.id].value.due);
  return due.concat(fresh);
}

export function tagSummary(questions, attempts, now = Date.now(), suspended = () => false) {
  const byId = new Map();
  const groups = new Map();
  for (const q of questions) {
    byId.set(q.id, q);
    if (suspended(q.id)) continue;
    if (!groups.has(q.tag)) {
      groups.set(q.tag, { tag: q.tag, module: q.module, total: 0, practiced: 0, mastered: 0, helped: 0, recent: 0 });
    }
    const t = groups.get(q.tag);
    t.total++;
    const a = latestAttempt(attempts, q.id);
    if (a) {
      t.practiced++;
      if (a.correct && !a.hinted && !a.revealed) t.mastered++;
      else if (a.hinted || a.revealed) t.helped++;
    }
  }
  const since = now - 7 * DAY;
  for (const a of attempts || []) {
    const at = new Date(a.time).getTime();
    if (!(at >= since)) continue;
    const t = groups.get(byId.get(a.qid)?.tag);
    if (t) t.recent++;
  }
  return [...groups.values()].map((t) => ({
    ...t,
    rate: t.practiced ? t.mastered / t.practiced : 0,
  }));
}

export function weakestTags(summary, limit = 5) {
  return summary
    .filter((t) => t.practiced > 0 && t.mastered < t.practiced)
    .sort(
      (a, b) =>
        a.rate - b.rate ||
        b.helped - a.helped ||
        b.practiced - a.practiced ||
        a.tag.localeCompare(b.tag, 'zh-Hans-CN'),
    )
    .slice(0, limit);
}

export function lessonKey(moduleId, index) {
  return `lesson-${moduleId}-${index}`;
}

export function nextLesson(modules, lessonsState = {}) {
  for (const m of modules) {
    for (let i = 0; i < m.lessons.length; i++) {
      if (!lessonsState[lessonKey(m.id, i)]?.value) {
        return { moduleId: m.id, moduleName: m.name, index: i, title: m.lessons[i].title };
      }
    }
  }
  return null;
}

// 今日队列：到期复习 → 下一节未读课 → 未完成实验 → 未通过编程题 → 项目下一步。
// 按每日建议时长截断（至少 2 项，最多 4 项）。
export function dailyPlan({ modules, questions, coding = [], projects = [], state, labNames = [], dueCards: cardCount = 0, minutes = 45, now = Date.now() }) {
  const attempts = state?.attempts || [];
  const suspended = (id) => !!state?.suspended?.[id]?.value;
  const candidates = [];

  const review = questions.filter((q) => !suspended(q.id) && isDue(attempts, q.id, now));
  if (review.length) {
    candidates.push({
      kind: 'review',
      label: `复习 ${Math.min(review.length, 10)} 道到期题`,
      detail: review.length > 10 ? `共 ${review.length} 道到期，先做 10 道` : '到期复习，找回上次没答对的点',
      minutes: Math.min(15, Math.max(3, review.length * 2)),
      href: '#review',
      ids: review.slice(0, 10).map((q) => q.id),
    });
  }

  if (cardCount > 0) {
    const batch = Math.min(cardCount, CARD_BATCH);
    candidates.push({
      kind: 'cards',
      label: `复习 ${batch} 张思考卡片`,
      detail: cardCount > batch ? `共 ${cardCount} 张待复习，先做一轮` : '先合上解析自答，再翻转核对',
      minutes: batch * 2,
      href: '#review/cards',
    });
  }

  const next = nextLesson(modules, state?.lessons || {});
  if (next) {
    candidates.push({
      kind: 'lesson',
      label: `学习《${next.title}》`,
      detail: `${next.moduleName} · 第 ${next.index + 1} 节`,
      minutes: 15,
      href: `#lesson/${next.moduleId}/${next.index}`,
    });
  }

  const lab = labNames.findIndex((_, i) => !state?.labs?.[i]?.value);
  if (lab >= 0) {
    candidates.push({
      kind: 'lab',
      label: `交互实验 ${lab + 1}：${labNames[lab]}`,
      detail: '未完成 · 先预测再拖动',
      minutes: 10,
      href: `#labs/${lab}`,
    });
  }

  const code = coding.find((c) => !suspended(c.id) && !isMastered(attempts, c.id));
  if (code) {
    candidates.push({
      kind: 'code',
      label: `Python 实操：${code.title}`,
      detail: '未通过测试',
      minutes: 15,
      href: `#code/${code.id}`,
    });
  }

  for (let i = 0; i < projects.length; i++) {
    const done = state?.projects?.[i]?.value || [];
    if (done.length < projects[i].steps.length) {
      candidates.push({
        kind: 'project',
        label: `项目：${projects[i].title}`,
        detail: `第 ${done.length + 1} / ${projects[i].steps.length} 步`,
        minutes: 10,
        href: `#projects/${i}`,
      });
      break;
    }
  }

  const tasks = [];
  let total = 0;
  for (const task of candidates) {
    if (tasks.length >= 4) break;
    if (tasks.length >= 2 && total + task.minutes > minutes) break;
    tasks.push(task);
    total += task.minutes;
  }
  return { tasks, totalMinutes: total };
}
