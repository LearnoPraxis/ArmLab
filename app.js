import { modules, projects, roadmap } from './lessons.js';
import { mountLab } from './labs.js';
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
} from './logic.js';
const $ = (s) => document.querySelector(s),
  E = (s) =>
    String(s ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
const icon = (n) => `<i data-lucide="${n}"></i>`;
const cardsData = buildCards(modules),
  M = (id) => modules.find((m) => m.id === id),
  fmt = (d) => new Date(d).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' });
const today = () => new Date().toLocaleDateString('en-CA');
let state,
  questions = [],
  coding = [],
  diagnosis = [],
  token = '',
  currentQ = null,
  queue = [],
  qi = 0,
  stopExample = null,
  saving = Promise.resolve(),
  pendingSaves = 0,
  activeSource = '',
  disposed = () => {},
  filter = { module: 'all', level: 'all', search: '', mode: 'free' },
  runSummary = [],
  roundKind = 'free';
function icons() {
  window.lucide.createIcons();
}
function toast(text) {
  $('#toast').textContent = text;
  $('#toast').classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => $('#toast').classList.remove('show'), 3500);
}
async function api(path, body) {
  const r = await fetch(
    '/api/' + path,
    body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-ArmLab-Token': token },
          body: JSON.stringify(body),
        }
      : {},
  );
  let d;
  try {
    d = await r.json();
  } catch {
    throw Error('服务连接异常，请检查本地程序是否运行');
  }
  if (!r.ok) throw Error(d.error || '请求失败');
  return d;
}
function save() {
  const snapshot = structuredClone(state);
  pendingSaves++;
  $('#save-status').textContent = '正在保存…';
  saving = saving
    .catch(() => {})
    .then(() => api('save', { state: snapshot }))
    .then(() => {
      $('#save-status').textContent = '已保存到本机';
    })
    .catch((e) => {
      $('#save-status').textContent = '保存失败 · 请导出备份';
      toast(e.message);
      throw e;
    })
    .finally(() => pendingSaves--);
  saving.catch(() => {});
  return saving;
}
function set(section, key, value) {
  const ts = nextStamp(state[section][key]?.ts, Date.now());
  state[section][key] = { value, ts };
  save().catch(() => {});
}
function val(section, key, def) {
  return state[section][key]?.value ?? def;
}
function latest(id) {
  return latestAttempt(state.attempts, id);
}
function suspended(id) {
  return !!val('suspended', id, false);
}
function mastered(q) {
  return isMastered(state.attempts, q.id);
}
function due(q) {
  return !suspended(q.id) && isDue(state.attempts, q.id);
}
function moduleProgress(m) {
  const qs = questions.filter((q) => q.module === m.id && !suspended(q.id));
  return { n: qs.length, done: qs.filter(mastered).length };
}
function record(qid, correct, hinted = false, revealed = false) {
  const prev = state.attempts.filter((a) => a.qid === qid);
  let streak = 0;
  for (let i = prev.length - 1; i >= 0; i--) {
    if (!prev[i].correct || prev[i].hinted || prev[i].revealed) break;
    streak++;
  }
  const days = correct && !hinted && !revealed ? [1, 3, 7, 14, 30][Math.min(streak, 4)] : 0;
  state.attempts.push({
    id: crypto.randomUUID(),
    qid,
    time: new Date().toISOString(),
    due: new Date(Date.now() + days * 86400000).toISOString(),
    correct,
    hinted,
    revealed,
  });
  save().catch(() => {});
}
function head(title, sub, action = '') {
  return `<div class="page-head"><div><div class="eyebrow">ARMLAB / FOUNDATIONS</div><h1>${title}</h1><p>${sub}</p></div>${action}</div>`;
}
function button(text, action, kind = 'primary') {
  return `<button class="${kind}" data-act="${action}">${text}</button>`;
}
function empty(title, sub) {
  return `<div class="empty">${icon('sprout')}<h3>${title}</h3><p>${sub}</p></div>`;
}
function renderNav(page) {
  const nav = [
    ['home', 'layout-dashboard', '学习工作台'],
    ['learn', 'network', '知识路线'],
    ['train', 'layers', '练习题库'],
    ['labs', 'box', '交互实验'],
    ['code', 'terminal', 'Python 实操'],
    ['diagnose', 'activity', '数据诊断'],
    ['projects', 'folder-kanban', '综合项目'],
    ['review', 'bookmark-check', '复习与笔记'],
    ['stats', 'chart-no-axes-combined', '能力记录'],
    ['settings', 'settings-2', '设置与备份'],
  ];
  $('#nav').innerHTML = nav
    .map(
      ([id, i, n], idx) =>
        `${idx === 7 ? '<div class="nav-divider"></div>' : ''}<a class="navitem ${page === id || (page === 'question' && id === 'train') || (page === 'lesson' && id === 'learn') ? 'active' : ''}" href="#${id}" title="${n}">${icon(i)}<span>${n}</span>${id === 'train' ? `<span class="navnum">${questions.length}</span>` : ''}</a>`,
    )
    .join('');
  $('#breadcrumb').textContent =
    '学习空间 / ' + (nav.find((x) => x[0] === page)?.[2] || '知识与实践');
}
const armArt = `<svg viewBox="0 0 470 260" aria-label="机械臂空间示意" role="img"><defs><pattern id="grid" width="25" height="25" patternUnits="userSpaceOnUse"><path d="M25 0H0V25" fill="none" stroke="#cbdaf0" stroke-width=".6"/></pattern><linearGradient id="link" x2="1" y2="1"><stop stop-color="#86a7ed"/><stop offset="1" stop-color="#c5d5f5"/></linearGradient></defs><g transform="translate(0,18)"><path d="M40 188L190 99L430 172L278 256Z" fill="url(#grid)"/><ellipse cx="213" cy="202" rx="90" ry="15" fill="#dce6f9"/><path d="M102 195H183L201 215H122Z" fill="#c2d4f5" stroke="#a5bce6"/><path d="M118 181H174V201H118Z" fill="#8daee8"/><path d="M147 183L165 105L248 71L315 120" stroke="#aac2ef" stroke-width="27" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="M147 183L165 105L248 71L315 120" stroke="url(#link)" stroke-width="21" stroke-linecap="round" stroke-linejoin="round" fill="none"/><g fill="#eff5ff" stroke="#7398dc" stroke-width="3"><circle cx="147" cy="183" r="13"/><circle cx="165" cy="105" r="15"/><circle cx="248" cy="71" r="13"/><circle cx="315" cy="120" r="9"/></g><g fill="#7097df"><circle cx="147" cy="183" r="4"/><circle cx="165" cy="105" r="5"/><circle cx="248" cy="71" r="4"/></g><path d="M321 119l17 8-2 15m-25-14 9 15 16-1" fill="none" stroke="#6089d5" stroke-width="6" stroke-linecap="round"/><path d="M337 142l41-16m-41 16 1-43m-1 43 27 19" stroke="#81a3d8" stroke-width="1.5"/><g fill="#8198bc" font-family="monospace" font-size="10"><text x="382" y="128">x</text><text x="336" y="94">z</text><text x="368" y="168">y</text><text x="83" y="62">θ₁</text><text x="222" y="31">θ₂</text></g><path d="M88 72Q129 73 140 106M233 45Q255 46 270 62M164 105V218M315 120V231" fill="none" stroke="#9db5db" stroke-dasharray="4 5"/><circle cx="337" cy="142" r="28" fill="none" stroke="#bed0ef" stroke-dasharray="3 6"/></g></svg>`;
function moduleCard(m, i) {
  const p = moduleProgress(m);
  return `<article class="module-card" style="--mc:${m.color}"><div class="module-top"><div class="module-icon">${icon(m.icon)}</div><span class="module-no">${String(i + 1).padStart(2, '0')} / FOUNDATION</span></div><h3>${m.name}</h3><p>${m.desc}</p><div class="progress"><b style="width:${p.n ? (p.done / p.n) * 100 : 0}%;background:${m.color}"></b></div><div class="module-foot"><span>${p.done} / ${p.n} 已独立答对</span><a href="#lesson/${m.id}/0">进入学习 ${icon('arrow-up-right')}</a></div></article>`;
}
function renderHome() {
  const done = questions.filter(mastered).length,
    day = state.attempts.filter(
      (a) => new Date(a.time).toLocaleDateString('en-CA') === today(),
    ).length;
  const next = nextLesson(modules, state.lessons || {});
  const review = questions.filter(due).length,
    dueCardCount = dueCards(cardsData, state.cards).length,
    plan = dailyPlan({
      modules,
      questions,
      coding,
      projects,
      state,
      labNames,
      dueCards: dueCardCount,
      minutes: val('settings', 'minutes', 45),
    });
  $('#main').innerHTML =
    head(
      '把好奇，变成研究能力。',
      '从一条轨迹、一次变换、一个小实验开始。',
      `<span class="pill gray">${new Date().toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' })}</span>`,
    ) +
    `<section class="hero"><div class="hero-content"><span class="pill">${icon('route')} 为机器人科研打好基础</span><h2>读懂原理，动手验证。<br>搭建你的具身智能知识地图。</h2><p>8 个能力模块 · ${questions.length} 道基础练习 · 3 个可视化实验<br>每天 30–60 分钟，让知识在实践中连接起来。</p><div class="hero-buttons"><a class="primary" href="${next ? `#lesson/${next.moduleId}/${next.index}` : '#projects'}">${icon('play')} ${next ? (done ? '继续学习' : '开始学习') : '打开项目'}</a><button class="secondary" data-act="diagnose">${icon('scan-line')} 8 题起点评估</button></div></div><div class="hero-art">${armArt}<span class="art-label">HUMAN → MOTION → ROBOT</span></div></section><div class="stats-grid">${[
      ['独立答对', done, '/ ' + questions.length, 'circle-check'],
      ['今日练习', day, '次', 'pencil-line'],
      ['待巩固', review, '题', 'rotate-ccw'],
      ['完成实验', Object.values(state.labs).filter((x) => x.value).length, '/ 3', 'flask-conical'],
    ]
      .map(
        ([l, n, u, i]) =>
          `<div class="stat"><div><span class="stat-label">${l}</span><span class="stat-num">${n}</span><span class="stat-unit">${u}</span></div><div class="stat-icon">${icon(i)}</div></div>`,
      )
      .join(
        '',
      )}</div><div class="home-columns"><section><div class="section-head"><h2>你的能力地图</h2><a class="text-button" href="#learn">查看完整路线 ${icon('arrow-right')}</a></div><div class="module-grid">${modules.map(moduleCard).join('')}</div></section><aside><div class="section-head"><h2>今天，学一点</h2><span>按你的节奏</span></div><div class="panel"><div class="flex space-between"><span class="pill green">今日计划 · 约 ${plan.totalMinutes} 分钟</span>${icon('sun')}</div><div class="daily-time"><b>${val('settings', 'minutes', 45)}</b><span>分钟 / 建议投入</span></div><div class="schedule">${plan.tasks.length ? plan.tasks.map((t, i) => `<a href="${t.href}"><span class="step-no">${i + 1}</span>${E(t.label)}<small>约 ${t.minutes} 分钟 · ${E(t.detail)}</small></a>`).join('') : '<p class="muted">今天的计划已完成。可以自由复习，或到题库重做任意练习。</p>'}</div>${plan.tasks.length ? `<button class="primary full" data-act="daily">开始今日学习 ${icon('arrow-right')}</button>` : ''}</div><div class="panel principle">${icon('lightbulb')}<h3>AI 可以帮你写代码，<br>但理解需要你亲自完成。</h3><p>每次练习，试着回答：输入是什么？假设是什么？结果又该如何验证？</p></div><div class="panel"><h3>先复习，再向前</h3><p class="muted">${review ? `有 ${review} 道题等待你重新解释。` : '你的复习清单会随练习自动建立。'}${dueCardCount ? `另有 ${dueCardCount} 张思考卡片待复习。` : ''}复习不是追求连续打卡，而是找回理解。</p><a class="text-button" href="#review">打开复习清单 ${icon('arrow-right')}</a></div></aside></div>`;
  bindHome();
}
function currentPlan() {
  return dailyPlan({
    modules,
    questions,
    coding,
    projects,
    state,
    labNames,
    dueCards: dueCards(cardsData, state.cards).length,
    minutes: val('settings', 'minutes', 45),
  });
}
function bindHome() {
  document.querySelectorAll('[data-act]').forEach(
    (b) =>
      (b.onclick = () => {
        if (b.dataset.act === 'diagnose') {
          start(
            modules
              .map((m) => questions.find((q) => q.module === m.id && q.level === 1))
              .filter(Boolean),
            'diagnose',
          );
        } else if (b.dataset.act === 'daily') {
          const first = currentPlan().tasks[0];
          if (!first) return toast('今日没有待办，可以自由练习');
          if (first.kind === 'review' && first.ids?.length) {
            start(first.ids.map((id) => questions.find((q) => q.id === id)).filter(Boolean));
          } else {
            location.hash = first.href.slice(1);
          }
        }
      }),
  );
}
function renderLearn() {
  $('#main').innerHTML =
    head('知识路线', '先掌握坐标、数据和验证，再把它们连接成系统。') +
    `<div class="help-note">建议顺序：数学 / Python → 空间几何 → 机器人运动学 / IMU → 示教学习。实验设计与论文阅读可以贯穿全程。所有模块始终开放。</div><div class="module-grid">${modules.map((m, i) => moduleCard(m, i)).join('')}</div>`;
}
function readingBlock(b, noteKey = '') {
  if (typeof b === 'string') return `<p>${E(b)}</p>`;
  if (b.drawing)
    return `<figure><svg viewBox="0 0 320 194" role="img" aria-label="${E(b.caption)}" text-anchor="middle" fill="#33455d" stroke-linejoin="round" stroke-linecap="round">${b.drawing}</svg><figcaption>${E(b.caption)}</figcaption></figure>`;
  if (b.table) {
    const [labels, ...rows] = b.table;
    return `<div class="table-wrap"><table><thead><tr>${labels.map((s) => `<th scope="col">${E(s)}</th>`).join('')}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((s) => `<td>${E(s)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  if (b.ask) {
    const saved = noteKey ? val('notes', noteKey, '') : '';
    return `<div class="pause" data-ask-block${noteKey ? ` data-ask-key="${E(noteKey)}"` : ''} data-explain="${E(b.explain)}"><strong>停下来想一想</strong><p>${E(b.ask)}</p><label class="ask-predict">先写下你的预测（一句话即可）<textarea data-ask-input rows="2" placeholder="先写预测，再展开核对…">${E(saved)}</textarea></label><div class="flex space-between"><small class="muted" data-ask-state>${saved.trim() ? '已保存预测草稿' : '写一句预测后才能展开解析'}</small><button type="button" class="secondary" data-ask-open ${saved.trim() ? '' : 'disabled'}>查看推理</button></div><div class="ask-compare" data-ask-compare hidden></div></div>`;
  }
  if (b.python)
    return `<div class="snippet">
    <div class="snippet-bar"><strong>Python · 离线验证</strong><button class="text-button" data-reset>还原示例</button></div>
    <textarea aria-label="可编辑的 Python 示例" rows="${b.python.split('\n').length}" wrap="off" spellcheck="false">${E(b.python)}</textarea>
    <div class="snippet-bar"><small>可改参数 · 离开本课不保存</small><button class="secondary" data-run>运行示例</button></div>
    <pre role="status"></pre></div>`;
  return `<pre class="codeblock ${b.terminal ? '' : 'formula'}">${E(b.terminal || b.formula)}</pre>`;
}
function lessonContent(l, ctx = {}) {
  const number = (i) => String(i + 1).padStart(2, '0');
  const contents = [
    ...l.sections.map((s) => s.heading),
    '例题 · ' + l.caseTitle,
    '课后自测与延伸阅读',
  ];
  return `<div class="reading">
    <h2>${E(l.title)}</h2><p class="lead">${E(l.lead)}</p>
    <details class="outline"><summary>本课目录 · ${l.sections.length} 个小节</summary><div>${contents.map((s, i) => `<button data-jump="${i}"><span>${number(i)}</span>${E(s)}</button>`).join('')}</div></details>
    ${l.sections
      .map(
        ({ heading, blocks }, i) => `
      <section><h3 tabindex="-1"><span>${number(i)}</span>${E(heading)}</h3>
      ${blocks
        .map((b, j) => readingBlock(b, ctx.key ? `ask-${ctx.key}-${i}-${j}` : ''))
        .join('')}</section>`,
      )
      .join('')}
    <section class="example"><h3 tabindex="-1">跟着做 · ${E(l.caseTitle)}</h3>
      ${l.figure ? readingBlock(l.figure) : ''}
      <ol>${l.steps.map((s) => `<li>${E(s)}</li>`).join('')}</ol></section>
    <p class="mistake"><b>容易出错的地方：</b>${E(l.pitfall)}</p>
    <section class="self-check"><h3 tabindex="-1">换个条件，自己试试</h3><p>${E(l.question)}</p>
      <details><summary>展开核对思路</summary><p>${E(l.answer)}</p></details></section>
    <footer class="sources"><h3>延伸阅读 · 联网选读</h3>${l.sources.map((s) => `<a target="_blank" rel="noopener noreferrer" href="${E(s.url)}">${E(s.book)} ↗<span>${E(s.part)}</span></a>`).join('')}</footer>
  </div>`;
}
function bindReading(root) {
  const outline = root.querySelector('.outline');
  const headings = root.querySelectorAll('section > h3');
  for (const jump of outline.querySelectorAll('[data-jump]'))
    jump.onclick = () => {
      outline.open = false;
      const target = headings[jump.dataset.jump];
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'start' });
    };
  for (const box of root.querySelectorAll('.snippet')) {
    const input = box.querySelector('textarea'),
      output = box.querySelector('pre');
    const run = box.querySelector('[data-run]'),
      reset = box.querySelector('[data-reset]');
    reset.onclick = () => {
      input.value = input.defaultValue;
      output.textContent = '';
    };
    input.oninput = () => {
      output.textContent = '';
    };
    run.onclick = () => {
      if (input.readOnly) return stopExample();
      stopExample?.();
      input.readOnly = reset.disabled = true;
      run.textContent = '停止运行';
      const finish = () => {
        input.readOnly = reset.disabled = false;
        run.textContent = '运行示例';
        stopExample = null;
      };
      stopExample = runPython(input.value, [], output, finish);
    };
  }
  for (const block of root.querySelectorAll('[data-ask-block]')) {
    const key = block.dataset.askKey;
    if (!key) continue;
    const input = block.querySelector('[data-ask-input]');
    const open = block.querySelector('[data-ask-open]');
    const stateEl = block.querySelector('[data-ask-state]');
    const compare = block.querySelector('[data-ask-compare]');
    let timer;
    const sync = () => {
      const value = input.value.trim();
      open.disabled = !value;
      open.textContent = '查看推理';
      compare.hidden = true;
      compare.innerHTML = '';
      stateEl.textContent = value ? '已保存预测草稿' : '写一句预测后才能展开解析';
    };
    const persist = () => {
      clearTimeout(timer);
      set('notes', key, input.value.trim());
      sync();
    };
    input.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(persist, 500);
    });
    input.addEventListener('blur', persist);
    open.addEventListener('click', () => {
      const prediction = input.value.trim();
      if (!prediction) return;
      clearTimeout(timer);
      set('notes', key, prediction);
      compare.innerHTML = `<div><b>我当时写的</b><p>${E(prediction)}</p></div><div><b>解析</b><p>${E(block.dataset.explain || '')}</p></div>`;
      compare.hidden = false;
      open.disabled = true;
      open.textContent = '已展开';
      stateEl.textContent = '对照自己的预测与解析，有出入就回到原文核对该小节。';
    });
  }
}
function renderLesson(id, n = 0) {
  const m = M(id) || modules[0];
  n = Math.min(2, Math.max(0, Math.trunc(+n) || 0));
  const l = m.lessons[n];
  const related = (q) => q.module === m.id && q.lesson === n;
  const practice = questions
    .filter(related)
    .sort((a, b) => Number(!!mastered(a)) - Number(!!mastered(b)) || a.level - b.level)
    .slice(0, 5);
  const next = n < 2 ? m : modules[modules.indexOf(m) + 1];
  const nextIndex = (n + 1) % 3;
  const recallKey = lessonKey(m.id, n);
  const recallMarks = Array.isArray(val('recall', recallKey, [])) ? val('recall', recallKey, []) : [];
  $('#main').innerHTML =
    head(
      m.name,
      `前置建议：${m.prereq}`,
      `<a href="#train/${m.id}" class="secondary">去练习 ${icon('arrow-right')}</a>`,
    ) +
    `<div class="tabs">${m.topics.map((s, i) => `<button data-lesson="${i}" class="${n === i ? 'active' : ''}">${i + 1}. ${s}</button>`).join('')}</div><article class="lesson"><div class="panel"><div class="eyebrow">教材版 V4 · 第 ${n + 1} / 3 节 · ${m.topics[n]}</div>
      ${lessonContent(l, { key: `${m.id}-${n}` })}
      ${l.lab !== undefined ? `<a class="text-button" href="#labs/${l.lab}">${icon('flask-conical')} 交互实验 · ${labNames[l.lab]}</a>` : ''}
      <div class="practice-links">${coding
        .filter(related)
        .map(
          (c) =>
            `<a class="text-button" href="#code/${c.id}">${icon('code-2')} Python · ${E(c.title)}</a>`,
        )
        .join('')}</div>
      <div class="question-actions"><button class="primary" id="lesson-exercise">练习本节 · ${practice.length} 题</button>
      ${next ? `<a class="secondary" href="#lesson/${next.id}/${nextIndex}">下一节 · ${E(next.topics[nextIndex])} ${icon('arrow-right')}</a>` : `<a class="secondary" href="#projects">动手做项目 ${icon('arrow-right')}</a>`}</div></div><div class="panel"><h3>用自己的话解释</h3><p>本节目标：${E(l.goal)}</p><textarea id="lesson-note" rows="4" placeholder="我的理解、疑问或验证方法…">${E(val('notes', `lesson-${m.id}-${n}`, ''))}</textarea><div class="flex space-between"><small class="muted">停止输入后自动保存</small><button class="text-button" id="lesson-ai">向助教提问 ${icon('sparkles')}</button></div></div><div class="panel"><h3>合上解析，我能……</h3><p class="muted">诚实勾选。答不上来的那条，就是下一节该重读的地方。自评只记为“可复述”，不计入独立答对。</p>${(l.can || []).map((t, i) => `<label class="checkstep"><input type="checkbox" data-can="${i}" ${recallMarks.includes(i) ? 'checked' : ''}><span>${E(t)}</span></label>`).join('')}<small class="muted" id="can-state">${recallMarks.length} / ${(l.can || []).length} 条可复述</small></div></article>`;
  document
    .querySelectorAll('[data-lesson]')
    .forEach((b) => (b.onclick = () => (location.hash = `lesson/${m.id}/${b.dataset.lesson}`)));
  bindReading($('.reading'));
  document.querySelectorAll('[data-can]').forEach((box) => {
    box.onchange = () => {
      const chosen = [...document.querySelectorAll('[data-can]:checked')]
        .map((x) => +x.dataset.can)
        .sort((a, b) => a - b);
      set('recall', recallKey, chosen);
      const st = $('#can-state');
      if (st) st.textContent = `${chosen.length} / ${(l.can || []).length} 条可复述`;
    };
  });
  const readKey = lessonKey(m.id, n);
  const markRead = () => {
    if (!val('lessons', readKey, false)) set('lessons', readKey, true);
  };
  const sentinel = document.querySelector('.lesson .self-check') || document.querySelector('.lesson .sources');
  let observer = null;
  if (sentinel && 'IntersectionObserver' in window) {
    observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          markRead();
          observer.disconnect();
        }
      },
      { threshold: 0.25 },
    );
    observer.observe(sentinel);
  }
  $('#lesson-exercise').onclick = () => {
    markRead();
    start(practice);
  };
  noteBinding('#lesson-note', `lesson-${m.id}-${n}`);
  const noteDispose = disposed;
  disposed = () => {
    observer?.disconnect();
    noteDispose?.();
  };
  $('#lesson-ai').onclick = () =>
    showAI(`我正在学习「${m.name} / ${l.title}」。${l.lead}\n请用不同的具体例子帮助我理解。`);
}
function noteBinding(sel, key) {
  const el = $(sel);
  let t;
  el.oninput = () => {
    clearTimeout(t);
    t = setTimeout(() => {
      set('notes', key, el.value);
    }, 600);
  };
  el.onblur = () => {
    clearTimeout(t);
    if (el.value !== val('notes', key, '')) set('notes', key, el.value);
  };
  const previous = disposed;
  disposed = () => {
    clearTimeout(t);
    if (el.value !== val('notes', key, '')) set('notes', key, el.value);
    previous?.();
  };
}
function renderTrain(module) {
  if (module && M(module)) filter.module = module;
  $('#main').innerHTML =
    head(
      '练习题库',
      '理解题、计算题与情境判断。先独立尝试，再打开提示。',
      `<button id="random-set" class="primary">${icon('shuffle')} 开始一组练习</button>`,
    ) +
    `<div class="tabs"><button data-mode="free" class="${filter.mode === 'free' ? 'active' : ''}">自由练习</button><button data-mode="challenge" class="${filter.mode === 'challenge' ? 'active' : ''}">分级挑战</button></div><div class="toolbar"><input type="search" id="search" placeholder="搜索知识点、题干…" value="${E(filter.search)}"><select id="module-filter" aria-label="模块筛选"><option value="all">全部能力模块</option>${modules.map((m) => `<option value="${m.id}" ${filter.module === m.id ? 'selected' : ''}>${m.name}</option>`).join('')}</select><select id="level-filter" aria-label="难度筛选"><option value="all">全部难度</option>${['理解', '应用', '分析'].map((x, i) => `<option value="${i + 1}" ${filter.level == i + 1 ? 'selected' : ''}>L${i + 1} · ${x}</option>`).join('')}</select></div>${filter.mode === 'challenge' ? '<div class="help-note">每轮最多 10 题；本轮无提示独立答对至少 80% 为挑战通过。这里是学习反馈，不是科研能力认证。</div>' : ''}<div id="question-list"></div>`;
  const list = () => {
    const qs = filtered();
    $('#question-list').innerHTML =
      `<div class="section-head"><span>共 ${qs.length} 题 · 先从 L1 开始</span><span>点击题目进入练习</span></div>` +
      qs
        .map(
          (q) =>
            `<div class="list-row"><div class="module-icon" style="--mc:${M(q.module).color}">${icon(M(q.module).icon)}</div><div class="row-title"><h3>${E(q.q)}</h3><p>${M(q.module).name} · L${q.level} · ${E(q.tag)} · ${q.choices ? '选择' : '数值填空'}${q.section != null && Number.isInteger(q.lesson) ? ` · 第 ${q.section + 1} 节` : ''}</p></div><span class="badge-status ${mastered(q) && !suspended(q.id) ? 'pass' : ''}">${suspended(q.id) ? '已暂停' : mastered(q) ? '已答对' : latest(q.id) ? '待巩固' : '未练习'}</span><button class="text-button" data-q="${E(q.id)}">练习 ${icon('arrow-right')}</button></div>`,
        )
        .join('');
    if (!qs.length)
      $('#question-list').innerHTML = empty('没有找到匹配的练习', '试试更短的关键词，或切换模块。');
    document
      .querySelectorAll('[data-q]')
      .forEach((b) => (b.onclick = () => start([questions.find((q) => q.id === b.dataset.q)])));
    icons();
  };
  list();
  $('#search').oninput = (e) => {
    filter.search = e.target.value;
    list();
  };
  $('#module-filter').onchange = (e) => {
    filter.module = e.target.value;
    list();
  };
  $('#level-filter').onchange = (e) => {
    filter.level = e.target.value;
    list();
  };
  $('#random-set').onclick = () =>
    start([...filtered()].sort(() => Math.random() - 0.5).slice(0, 10), filter.mode);
  document.querySelectorAll('[data-mode]').forEach(
    (b) =>
      (b.onclick = () => {
        filter.mode = b.dataset.mode;
        renderTrain();
        icons();
      }),
  );
}
function filtered() {
  return questions.filter(
    (q) =>
      (filter.module === 'all' || q.module === filter.module) &&
      (filter.level === 'all' || q.level == filter.level) &&
      `${q.q} ${q.tag}`.toLowerCase().includes(filter.search.toLowerCase()),
  );
}
function start(qs, kind = 'free') {
  if (!qs.length) return toast('当前没有可练习的题目');
  queue = qs;
  qi = 0;
  runSummary = [];
  roundKind = kind;
  const target = '#question/' + qs[0].id;
  if (location.hash === target) route();
  else location.hash = target;
}
function studyHelp(q) {
  const lesson = Number.isInteger(q.lesson) && M(q.module).lessons[q.lesson];
  const levels = q.cue && q.step ? ['1 方向', '2 方法', '3 步骤'] : ['查看提示'];
  return `<section class="study-help" aria-label="解题帮助">
    <div class="hint-levels" role="group" aria-label="选择提示程度">
      <strong>${icon('lightbulb')} 提示</strong>
      ${levels.map((name, i) => `<button type="button" data-hint="${i}" aria-pressed="false" aria-controls="hint-area">${name}</button>`).join('')}
    </div>
    <div id="hint-area" aria-live="polite"></div>
    ${
      lesson
        ? `<button class="text-button" id="read-topic">${icon('book-open')} 回看课程 · ${E(lesson.title)}</button>
      <dialog id="topic-dialog" aria-label="回看课程"><form method="dialog"><strong>${M(q.module).name}</strong><button class="secondary">返回作答</button></form><div class="lesson"></div></dialog>`
        : ''
    }
    <small class="help-state">${levels.length === 3 ? '可任选一档，重复点击收起。' : ''}作答前使用帮助不计独立答对。</small>
  </section>`;
}
function bindStudyHelp(q, markUsed) {
  const hints = q.cue && q.step ? [q.cue, q.hint, q.step] : [q.hint];
  const buttons = document.querySelectorAll('[data-hint]');
  function useHelp() {
    markUsed();
    $('.help-state').textContent = '已使用帮助，仍可继续作答。';
  }
  buttons.forEach(
    (b) =>
      (b.onclick = () => {
        const open = b.getAttribute('aria-pressed') !== 'true';
        buttons.forEach((x) => x.setAttribute('aria-pressed', String(open && x === b)));
        $('#hint-area').textContent = open ? hints[b.dataset.hint] : '';
        if (open) useHelp();
      }),
  );
  const dialog = $('#topic-dialog');
  function openTopic(section) {
    if (!dialog) return;
    if (!$('#submit-answer')?.disabled) useHelp();
    if (!dialog.querySelector('.reading')) {
      dialog.querySelector('.lesson').innerHTML = lessonContent(M(q.module).lessons[q.lesson], {
        key: `${q.module}-${q.lesson}`,
      });
      bindReading(dialog.querySelector('.reading'));
      dialog.onclose = () => stopExample?.();
    }
    dialog.showModal();
    const target = Number.isInteger(section)
      ? dialog.querySelectorAll('.reading > section > h3')[section]
      : null;
    if (target) target.scrollIntoView({ block: 'start' });
    else dialog.querySelector('.reading')?.scrollIntoView({ block: 'start' });
  }
  if (dialog) $('#read-topic').onclick = () => openTopic();
  return { openTopic, useHelp };
}
function answerLabel(q, value, reference = false) {
  if (q.choices) return `${String.fromCharCode(65 + value)} · ${E(q.choices[value])}`;
  const number =
    reference && Number.isInteger(q.digits) && q.digits >= 0 && q.digits <= 10
      ? value.toFixed(q.digits)
      : value;
  const label = Number(number) === value ? number : value;
  return `${label}${q.unit ? ' ' + E(q.unit) : ''}`;
}
function renderQuestion(id) {
  const q = questions.find((q) => q.id === id);
  if (!q) return ($('#main').innerHTML = empty('题目不存在', '返回题库选择一题。'));
  if (queue[qi]?.id !== id) {
    queue = [q];
    qi = 0;
    runSummary = [];
    roundKind = 'free';
  }
  currentQ = q;
  let selection = null,
    hinted = false,
    answered = false;
  const m = M(q.module);
  $('#main').innerHTML =
    head(
      '把理解，写进答案。',
      `${m.name} / ${E(q.tag)}`,
      `<a href="#train" class="text-button">返回题库 ${icon('arrow-up-right')}</a>`,
    ) +
    `<div class="exercise-layout"><section><article class="exercise-card"><div class="flex space-between"><div class="chips"><span class="pill">L${q.level} · ${['理解', '应用', '分析'][q.level - 1]}</span><span class="pill gray">${q.choices ? '单项选择' : '数值填空'}</span><span class="pill gray">${Math.max(1, qi + 1)} / ${queue.length || 1}</span></div><div class="flex" style="gap:6px"><button class="icon-button ${val('bookmarks', q.id, false) ? 'selected' : ''}" id="bookmark" title="收藏题目" aria-label="收藏题目">${icon('bookmark')}</button><button class="icon-button ${suspended(q.id) ? 'selected' : ''}" id="suspend" title="${suspended(q.id) ? '已暂停，点击恢复' : '标记疑似有误并移出复习'}" aria-label="暂停此题">${icon('flag')}</button></div></div><div class="progress"><b style="width:${queue.length ? ((qi + 1) / queue.length) * 100 : 100}%"></b></div><div class="question">${E(q.q)}</div>${q.code ? `<pre>${E(q.code)}</pre>` : ''}<div class="choices">${q.choices ? q.choices.map((c, i) => `<button class="choice" data-choice="${i}"><span>${String.fromCharCode(65 + i)}</span><div>${E(c)}</div></button>`).join('') : `<label>你的答案（只填数字）<input id="numeric-answer" type="number" step="any" class="blank-input" placeholder="输入计算结果"></label><small class="muted">${Number.isInteger(q.digits) ? `按要求保留 ${q.digits} 位小数即视为正确` : '数值答案'}（允许绝对误差 ≤ ${toleranceOf(q)}）；单位与题面一致。</small>`}</div>${studyHelp(q)}<div class="question-actions" id="answer-actions"><button id="reveal" class="text-button">直接看解析</button><button id="submit-answer" class="primary">检查答案 ${icon('arrow-right')}</button></div><div id="feedback-area" role="status"></div></article><div id="queue-actions" style="margin-top:18px"></div></section><aside><div class="panel"><div class="eyebrow">THINK LIKE A RESEARCHER</div><h3>先问自己三个问题</h3><p class="muted">1. 输入的单位与坐标是什么？<br>2. 结论依赖什么假设？<br>3. 如何验证答案，而不是猜答案？</p></div><div class="panel"><h3>我的思考</h3><textarea id="question-note" rows="6" placeholder="写下推理、出错原因或还不理解的地方…">${E(val('notes', q.id, ''))}</textarea><small class="muted">自动保存在本机，可在复习页找回。</small><button id="question-ai" class="text-button" style="margin-top:12px">${icon('sparkles')} 向助教请教</button></div></aside></div>`;
  document.querySelectorAll('[data-choice]').forEach(
    (b) =>
      (b.onclick = () => {
        if (answered) return;
        selection = +b.dataset.choice;
        document
          .querySelectorAll('[data-choice]')
          .forEach((x) => x.classList.toggle('selected', x === b));
      }),
  );
  $('#bookmark').onclick = () => {
    set('bookmarks', q.id, !val('bookmarks', q.id, false));
    $('#bookmark').classList.toggle('selected', val('bookmarks', q.id, false));
  };
  $('#suspend').onclick = () => {
    const on = !suspended(q.id);
    set('suspended', q.id, on);
    $('#suspend').classList.toggle('selected', on);
    $('#suspend').title = on ? '已暂停，点击恢复' : '标记疑似有误并移出复习';
    toast(on ? '已暂停此题：不再进入复习与今日计划' : '已恢复此题');
  };
  const { openTopic } = bindStudyHelp(q, () => {
    hinted = true;
  });
  function check(show) {
    if (answered) return;
    if (!show) {
      if (q.choices && selection === null) return toast('先选择一个答案');
      if (
        !q.choices &&
        ($('#numeric-answer').value.trim() === '' || !Number.isFinite(+$('#numeric-answer').value))
      )
        return toast('请填写有效数字');
    }
    answered = true;
    $('#toast').classList.remove('show');
    const value = q.choices ? selection : $('#numeric-answer').valueAsNumber;
    const delta = Math.abs(value - q.answer);
    const tolerance = toleranceOf(q);
    const roundoff =
      tolerance > 0 ? Number.EPSILON * Math.max(Math.abs(value), Math.abs(q.answer)) : 0;
    const correct = !show && (q.choices ? value === q.answer : delta <= tolerance + roundoff);
    record(q.id, correct, hinted, show);
    runSummary[qi] = { module: q.module, correct, independent: correct && !hinted && !show };
    $('.hint-levels').hidden = true;
    $('.help-state').hidden = true;
    $('#hint-area').textContent = '';
    $('#answer-actions').hidden = true;
    $('#submit-answer').disabled = true;
    document.querySelectorAll('[data-choice]').forEach((b) => {
      b.disabled = true;
      b.classList.toggle('correct', +b.dataset.choice === q.answer);
      b.classList.toggle('wrong', !show && +b.dataset.choice === selection && !correct);
    });
    if ($('#numeric-answer')) $('#numeric-answer').disabled = true;
    const outcome = show
      ? '已查看解析 · 未独立作答'
      : correct
        ? hinted
          ? '回答正确 · 使用过帮助'
          : '独立答对'
        : '本次未答对';
    const lessonObj = Number.isInteger(q.lesson) ? M(q.module).lessons[q.lesson] : null;
    const sectionObj =
      lessonObj && Number.isInteger(q.section) ? lessonObj.sections[q.section] : null;
    $('#feedback-area').innerHTML = `<div class="feedback ${correct ? '' : 'error'}">
      <strong>${outcome}</strong>
      ${!show ? `<p>你的答案：${answerLabel(q, value)}</p>` : ''}
      <p><b>正确答案：${answerLabel(q, q.answer, true)}</b></p>
      ${!q.choices && !show ? `<p>与参考值的绝对差：${Number(delta.toPrecision(8))}，允许误差 ≤ ${tolerance}。</p>` : ''}
      ${q.step ? `<h3>从哪里入手</h3><p>${E(q.step)}</p>` : ''}
      <h3>${q.choices ? '判断依据' : '计算过程'}</h3><p>${E(q.why)}</p>
      ${q.check ? `<h3>验算与辨析</h3><p>${E(q.check)}</p>` : ''}
      ${
        sectionObj
          ? `<button class="text-button" id="reread-section">${icon('book-open')} 重读第 ${q.section + 1} 节 · ${E(sectionObj.heading)}</button>`
          : ''
      }
    </div>`;
    $('#reread-section')?.addEventListener('click', () => openTopic(q.section));
    $('#feedback-area').scrollIntoView({ block: 'nearest' });
    $('#queue-actions').innerHTML =
      `<button class="primary" id="next-q">${qi < queue.length - 1 ? '下一题' : '查看本轮小结'} ${icon('arrow-right')}</button>`;
    $('#next-q').onclick = () => {
      if (qi < queue.length - 1) {
        qi++;
        location.hash = 'question/' + queue[qi].id;
      } else renderSummary();
    };
    icons();
  }
  $('#submit-answer').onclick = () => check(false);
  $('#reveal').onclick = () => check(true);
  $('#numeric-answer')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') check(false);
  });
  $('#question-ai').onclick = () =>
    showAI(
      `请先给提示，不要直接告诉我答案。\n题目：${q.q}\n${q.code || ''}\n我的思考：${$('#question-note').value}`,
    );
  noteBinding('#question-note', q.id);
}
function renderSummary() {
  const n = runSummary.length,
    good = runSummary.filter((x) => x.independent).length;
  disposed();
  disposed = () => {};
  $('#main').innerHTML =
    head('完成这一小步。', '把错误当成下一次练习的坐标。') +
    `<div class="panel" style="max-width:720px;padding:38px"><span class="pill green">本轮练习完成</span><h2 style="font-size:30px;margin:24px 0">${good} / ${n} 独立答对</h2><p class="muted">${roundKind === 'challenge' ? (good / n >= 0.8 ? '本轮挑战通过。' : '尚未达到 80%，建议回看知识后再试。') : '使用帮助或直接查看解析不计入独立答对。'}</p>${
      roundKind === 'diagnose'
        ? `<div class="help-note">每个模块只抽一道题，结果仅用于选择起点。${
            good === n
              ? '可以从 Python 实操或三 IMU 实验开始。'
              : '建议先学：' +
                runSummary
                  .filter((x) => !x.independent)
                  .slice(0, 2)
                  .map((x) => `<a href="#lesson/${x.module}/0">${M(x.module).name}</a>`)
                  .join('、')
          }</div>`
        : ''
    }<p>答错的题已进入复习清单。独立答对后，按 1、3、7、14、30 天安排复习。</p><div class="flex"><a class="primary" href="#review">复盘错题</a><a class="secondary" href="#home">回工作台</a></div></div>`;
  icons();
}
const labNames = ['空间旋转与正运动学', 'IMU 误差与末端偏差', '轨迹滤波与延迟'];
function renderLabs(n = 0) {
  n = +n || 0;
  const names = labNames;
  n = Math.trunc(Math.max(0, Math.min(2, n)));
  $('#main').innerHTML =
    head('交互实验室', '先预测结果，再改变参数。让抽象概念变得可以观察。') +
    `<div class="tabs">${names.map((s, i) => `<button data-lab="${i}" class="${i === n ? 'active' : ''}">${i + 1}. ${s}${val('labs', i, false) ? ' · 已完成' : ''}</button>`).join('')}</div><div id="lab-root"></div><div class="help-note">这里使用简化模型，不代表组内系统的真实精度。完成挑战后会记录进度；模型假设也应写入实验报告。</div>`;
  document
    .querySelectorAll('[data-lab]')
    .forEach((b) => (b.onclick = () => (location.hash = 'labs/' + b.dataset.lab)));
  disposed = mountLab(
    $('#lab-root'),
    n,
    () => {
      set('labs', n, true);
      toast('实验挑战已完成，记录已保存');
    },
    {
      log: val('lablogs', `lab-${n}`, []),
      onLog: (rows) => set('lablogs', `lab-${n}`, rows),
    },
  );
}
let pyWorker = null,
  pyCurrent = null,
  pyRunSeq = 0;

function resetPyWorker() {
  pyCurrent = null;
  if (pyWorker) {
    pyWorker.terminate();
    pyWorker = null;
  }
}

function ensurePyWorker() {
  if (pyWorker) return pyWorker;
  const worker = new Worker('/worker.js');
  worker.onmessage = ({ data }) => {
    const run = pyCurrent;
    if (!run || data.id !== run.id) return;
    if (data.ready) return run.ready();
    if (data.error) return run.finish('解释器出错：' + data.error, null, true);
    const r = data.result;
    run.finish(r.error || r.output || '运行完成，无打印输出。', r);
  };
  worker.onerror = (e) => {
    const run = pyCurrent;
    if (run) run.finish('解释器出错：' + (e.message || '未知错误'), null, true);
    else resetPyWorker();
  };
  pyWorker = worker;
  return worker;
}

function runPython(source, tests, output, onFinish) {
  const fresh = !pyWorker;
  const worker = ensurePyWorker();
  const id = ++pyRunSeq;
  const RUN_TIMEOUT = '运行超过 10 秒，已中止。请检查循环条件与数据规模。';
  const run = { id, done: false };
  let timer = null;
  const arm = (ms, message) => {
    clearTimeout(timer);
    timer = setTimeout(() => run.finish(message, null, true), ms);
  };
  run.ready = () => {
    output.textContent = '正在运行…';
    arm(10000, RUN_TIMEOUT);
  };
  run.finish = (message, result, killed = false) => {
    if (run.done) return;
    run.done = true;
    clearTimeout(timer);
    if (pyCurrent === run) pyCurrent = null;
    if (killed) resetPyWorker();
    output.textContent = message;
    onFinish(result);
  };
  pyCurrent = run;
  output.textContent = fresh ? '正在加载本地 Python 和 NumPy…（仅首次需要，约几秒）' : '正在运行…';
  if (fresh) arm(60000, '初始化超过 60 秒，请检查 runtime 目录是否完整。');
  else arm(10000, RUN_TIMEOUT);
  worker.postMessage({ id, source, tests });
  return () => run.finish('运行已停止；编辑内容保留。', null, true);
}
function diagnoseRecord(item) {
  const rec = state.diagnosis?.[item.id]?.value;
  return rec && typeof rec === 'object' ? rec : null;
}
function renderDiagnose(id) {
  const items = diagnosis || [];
  if (!id) {
    $('#main').innerHTML =
      head(
        '数据诊断',
        '一段现象加一小张数据表：先判断误差最可能来自哪里、第一步该验证什么，再看解析。',
      ) +
      `<div class="help-note">这里训练的是排查顺序。每题两步：选出最可能的原因，再选出第一步验证动作。答完可以原地重做，记录只进本页，不进入题库的间隔复习。</div>` +
      (items.length
        ? items
            .map((d) => {
              const rec = diagnoseRecord(d);
              const m = M(d.module);
              return `<div class="list-row"><div class="module-icon" style="--mc:${m?.color || '#497dec'}">${icon(m?.icon || 'activity')}</div><div class="row-title"><h3>${E(d.title)}</h3><p>${E(m?.name || d.module)} · ${E(d.tag)}</p></div><span class="badge-status ${rec?.ok ? 'pass' : ''}">${rec ? (rec.ok ? '已判断正确' : '已作答') : '未练习'}</span><button class="text-button" data-diag="${E(d.id)}">${rec ? '再看一次' : '开始判断'} ${icon('arrow-right')}</button></div>`;
            })
            .join('')
        : empty('还没有诊断题', '请检查 diagnosis.json 是否在程序目录中。'));
    document
      .querySelectorAll('[data-diag]')
      .forEach((b) => (b.onclick = () => (location.hash = 'diagnose/' + b.dataset.diag)));
    icons();
    return;
  }
  const item = items.find((x) => x.id === id) || items[0];
  if (!item) {
    $('#main').innerHTML = empty('没有这道诊断题', '返回数据诊断列表。');
    return;
  }
  const m = M(item.module);
  const lessonObj = m?.lessons?.[item.lesson];
  const sectionObj = lessonObj?.sections?.[item.section];
  const rec = diagnoseRecord(item);
  let cause = null,
    check = null;
  const table = item.data
    ? `<div class="table-wrap"><table>${item.data.caption ? `<caption class="muted" style="text-align:left;padding:6px 0;font-size:12px">${E(item.data.caption)}</caption>` : ''}<thead><tr>${item.data.head.map((h) => `<th scope="col">${E(h)}</th>`).join('')}</tr></thead><tbody>${item.data.rows.map((r) => `<tr>${r.map((c) => `<td>${E(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
    : '';
  const option = (kind, text, i) =>
    `<button type="button" class="choice" data-${kind}="${i}"><span>${String.fromCharCode(65 + i)}</span><div>${E(text)}</div></button>`;
  $('#main').innerHTML =
    head(
      '数据诊断',
      `${m?.name || ''} · ${E(item.tag)}`,
      `<a href="#diagnose" class="text-button">返回诊断列表 ${icon('arrow-up-right')}</a>`,
    ) +
    `<article class="panel" style="max-width:880px"><h2>${E(item.title)}</h2><p class="lead" style="white-space:pre-wrap">${E(item.scenario)}</p>${table}
    <h3>第 1 步 · 最可能的原因</h3><div class="choices">${item.causeOptions.map((t, i) => option('cause', t, i)).join('')}</div>
    <h3>第 2 步 · 第一步验证动作</h3><div class="choices">${item.checkOptions.map((t, i) => option('check', t, i)).join('')}</div>
    ${rec ? `<p class="muted">上次记录：原因 ${String.fromCharCode(65 + rec.cause)}、验证 ${String.fromCharCode(65 + rec.check)}，${rec.ok ? '判断正确' : '判断有误'}。可以原地重做。</p>` : ''}
    <div class="question-actions"><button id="diag-submit" class="primary">验证我的判断 ${icon('arrow-right')}</button></div><div id="diag-feedback" role="status"></div></article>`;
  const marks = (kind, sel) =>
    document.querySelectorAll(`[data-${kind}]`).forEach((b) => {
      b.disabled = true;
      const i = +b.dataset[kind];
      b.classList.toggle('correct', i === item[kind] && sel !== null);
      b.classList.toggle('wrong', i === sel && sel !== item[kind]);
    });
  document.querySelectorAll('[data-cause]').forEach(
    (b) =>
      (b.onclick = () => {
        cause = +b.dataset.cause;
        document.querySelectorAll('[data-cause]').forEach((x) => x.classList.toggle('selected', x === b));
      }),
  );
  document.querySelectorAll('[data-check]').forEach(
    (b) =>
      (b.onclick = () => {
        check = +b.dataset.check;
        document.querySelectorAll('[data-check]').forEach((x) => x.classList.toggle('selected', x === b));
      }),
  );
  $('#diag-submit').onclick = () => {
    if (cause === null || check === null) return toast('请先选出最可能的原因和第一步验证动作');
    const causeOk = cause === item.cause;
    const checkOk = check === item.check;
    const ok = causeOk && checkOk;
    set('diagnosis', item.id, { cause, check, ok });
    $('#diag-submit').disabled = true;
    marks('cause', cause);
    marks('check', check);
    const verdict = ok
      ? '判断正确'
      : causeOk
        ? '原因判断正确，但第一步验证动作还需要再想'
        : checkOk
          ? '验证动作选对了，但原因判断还需要再想'
          : '两个判断都需要重新推敲';
    $('#diag-feedback').innerHTML = `<div class="feedback ${ok ? '' : 'error'}">
      <strong>${verdict}</strong>
      <p><b>最可能的原因：</b>${String.fromCharCode(65 + item.cause)} · ${E(item.causeOptions[item.cause])}</p>
      <p><b>第一步验证：</b>${String.fromCharCode(65 + item.check)} · ${E(item.checkOptions[item.check])}</p>
      <h3>判断依据</h3><p>${E(item.why)}</p>
      ${
        lessonObj
          ? `<p class="muted">可重读：${E(m.name)} · 第 ${item.lesson + 1} 节《${E(lessonObj.title)}》${sectionObj ? `，第 ${item.section + 1} 小节《${E(sectionObj.heading)}》` : ''}。<a href="#lesson/${item.module}/${item.lesson}" class="text-button">打开课程 ${icon('arrow-up-right')}</a></p>`
          : ''
      }
    </div>`;
    $('#diag-feedback').scrollIntoView({ block: 'nearest' });
    icons();
  };
}

function renderCode(id) {
  const c = coding.find((x) => x.id === id) || coding[0];
  activeSource = c.id;
  let shown = false,
    hinted = false;
  $('#main').innerHTML =
    head(
      'Python 实操台',
      '浏览器内运行 Python + NumPy，无需安装开发环境。',
      `<span class="pill green">${icon('shield-check')} WebAssembly · 离线沙箱</span>`,
    ) +
    `<div class="toolbar"><select id="code-select" aria-label="选择编程挑战">${coding.map((x, i) => `<option value="${x.id}" ${c.id === x.id ? 'selected' : ''}>${String(i + 1).padStart(2, '0')}${x.kind === 'debug' ? ' [改错]' : ''} · ${E(x.title)}${mastered(x) ? ' · 已通过' : ''}</option>`).join('')}</select><span class="muted">${coding.length} 个挑战 · 标准库 / NumPy 可用</span></div><div class="code-layout"><div class="panel"><div class="eyebrow">PRACTICE / ${c.id}</div><h2>${E(c.title)}${c.kind === 'debug' ? ' <span class="pill">AI 改错</span>' : ''}</h2><p style="white-space:pre-wrap;font-size:13px;line-height:1.95">${E(c.q)}</p>${c.kind === 'debug' ? `<div class="help-note">编辑区里是 AI 生成的实现，含 1 处错误。把它改到 5 组测试全部通过；提交前不要展开解析。</div>` : ''}${studyHelp(c)}<details id="solution-details"><summary>${c.kind === 'debug' ? '参考实现与解析（先改完再看）' : '参考实现与解析（先自己尝试）'}</summary><h3>解题思路</h3><p>${E(c.step)}</p><pre class="codeblock">${E(c.solution)}</pre><h3>为什么这样写</h3><p>${E(c.why)}</p><h3>手算验证</h3><p>${E(c.check)}</p></details><p class="muted">先按“运行代码”调试，再“提交测试”。测试结果只是样例验证，不等于一般性证明。</p></div><section><div class="panel code-panel"><div class="code-header"><span>main.py</span><span>Python 3.12 · NumPy 2.0 · UTF-8</span></div><textarea id="editor" class="editor" spellcheck="false" aria-label="Python 代码编辑器">${E(val('code', c.id, c.starter))}</textarea><div class="code-footer"><button class="text-button" id="reset-code">恢复初始代码</button><div class="flex"><button class="secondary" id="run-code">运行代码</button><button class="primary" id="test-code">提交测试 ${icon('play')}</button></div></div></div><div class="panel"><div class="section-head"><h3 style="margin:0">运行结果</h3><button class="text-button" id="stop-code" disabled>停止运行</button></div><div class="output" id="output" role="status">解释器在第一次运行时从本地加载。\n输入 print(...) 可以查看中间变量。</div><div id="test-results"></div></div></section></div>`;
  $('#code-select').onchange = (e) => (location.hash = 'code/' + e.target.value);
  bindStudyHelp(c, () => {
    hinted = true;
  });
  $('#solution-details').ontoggle = (e) => {
    if (e.target.open) shown = true;
  };
  let editTimer;
  $('#editor').oninput = () => {
    clearTimeout(editTimer);
    editTimer = setTimeout(() => set('code', c.id, $('#editor').value), 600);
  };
  $('#editor').onkeydown = (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const el = e.target,
        s = el.selectionStart,
        t = el.selectionEnd;
      el.setRangeText('    ', s, t, 'end');
      el.dispatchEvent(new Event('input'));
    }
  };
  $('#reset-code').onclick = () => {
    if (confirm('恢复初始代码？当前编辑内容将被替换。')) {
      $('#editor').value = c.starter;
      set('code', c.id, c.starter);
    }
  };
  let stopCode;
  disposed = () => {
    clearTimeout(editTimer);
    const el = $('#editor');
    if (el && el.value !== val('code', c.id, c.starter)) set('code', c.id, el.value);
    stopCode?.();
  };
  function run(test) {
    const source = $('#editor').value;
    const usedHint = hinted,
      viewedSolution = shown || $('#solution-details').open;
    set('code', c.id, source);
    $('#test-results').textContent = '';
    $('#run-code').disabled = $('#test-code').disabled = true;
    $('#stop-code').disabled = false;
    stopCode = runPython(source, test ? c.tests : [], $('#output'), (r) => {
      stopCode = null;
      $('#run-code').disabled = $('#test-code').disabled = false;
      $('#stop-code').disabled = true;
      if (test && r) {
        $('#test-results').innerHTML = r.results
          .map(
            (r, i) =>
              `<div class="testrow ${r.ok ? 'good' : 'bad'}">${r.ok ? '通过' : '未通过'} · 样例 ${i + 1}<br><span class="muted">实际 ${E(r.actual)} · 预期 ${E(r.expected)}</span></div>`,
          )
          .join('');
        const ok = !r.error && r.results.length === c.tests.length && r.results.every((r) => r.ok);
        record(c.id, ok, usedHint, viewedSolution);
        if (ok)
          toast(
            viewedSolution || usedHint
              ? '样例通过；使用过帮助，建议下次独立重做'
              : '所有测试通过，已记录',
          );
      }
    });
    $('#stop-code').onclick = stopCode;
  }
  $('#run-code').onclick = () => run(false);
  $('#test-code').onclick = () => run(true);
}
function downloadText(text, name, type = 'text/plain') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function projectReport(n) {
  const p = projects[n];
  const checked = val('rubric', `project-${n}`, []);
  const lines = [
    `# ${p.title}`,
    '',
    `> ${p.goal}`,
    '',
    `- 类型：${p.type}`,
    `- 建议时间：${p.time}`,
    `- 交付物：${p.deliverable || ''}`,
    '',
    '## 报告',
    '',
  ];
  (p.template || []).forEach((f, i) => {
    const text = val('notes', `project-${n}-${i}`, '').trim();
    lines.push(`### ${f.label}`, '', text || '（未填写）', '');
  });
  if ((p.rubric || []).length) {
    lines.push('## 自检清单', '');
    p.rubric.forEach((item, i) => lines.push(`- [${checked.includes(i) ? 'x' : ' '}] ${item}`));
    lines.push('');
  }
  return lines.join('\n');
}
function renderProjects(n) {
  if (n === undefined) {
    $('#main').innerHTML =
      head('综合实践项目', '把分散的技能连接起来。每个项目都留下可检查的研究产物。') +
      `<div class="project-grid">${projects.map((p, i) => `<article class="project-card"><div class="flex space-between"><span class="pill">${p.type}</span>${icon(p.icon)}</div><h3>${p.title}</h3><p>${p.goal}</p><div class="progress"><b style="width:${(val('projects', i, []).length / p.steps.length) * 100}%"></b></div><div class="module-foot"><span>${p.time} · ${val('projects', i, []).length}/${p.steps.length} 步</span><a href="#projects/${i}">打开项目 ${icon('arrow-right')}</a></div></article>`).join('')}</div><div class="help-note">项目步骤由你自行确认，进度不代表专家评审通过。完成后对照自检清单和交付物检查，必要时请导师或同学审阅。</div>` +
      `<div class="panel" style="margin-top:22px"><h3>外部任务交接单 · 8 周路线</h3><p class="muted">工具负责把概念、约定和排查顺序练熟；下面这些必须在工具外真实动手。每周列出：工具内做什么、工具外做什么、三个验收问题。</p>${roadmap.map((w) => `<details class="outline"><summary>第 ${w.week} 周 · ${E(w.title)}</summary><div class="roadmap-week"><p><b>工具内</b>：${E(w.inside)}</p><p><b>工具外</b>：${E(w.outside)}</p><ul>${w.check.map((c) => `<li>${E(c)}</li>`).join('')}</ul></div></details>`).join('')}</div>`;
    return;
  }
  n = +n;
  const p = projects[n] || projects[0];
  const template = p.template || [];
  const rubric = p.rubric || [];
  const rubricChecked = val('rubric', `project-${n}`, []);
  $('#main').innerHTML =
    head(p.title, p.goal, `<span class="pill">${p.time}</span>`) +
    `<div class="exercise-layout"><div>${p.steps.map((s, i) => `<label class="checkstep"><input type="checkbox" data-step="${i}" ${val('projects', n, []).includes(i) ? 'checked' : ''}><span><b>步骤 ${i + 1}</b><br>${s}</span></label>`).join('')}<div class="panel"><h3>交付物模板</h3><p class="muted">照着字段填：先写假设与口径，再写结果。交互实验“记录当前读数”导出的 CSV 可以直接贴到结果一栏。</p>${template.map((f, i) => `<label class="report-field"><b>${E(f.label)}</b><small class="muted">${E(f.hint || '')}</small><textarea id="report-${i}" rows="3">${E(val('notes', `project-${n}-${i}`, ''))}</textarea></label>`).join('')}<div class="flex space-between"><small class="muted">停止输入后自动保存，包含在整库备份中</small><button class="text-button" id="export-report">${icon('download')} 导出 Markdown</button></div></div><div class="panel"><h3>自检清单</h3><p class="muted">提交或请人审阅前逐条自查；勾选只保存在本机，不作为评分。</p>${rubric.map((r, i) => `<label class="checkstep"><input type="checkbox" data-rubric="${i}" ${rubricChecked.includes(i) ? 'checked' : ''}><span>${E(r)}</span></label>`).join('')}</div></div><aside><div class="panel"><h3>交付物</h3><p class="muted">${p.deliverable}</p><a class="text-button" href="#code">打开 Python 实操台 ${icon('arrow-up-right')}</a><br><a class="text-button" href="#labs">打开交互实验 ${icon('arrow-up-right')}</a></div><div class="panel principle"><h3>你能解释结果吗？</h3><p>结论来自数据还是直觉？如果结果不同，什么原因最值得排查？</p></div></aside></div>`;
  document.querySelectorAll('[data-step]').forEach(
    (el) =>
      (el.onchange = () => {
        const checks = [...document.querySelectorAll('[data-step]:checked')].map(
          (x) => +x.dataset.step,
        );
        set('projects', n, checks);
      }),
  );
  document.querySelectorAll('[data-rubric]').forEach(
    (el) =>
      (el.onchange = () => {
        const checks = [...document.querySelectorAll('[data-rubric]:checked')].map(
          (x) => +x.dataset.rubric,
        );
        set('rubric', `project-${n}`, checks);
      }),
  );
  template.forEach((_, i) => noteBinding(`#report-${i}`, `project-${n}-${i}`));
  $('#export-report').onclick = () => {
    downloadText(projectReport(n), `ArmLab-项目-${n + 1}.md`, 'text/markdown');
    toast('已导出 Markdown 报告');
  };
}
function renderReview(mode = 'due') {
  const lists = {
    due: questions.filter(due),
    wrong: questions.filter((q) => latest(q.id) && !mastered(q) && !suspended(q.id)),
    star: questions.filter((q) => val('bookmarks', q.id, false)),
  };
  $('#main').innerHTML =
    head(
      '复习与笔记',
      '不是从头再学，而是再次解释曾经没弄懂的地方。',
      mode === 'notes' || mode === 'cards'
        ? ''
        : `<button class="primary" id="review-start">开始复习 ${icon('rotate-ccw')}</button>`,
    ) +
    `<div class="tabs">${[
      ['due', '到期复习'],
      ['wrong', '待巩固'],
      ['star', '收藏'],
      ['cards', '思考卡片'],
      ['notes', '笔记'],
    ]
      .map(
        ([id, t]) =>
          `<button data-review="${id}" class="${mode === id ? 'active' : ''}">${t}</button>`,
      )
      .join('')}</div>`;
  if (mode === 'notes') {
    const notes = Object.entries(state.notes).filter(([k, v]) => v.value?.trim());
    $('#main').innerHTML += notes.length
      ? notes
          .map(([id, v]) => {
            const q = questions.find((q) => q.id === id);
            const title = q
              ? `${M(q.module).name} · ${q.tag}`
              : id.startsWith('project-')
                ? projects[+id.split('-')[1]]?.title || '项目报告'
                : id.startsWith('ask-')
                  ? `${M(id.split('-')[1])?.name || '课程'} · 思考题预测`
                  : modules.find((m) => id.includes(m.id))?.name || '学习笔记';
            const href = q
              ? `question/${id}`
              : id.startsWith('project-')
                ? `projects/${id.split('-')[1]}`
                : `lesson/${id.split('-')[1]}/${id.split('-')[2]}`;
            return `<div class="panel"><div class="flex space-between"><h3>${E(title)}</h3><a href="#${href}" class="text-button">继续编辑</a></div><p style="white-space:pre-wrap;font-size:13px">${E(v.value)}</p><small class="muted">${fmt(v.ts)}</small></div>`;
          })
          .join('')
      : empty('还没有笔记', '在课程、练习题或项目中写下你的理解。');
  } else if (mode === 'cards') {
    $('#main').innerHTML += `<div class="help-note">合上解析，先在心里或纸上回答，再翻转自评。选“想起来了”按 1、3、7、14、30 天安排下次复习；选“还没想起来”的卡片 10 分钟后会再次到期。卡片来自 27 处“停下来想一想”与 24 节课末自测，共 ${cardsData.length} 张。</div><div id="card-area"></div>`;
    const area = $('#card-area');
    let queue = dueCards(cardsData, state.cards, Date.now()).slice(0, 20);
    let idx = 0,
      flipped = false,
      doneCount = 0;
    function showCard() {
      if (idx >= queue.length) {
        const remain = dueCards(cardsData, state.cards, Date.now()).length;
        area.innerHTML = `<div class="panel"><h3>${doneCount ? '本轮卡片复习完成' : '思考卡片'}</h3><p class="muted">${doneCount ? `共核对 ${doneCount} 张。` : ''}${remain ? `还有 ${remain} 张到期卡片待复习。` : '当前没有到期的卡片，读课时的“停下来想一想”和课末自测会在这里再次出现。'}</p><div class="flex">${remain ? '<button class="primary" id="card-more">再抽一轮</button>' : ''}<a class="secondary" href="#review">回到题目复习</a></div></div>`;
        const more = $('#card-more');
        if (more)
          more.onclick = () => {
            queue = dueCards(cardsData, state.cards, Date.now()).slice(0, 20);
            idx = 0;
            flipped = false;
            doneCount = 0;
            showCard();
          };
        return;
      }
      const card = queue[idx];
      area.innerHTML = `<div class="panel card-review"><span class="pill gray">${card.kind === 'ask' ? '停下来想一想' : '课末自测'} · ${idx + 1} / ${queue.length}</span><h3 style="margin-top:14px">${E(card.front)}</h3><p class="muted">${E(card.source)}</p>${
        flipped
          ? `<div class="feedback"><p><b>参考思路：</b>${E(card.back)}</p></div><div class="flex"><button class="secondary" id="card-no">还没想起来</button><button class="primary" id="card-yes">想起来了 ${icon('arrow-right')}</button></div>`
          : `<p class="muted">先在纸上或心里完整答一遍，再翻转核对。</p><button class="primary" id="card-flip">翻转看参考</button>`
      }</div>`;
      icons();
      if (!flipped) {
        $('#card-flip').onclick = () => {
          flipped = true;
          showCard();
        };
      } else {
        const grade = (known) => {
          set('cards', card.id, gradeCard(state.cards?.[card.id]?.value, known));
          doneCount++;
          idx++;
          flipped = false;
          showCard();
        };
        $('#card-no').onclick = () => grade(false);
        $('#card-yes').onclick = () => grade(true);
      }
    }
    showCard();
  } else {
    const qs = lists[mode] || [];
    $('#main').innerHTML += qs.length
      ? qs
          .map(
            (q) =>
              `<div class="list-row"><div class="row-title"><h3>${E(q.q)}</h3><p>${M(q.module).name} · ${E(q.tag)} · ${latest(q.id) ? '上次练习 ' + fmt(latest(q.id).time) : '尚未练习'}</p></div><button class="text-button" data-q="${E(q.id)}">重做 ${icon('arrow-right')}</button></div>`,
          )
          .join('')
      : empty(
          '这里暂时很安静',
          mode === 'due'
            ? '没有到期的复习题。你可以继续学习，或查看待巩固练习。'
            : '练习后，你的记录会出现在这里。',
        );
    $('#review-start').onclick = () => start(qs.slice(0, 10));
    document
      .querySelectorAll('[data-q]')
      .forEach((b) => (b.onclick = () => start([questions.find((q) => q.id === b.dataset.q)])));
  }
  document
    .querySelectorAll('[data-review]')
    .forEach((b) => (b.onclick = () => (location.hash = 'review/' + b.dataset.review)));
}
function renderStats() {
  const p = modules.map(moduleProgress),
    ratios = p.map((x) => (x.n ? x.done / x.n : 0)),
    recallDone = modules.reduce((sum, m) => {
      const full = m.lessons.filter((_, i) => {
        const marks = val('recall', lessonKey(m.id, i), []);
        return Array.isArray(marks) && marks.length === 3;
      });
      return sum + full.length;
    }, 0),
    tags = tagSummary(questions, state.attempts, Date.now(), suspended),
    weak = weakestTags(tags, 5),
    practicedTags = tags
      .filter((t) => t.practiced > 0)
      .sort((a, b) => a.rate - b.rate || b.practiced - a.practiced || a.tag.localeCompare(b.tag, 'zh-Hans-CN'));
  function poly(r) {
    return ratios
      .map((_, i) => {
        const a = (i * Math.PI) / 4 - Math.PI / 2;
        const l = typeof r === 'number' ? r : r[i];
        return `${170 + Math.cos(a) * 95 * l},${145 + Math.sin(a) * 95 * l}`;
      })
      .join(' ');
  }
  $('#main').innerHTML =
    head('看见自己的进步', '用记录定位薄弱点，而不是用分数定义自己。') +
    `<div class="stats-two"><div class="panel"><h3>基础能力覆盖</h3><svg viewBox="0 0 340 295" class="radar" aria-label="八模块独立答对比例雷达图">${[0.25, 0.5, 0.75, 1].map((r) => `<polygon points="${poly(r)}" fill="none" stroke="#e2e8f3"/>`).join('')}${ratios
      .map((_, i) => {
        const a = (i * Math.PI) / 4 - Math.PI / 2;
        return `<line x1="170" y1="145" x2="${170 + Math.cos(a) * 95}" y2="${145 + Math.sin(a) * 95}" stroke="#e7edf6"/><text x="${170 + Math.cos(a) * 125}" y="${149 + Math.sin(a) * 117}" fill="#8a98ac" text-anchor="middle" font-size="10">${modules[i].name.slice(0, 4)}</text>`;
      })
      .join(
        '',
      )}<polygon points="${poly(ratios)}" fill="#275ee81b" stroke="#497dec" stroke-width="2"/></svg><p class="muted">这里只统计题库中的独立答对比例，不等于科研能力认证。另有 ${recallDone} / 24 节完成了“可复述”自评（勾满 3 条），单独记录。</p></div><div class="panel"><h3>按模块复盘</h3>${modules.map((m, i) => `<div class="barrow"><span>${m.name}</span><div class="progress"><b style="width:${ratios[i] * 100}%;background:${m.color}"></b></div><b>${p[i].done}/${p[i].n}</b></div>`).join('')}<div class="help-note">累计 ${state.attempts.length} 次尝试，${state.attempts.filter((a) => a.correct).length} 次答对（含提示后答对）。</div></div></div><div class="panel"><h3>最近 30 次练习</h3><div class="history"><table><thead><tr><th>时间</th><th>练习</th><th>结果</th><th>帮助</th></tr></thead><tbody>${
      state.attempts
        .slice(-30)
        .reverse()
        .map(
          (a) =>
            `<tr><td>${fmt(a.time)}</td><td>${E(questions.find((q) => q.id === a.qid)?.tag || coding.find((q) => q.id === a.qid)?.title || a.qid)}</td><td>${a.correct ? '答对' : '待巩固'}</td><td>${a.revealed ? '查看解析' : a.hinted ? '使用帮助' : '独立尝试'}</td></tr>`,
        )
        .join('') || '<tr><td colspan="4">完成练习后会显示记录。</td></tr>'
    }</tbody></table></div></div><div class="panel" style="margin-top:22px"><h3>知识点薄弱点</h3><p class="muted">按题目标签聚合你的作答记录，帮助决定下一节该重读什么。独立答对指最近一次未用提示、未看解析答对。</p>${
      weak.length
        ? `<div class="help-note">最该重读的 ${weak.length} 个知识点：${weak.map((t) => `<span class="pill" style="margin:2px 4px 2px 0">${E(t.tag)} · 独立 ${t.mastered}/${t.practiced}</span>`).join('')}</div>`
        : '<p class="muted">练习后，这里会列出独立答对率最低的知识点。</p>'
    }<div class="history"><table><thead><tr><th>知识点标签</th><th>题数</th><th>已练</th><th>独立答对</th><th>用过帮助</th><th>近 7 天练习</th></tr></thead><tbody>${
      practicedTags
        .map(
          (t) =>
            `<tr><td>${E(t.tag)}</td><td>${t.total}</td><td>${t.practiced}</td><td>${t.mastered}</td><td>${t.helped}</td><td>${t.recent}</td></tr>`,
        )
        .join('') || '<tr><td colspan="6">还没有练习记录。</td></tr>'
    }</tbody></table></div></div>`;
}
function download(data, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
  );
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function renderSettings() {
  $('#main').innerHTML =
    head('你的训练室，由你掌控。', '不需要注册。数据保存在工具目录下，跨设备使用可手动合并备份。') +
    `<div class="settings-grid"><div class="panel"><h3>学习节奏</h3><p class="muted">建议每天 30–60 分钟。不要为了进度跳过推理。</p><label>每日建议学习时间<select id="minutes">${[30, 45, 60].map((n) => `<option value="${n}" ${val('settings', 'minutes', 45) === n ? 'selected' : ''}>${n} 分钟</option>`).join('')}</select></label><p class="muted">顶部专注计时器为 25 分钟，可开始、暂停。计时不用于评判能力。</p></div><div class="panel"><h3>备份与换电脑</h3><p class="muted">导出练习、代码、笔记与项目进度。另一台设备导入后按记录 ID 去重、按更新时间合并笔记；不是实时云同步。</p><div class="flex"><button class="primary" id="export">${icon('download')} 导出进度</button><button class="secondary" id="import">导入并合并</button></div><input class="file-input" id="import-file" type="file" accept=".json"><small class="muted">备份含个人笔记，请妥善保管；不包含 API 密钥或自定义题库。</small></div><div class="panel"><h3>扩展你自己的题库</h3><p class="muted">8 个模块、三级难度。JSON 支持选择题与数值题，完整提示和解析；导入时校验格式及重复 ID。</p><div class="flex"><button class="secondary" id="template">下载题目模板</button><button class="primary" id="import-questions">导入题目</button></div><input class="file-input" id="question-file" type="file" accept=".json"><p class="muted" style="margin-top:12px">题库可按 JSON 文件维护；自定义题库另存于 .local/custom.json，换电脑时单独复制。</p></div><div class="panel"><h3>可选 AI 助教</h3><p class="muted">核心功能全部离线。需要时手动填写自己的 OpenAI 兼容 API，逐次确认发送学习问题。不自动上传练习或笔记。</p><button id="settings-ai" class="secondary">${icon('sparkles')} 打开助教配置</button><p class="muted" style="margin-top:12px">密钥只留在当前页面内存；刷新后清除。API 费用由服务商计费，本工具不提供模型额度。</p></div></div><div class="panel" style="margin-top:22px"><h3>设计参考与使用边界</h3><p class="muted">采用模块化知识路线、短练习、即时测试、间隔复习和实践项目。以下社区意见仅为个例，不作为“公认最佳”的证明。</p><ul class="source-list"><li><a href="https://exercism.org/blog/whats-new-in-v3-with-angelika" target="_blank" rel="noreferrer">Exercism：概念与分步练习</a> · <a href="https://news.ycombinator.com/item?id=41464593" target="_blank" rel="noreferrer">社区讨论</a>。借鉴及时反馈，避免等待人工批阅。</li><li><a href="https://docs.ankiweb.net/studying.html" target="_blank" rel="noreferrer">Anki：主动回忆与间隔复习</a> · <a href="https://www.reddit.com/r/languagelearning/comments/x936dv/getting_bored_with_anki_advice/" target="_blank" rel="noreferrer">关于重复枯燥的讨论</a>。本工具采用透明的简化复习日程，不宣称使用 FSRS。</li><li><a href="https://modernrobotics.northwestern.edu/nu-gm-book-resource/" target="_blank" rel="noreferrer">Modern Robotics</a>：空间几何与运动学知识入口。</li><li><a href="https://github.com/dlaidig/broad" target="_blank" rel="noreferrer">BROAD</a> / <a href="https://github.com/dlaidig/vqf" target="_blank" rel="noreferrer">VQF</a>：后续真实 IMU 数据实验。</li><li><a href="https://huggingface.co/docs/lerobot/il_robots" target="_blank" rel="noreferrer">LeRobot</a>：后续示教采集与模仿学习。</li></ul><p class="muted">题目为本项目自编训练材料，已做结构与部分数值校验，非同行评审题库。图形实验使用简化模型；此工具不控制真实机器人。编程使用 Pyodide 和 NumPy 离线运行时，图标来自 Lucide；许可证位于 runtime 目录。Python 标准库本地服务 + SQLite + 无框架前端，不依赖云数据库。</p></div>`;
  $('#minutes').onchange = (e) => set('settings', 'minutes', +e.target.value);
  $('#export').onclick = () =>
    download({ app: 'ArmLab', version: 1, state }, 'ArmLab-progress-' + today() + '.json');
  $('#import').onclick = () => $('#import-file').click();
  $('#import-file').onchange = async (e) => {
    try {
      const f = e.target.files[0];
      if (!f) return;
      if (f.size > 12000000) throw Error('文件超过 12 MB');
      const d = JSON.parse(await f.text());
      if (d.app !== 'ArmLab' || d.version !== 1) throw Error('不是受支持的 ArmLab 备份');
      if (!confirm('按更新时间合并此备份？相同笔记会保留较新版本。建议先导出当前进度。')) return;
      await saving.catch(() => {});
      const out = await api('save', { state: d.state });
      state = out.state;
      toast('备份已合并，不重复累计历史记录');
      route();
    } catch (err) {
      toast(err.message);
    }
    e.target.value = '';
  };
  $('#template').onclick = () =>
    download(
      [
        {
          id: 'custom-math001',
          module: 'math',
          level: 1,
          tag: '向量范数',
          q: '向量 (3,4) 的欧氏范数是多少？',
          answer: 5,
          tol: 0.0001,
          lesson: 0,
          cue: '把向量画成平面上的一支箭头。',
          hint: '两根垂直坐标轴上的分量对应直角边。',
          step: '将 3 和 4 分别平方，求和后开平方。',
          why: '勾股定理给出长度 √(3²+4²)=√25=5。',
          check: '3+4=7 是沿两条直角边的路程，不是斜边长。',
        },
      ],
      'ArmLab-question-template.json',
    );
  $('#import-questions').onclick = () => $('#question-file').click();
  $('#question-file').onchange = async (e) => {
    try {
      const f = e.target.files[0];
      if (!f) return;
      if (f.size > 2000000) throw Error('题库文件不能超过 2 MB');
      const q = JSON.parse(await f.text());
      const r = await api('questions', { questions: q });
      questions.push(...q);
      toast(`已导入 ${r.added} 道题`);
      route();
    } catch (err) {
      toast(err.message);
    }
    e.target.value = '';
  };
  $('#settings-ai').onclick = () => showAI('');
}
function showAI(text) {
  $('#ai-consent').checked = false;
  if (text) $('#ai-prompt').value = text;
  $('#ai-dialog').showModal();
}
$('#help-ai').onclick = () => showAI('');
$('#close-ai').onclick = () => $('#ai-dialog').close();
$('#send-ai').onclick = async () => {
  if (!$('#ai-consent').checked) {
    $('#ai-answer').textContent = '请先同意将上方文本发送给你配置的服务商';
    return;
  }
  const prompt = $('#ai-prompt').value.trim();
  if (!prompt) {
    $('#ai-answer').textContent = '请先填写问题';
    return;
  }
  const btn = $('#send-ai');
  btn.disabled = true;
  $('#ai-answer').textContent = '正在请求在线助教…';
  try {
    const r = await api('ai', {
      endpoint: $('#ai-endpoint').value.trim(),
      model: $('#ai-model').value.trim(),
      key: $('#ai-key').value,
      prompt,
    });
    $('#ai-answer').textContent = r.text;
  } catch (e) {
    $('#ai-answer').textContent = e.message;
  } finally {
    btn.disabled = false;
    $('#ai-consent').checked = false;
  }
};
let remaining = 1500,
  running = false;
$('#timer').onclick = () => {
  running = !running;
  $('#timer').style.color = running ? 'var(--blue)' : '';
  toast(running ? '开始专注 25 分钟，再给自己一次休息' : '专注计时已暂停');
};
setInterval(() => {
  if (!running) return;
  remaining--;
  if (remaining <= 0) {
    running = false;
    remaining = 1500;
    toast('完成一个专注时段，休息一下吧。');
  }
  $('#timer span').textContent =
    String(Math.floor(remaining / 60)).padStart(2, '0') +
    ':' +
    String(remaining % 60).padStart(2, '0');
}, 1000);
function route() {
  $('#toast').classList.remove('show');
  disposed();
  disposed = () => {};
  stopExample?.();
  let [page = 'home', id, n] = (location.hash.slice(1) || 'home').split('/');
  renderNav(page);
  if (page === 'home') renderHome();
  else if (page === 'learn') renderLearn();
  else if (page === 'lesson') renderLesson(id, n);
  else if (page === 'train') renderTrain(id);
  else if (page === 'question') renderQuestion(id);
  else if (page === 'labs') renderLabs(id);
  else if (page === 'code') renderCode(id);
  else if (page === 'diagnose') renderDiagnose(id);
  else if (page === 'projects') renderProjects(id);
  else if (page === 'review') renderReview(id);
  else if (page === 'stats') renderStats();
  else if (page === 'settings') renderSettings();
  else renderHome();
  icons();
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', () => {
  if (state) route();
});
window.addEventListener('beforeunload', (e) => {
  disposed();
  if (pendingSaves) {
    e.preventDefault();
    e.returnValue = '';
  }
});
try {
  const d = await api('bootstrap');
  token = d.token;
  state = d.state;
  questions = d.questions;
  coding = d.coding;
  diagnosis = d.diagnosis || [];
  const extra = await api('custom', {});
  questions.push(...extra.questions);
  $('#save-status').textContent = '已保存到本机';
  route();
} catch (e) {
  $('#main').innerHTML = empty(
    '训练室暂时没能打开',
    E(e.message) + '。请确认本地服务仍在运行，然后刷新。',
  );
  icons();
}
