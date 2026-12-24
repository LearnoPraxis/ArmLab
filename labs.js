const mounted = new WeakMap();
let nextId = 0;
const RAD = Math.PI / 180;
const BLUE = '#275ee8';
const TEAL = '#118577';
const ORANGE = '#c66a19';
const INK = '#263751';
const L1 = 320;
const L2 = 260;
const L3 = 100;
const IMU_ANGLES = [40, 100, 120];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const fmt = (v, digits = 1) => (Math.abs(v) < 0.5 * 10 ** -digits ? 0 : v).toFixed(digits);
const signed = (v, digits = 1) => `${v > 0 ? '+' : ''}${fmt(v, digits)}`;
const norm = (v) => Math.hypot(...v);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const add = (a, b) => a.map((v, i) => v + b[i]);
const wrap = (a) => ((((a + 180) % 360) + 360) % 360) - 180;
const near = (a, b, tolerance) => Math.abs(a - b) <= tolerance + 1e-8;
const titles = ['三维坐标旋转与手臂正运动学', '三 IMU 姿态误差与末端偏差', '轨迹降噪、延时与数据质量'];
const descriptions = [
  '转动关节，让局部角度变成世界坐标。视角会变，空间中的位置不会。',
  '上臂、前臂、手背三枚 IMU 的姿态误差，在世界与上臂参考系中如何影响三节段末端？',
  '更平滑不一定更准确。用同一段可复现的数据，权衡噪声、延时与丢帧。',
];

const CSS = `
.al-lab{--al-blue:#275ee8;--al-ink:#1e2e46;--al-muted:#5b6b82;--al-line:#dce4f1;box-sizing:border-box;container-type:inline-size;width:100%;max-width:1060px;min-width:0;margin:0 auto;padding:clamp(10px,2%,20px);background:#f2f5fb;color:var(--al-ink);border:1px solid #e2e8f3;border-radius:16px;font:14px/1.6 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;text-align:left;isolation:isolate;color-scheme:light}
.al-lab *,.al-lab *::before,.al-lab *::after{box-sizing:border-box}
.al-lab [hidden]{display:none!important}
.al-lab h2,.al-lab h3,.al-lab p,.al-lab figure,.al-lab fieldset{margin:0}
.al-lab button,.al-lab input{font:inherit}
.al-lab button{appearance:none;cursor:pointer;min-height:42px;border:1px solid var(--al-line);border-radius:10px;padding:8px 14px;background:#fff;color:var(--al-ink);font-weight:600;line-height:1.5;text-transform:none;letter-spacing:normal}
.al-lab button:hover{border-color:#9cb6f5;background:#f2f6ff}
.al-lab button:disabled{cursor:default;opacity:.65}
.al-lab :is(button,input,summary,[tabindex]):focus-visible{outline:3px solid #91afff;outline-offset:3px}
.al-lab .al-header{display:flex;gap:16px;align-items:flex-start;justify-content:space-between;margin-bottom:20px}
.al-lab .al-eyebrow{display:flex;align-items:center;gap:8px;color:#315baa;font-size:11px;font-weight:750;letter-spacing:1.3px;margin-bottom:7px}
.al-lab .al-eyebrow::before{content:"";width:18px;height:3px;background:var(--al-blue);border-radius:3px}
.al-lab h2{font-size:24px;font-size:clamp(20px,2.8cqw,28px);line-height:1.4;letter-spacing:-.5px;font-weight:750}
.al-lab .al-desc{color:var(--al-muted);margin-top:8px;max-width:680px;font-size:13px}
.al-lab .al-badge{flex-shrink:0;white-space:nowrap;border:1px solid #d6e2ff;border-radius:20px;padding:5px 10px;background:#eaf0ff;color:#315baa;font-size:11px;font-weight:650}
.al-lab .al-badge[data-complete="true"]{color:#0b7164;background:#e7f5f0;border-color:#bce0d7}
.al-lab .al-layout{display:grid;grid-template-columns:minmax(0,1fr);gap:16px;align-items:start}
.al-lab .al-main,.al-lab .al-aside{display:contents;gap:16px;min-width:0}
.al-lab .al-main>figure{order:0}.al-lab .al-main>.al-metrics{order:1}.al-lab .al-aside>section:first-child{order:2}.al-lab .al-main>section{order:3}.al-lab .al-aside>.al-task{order:4}.al-lab .al-main>section:last-child{order:5}
.al-lab .al-card{min-width:0;border:1px solid var(--al-line);border-radius:16px;background:#fff;overflow:hidden}
.al-lab .al-pad{padding:18px}
.al-lab .al-card-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:16px 18px 0;flex-wrap:wrap}
.al-lab h3{font-size:14px;font-weight:750;line-height:1.5}
.al-lab .al-small{font-size:12px;color:var(--al-muted)}
.al-lab .al-legend{display:flex;gap:8px 16px;flex-wrap:wrap;padding:10px 18px 0;font-size:11px;color:var(--al-muted)}
.al-lab .al-key{display:inline-flex;align-items:center;gap:6px}
.al-lab .al-key::before{content:"";width:17px;height:3px;background:var(--key);border-radius:2px}
.al-lab .al-key.al-dashed::before{background:none;border-top:2px dashed var(--key)}
.al-lab .al-scene{display:block;width:100%;height:auto;aspect-ratio:480/350;overflow:hidden}
.al-lab .al-scene text,.al-lab .al-plot text{font-family:inherit;font-variant-numeric:tabular-nums}
.al-lab .al-orbit{cursor:grab;touch-action:none;user-select:none}
.al-lab .al-orbit:active{cursor:grabbing}
.al-lab .al-caption{padding:0 18px 16px;font-size:12px;color:var(--al-muted)}
.al-lab .al-axes{display:flex;flex-wrap:wrap;gap:6px 16px;margin-bottom:6px;font-weight:650}
.al-lab .al-axes span:nth-child(1){color:#bf4256}.al-lab .al-axes span:nth-child(2){color:#118577}.al-lab .al-axes span:nth-child(3){color:#275ee8}
.al-lab .al-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(115px,1fr));gap:1px;background:var(--al-line);border:1px solid var(--al-line);border-radius:16px;overflow:hidden}
.al-lab .al-metric{background:#fff;padding:14px 16px;min-width:0}
.al-lab .al-metric-label{font-size:11px;color:var(--al-muted);display:block}
.al-lab .al-metric-value{display:block;font-size:23px;font-weight:730;line-height:1.4;letter-spacing:-.5px;font-variant-numeric:tabular-nums;color:var(--al-ink)}
.al-lab .al-metric-value small{font-size:11px;letter-spacing:0;font-weight:500;margin-left:4px;color:var(--al-muted)}
.al-lab .al-note{font-size:12px;line-height:1.8;color:var(--al-muted)}
.al-lab .al-note strong{color:var(--al-ink);font-weight:650}
.al-lab .al-formula{padding:12px 14px;margin:10px 0;background:#f4f7fd;border-left:3px solid #abc1f9;border-radius:0 8px 8px 0;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px;line-height:1.8;overflow-wrap:anywhere}
.al-lab .al-control{display:block;margin-top:16px;min-width:0}
.al-lab .al-control-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;font-weight:600}
.al-lab .al-control output{flex-shrink:0;min-width:55px;text-align:center;padding:2px 7px;background:#edf2ff;color:#254fae;border-radius:6px;font-size:12px;font-weight:700;font-variant-numeric:tabular-nums}
.al-lab input[type="range"]{display:block;width:100%;min-width:0;margin:7px 0 0;padding:0;height:30px;accent-color:#275ee8;cursor:pointer;background:transparent;border:0}
.al-lab .al-range-ends{display:flex;justify-content:space-between;font-size:10px;line-height:1.2;color:#67768b}
.al-lab .al-divider{border:0;border-top:1px solid var(--al-line);margin:18px 0 0}
.al-lab .al-controls-title{display:flex;align-items:center;justify-content:space-between;gap:8px}
.al-lab .al-controls-title button{padding:4px 9px;min-height:32px;font-size:11px}
.al-lab details{margin-top:14px}
.al-lab summary{font-size:12px;font-weight:600;color:#365a96;cursor:pointer;min-height:36px;padding:6px 0}
.al-lab .al-tabs{display:flex;gap:4px;background:#eff3fa;padding:4px;border-radius:10px}
.al-lab .al-tabs button{border:0;min-height:34px;padding:5px 10px;font-size:11px;background:transparent;font-weight:600}
.al-lab .al-tabs button[aria-pressed="true"]{color:#244fae;background:#fff;box-shadow:0 1px 4px #173c7220}
.al-lab .al-sensors{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;padding:0 18px 16px}
.al-lab .al-sensor{border:1px solid #dce5f3;border-radius:10px;padding:9px;background:#f8faff;min-width:0}
.al-lab .al-sensor b{font-size:11px;display:block}.al-lab .al-sensor strong{display:block;font-size:18px;color:#275ee8;font-variant-numeric:tabular-nums}.al-lab .al-sensor small{display:block;font-size:10px;color:var(--al-muted)}
.al-lab .al-task{border-color:#cddcff}
.al-lab .al-task-header{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px}
.al-lab .al-steps{display:flex;gap:5px;list-style:none;margin:0;padding:0}
.al-lab .al-steps li{width:23px;height:23px;display:grid;place-items:center;border:1px solid #d9e2f2;border-radius:50%;font-size:10px;color:#64748b;background:#f3f6fc}
.al-lab .al-steps .al-current{background:#275ee8;color:#fff;border-color:#275ee8}
.al-lab .al-steps .al-passed{background:#e7f5f0;color:#087463;border-color:#bfdfd6}
.al-lab .al-task-title{font-size:14px;font-weight:700;margin-bottom:6px}
.al-lab .al-task-copy{font-size:12px;color:var(--al-muted)}
.al-lab .al-checks{list-style:none;padding:0;margin:12px 0;display:grid;gap:7px;font-size:11px}
.al-lab .al-checks li{display:flex;align-items:flex-start;gap:7px;color:#63718a}
.al-lab .al-checks li::before{content:"○";font-size:13px;line-height:1.3;flex-shrink:0}
.al-lab .al-checks li[data-ok="true"]{color:#087463}
.al-lab .al-checks li[data-ok="true"]::before{content:"✓";font-weight:800}
.al-lab fieldset{padding:0;border:0;min-width:0}
.al-lab legend{padding:0;margin:0 0 8px;font-size:12px;font-weight:650;float:none;width:100%}
.al-lab .al-choice{display:flex;gap:8px;align-items:flex-start;padding:9px 10px;margin-top:6px;border:1px solid #e1e7f1;border-radius:9px;font-size:11px;line-height:1.7;cursor:pointer;color:#475974;background:#fff}
.al-lab .al-choice:has(input:checked){border-color:#8facf6;background:#f1f5ff;color:#234fae}
.al-lab input[type="radio"]{margin:3px 0 0;flex-shrink:0;accent-color:#275ee8;width:15px;height:15px}
.al-lab .al-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}
.al-lab .al-actions .al-primary{background:#275ee8;color:#fff;border-color:#275ee8;flex:1}
.al-lab .al-actions .al-primary:hover{background:#1c4ed0}
.al-lab .al-actions button{font-size:12px}
.al-lab .al-hint{font-size:12px;line-height:1.8;color:#79551a;background:#fff8e9;border:1px solid #eeddb7;padding:10px 12px;border-radius:9px;margin-top:10px}
.al-lab .al-feedback{font-size:12px;margin-top:12px;border-radius:9px;padding:10px 12px;line-height:1.75;background:#f1f5fc;color:#4b6284;overflow-wrap:anywhere}
.al-lab .al-feedback[data-kind="error"]{color:#a13b31;background:#fff0ed;border:1px solid #f5d2cc}
.al-lab .al-feedback[data-kind="success"]{color:#086f61;background:#eaf7f2;border:1px solid #c8e7db}
.al-lab .al-complete{padding:14px;background:#eef8f4;border-radius:10px;color:#116c5b;font-size:12px;line-height:1.8}
.al-lab .al-plot{display:block;width:100%;height:auto;overflow:hidden}
.al-lab .al-quality{display:flex;gap:1px;height:12px;margin:8px 0;border-radius:4px;overflow:hidden;background:#e4ebf6}
.al-lab .al-quality i{display:block;flex:1;background:#a7bdf0;min-width:0}
.al-lab .al-quality i[data-missing="true"]{background:#cf772e}
.al-lab .al-probe{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:12px}
.al-lab .al-probe span{font-size:10px;color:var(--al-muted)}.al-lab .al-probe b{display:block;font-size:14px;color:var(--al-ink);font-variant-numeric:tabular-nums}
.al-lab .al-footer{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-top:16px;color:var(--al-muted);font-size:11px}
.al-lab .al-footer button{font-size:12px;flex-shrink:0}.al-footer .al-log-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.al-footer [data-log-count]{color:var(--al-muted);font-size:11px;min-width:56px}
@container (min-width:720px){.al-lab .al-layout{grid-template-columns:minmax(0,1.55fr) minmax(280px,1fr)}.al-lab .al-main,.al-lab .al-aside{display:grid}}
@container (max-width:430px){.al-lab .al-header{display:block;margin-bottom:16px}.al-lab .al-badge{display:inline-block;margin-top:10px}.al-lab .al-pad{padding:14px}.al-lab .al-card-head{padding:14px 14px 0}.al-lab .al-legend{padding:8px 14px 0;gap:6px 10px}.al-lab .al-caption{padding:0 14px 14px}.al-lab .al-sensors{padding:0 14px 14px;gap:4px}.al-lab .al-sensor{padding:6px}.al-lab .al-metric{padding:11px 12px}.al-lab .al-metric-value{font-size:21px}.al-lab .al-footer{align-items:flex-start}.al-lab .al-minor-tick{display:none}.al-lab .al-plot text{font-size:18px}.al-lab .al-scene text{font-size:18px}.al-lab .al-scene text[font-size="11"]{font-size:14px}}
@media (prefers-reduced-motion:reduce){.al-lab *{scroll-behavior:auto}}
`;

function slider(key, label, min, max, step, unit, ends) {
  return `<div class="al-control"><div class="al-control-head"><label data-label="${key}">${label}</label><output data-output="${key}"></output></div><input type="range" data-key="${key}" min="${min}" max="${max}" step="${step}" data-unit="${unit}" aria-label="${label}"><span class="al-range-ends" aria-hidden="true"><span>${ends ? ends[0] : min + unit}</span><span>${ends ? ends[1] : max + unit}</span></span></div>`;
}
function metric(label, value, unit = '') {
  return `<div class="al-metric"><span class="al-metric-label">${label}</span><span class="al-metric-value">${value}<small>${unit}</small></span></div>`;
}
function legend(items) {
  return `<div class="al-legend">${items.map(([label, color, dashed]) => `<span class="al-key${dashed ? ' al-dashed' : ''}" style="--key:${color}">${label}</span>`).join('')}</div>`;
}
function line(a, b, color, width = 1, extra = '') {
  return `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${color}" stroke-width="${width}" stroke-linecap="round" ${extra}/>`;
}
function dot(p, r, fill, extra = '') {
  return `<circle cx="${p[0]}" cy="${p[1]}" r="${r}" fill="${fill}" ${extra}/>`;
}
function text(p, value, color = INK, size = 13, extra = '') {
  return `<text x="${p[0]}" y="${p[1]}" fill="${color}" font-size="${size}" ${extra}>${value}</text>`;
}
function arrow(a, b, color, width = 1.5, extra = '') {
  const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const wing = (direction) => [
    b[0] - 8 * Math.cos(angle + direction * 0.43),
    b[1] - 8 * Math.sin(angle + direction * 0.43),
  ];
  return (
    line(a, b, color, width, extra) +
    `<path d="M${wing(-1).join(',')} L${b.join(',')} L${wing(1).join(',')}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round"/>`
  );
}
function armPose(yaw, shoulder, elbow) {
  const direction = (pitch) => [
    Math.cos(pitch * RAD) * Math.cos(yaw * RAD),
    Math.cos(pitch * RAD) * Math.sin(yaw * RAD),
    Math.sin(pitch * RAD),
  ];
  const joint = direction(shoulder).map((v) => v * L1);
  return [
    [0, 0, 0],
    joint,
    add(
      joint,
      direction(shoulder + elbow).map((v) => v * L2),
    ),
  ];
}
const TARGET = armPose(35, 25, 65)[2];
function projector(azimuth, elevation, anchors) {
  const a = azimuth * RAD;
  const e = elevation * RAD;
  const raw = ([x, y, z]) => [
    -Math.sin(a) * x + Math.cos(a) * y,
    Math.sin(e) * Math.cos(a) * x + Math.sin(e) * Math.sin(a) * y - Math.cos(e) * z,
  ];
  const projected = anchors.map(raw);
  const lo = [0, 1].map((i) => Math.min(...projected.map((p) => p[i])));
  const hi = [0, 1].map((i) => Math.max(...projected.map((p) => p[i])));
  // 统一缩放，避免极限姿态与坐标轴被裁切。
  const scale = Math.min(0.44, 390 / Math.max(1, hi[0] - lo[0]), 240 / Math.max(1, hi[1] - lo[1]));
  return (p) => raw(p).map((v, i) => [240, 188][i] + scale * (v - (lo[i] + hi[i]) / 2));
}
function renderArm(s, stage) {
  const points = armPose(s.yaw, s.shoulder, s.elbow);
  const target = stage === 0 ? [580, 0, 0] : TARGET;
  const axes = [
    [[660, 0, 0], '#bf4256', '+X'],
    [[0, 380, 0], TEAL, '+Y'],
    [[0, 0, 525], BLUE, '+Z'],
  ];
  const project = projector(s.azimuth, s.elevation, [...points, target, ...axes.map((v) => v[0])]);
  const p = points.map(project);
  let svg =
    '<title>可旋转的三维手臂：红色 X、绿色 Y、蓝色 Z 世界坐标轴</title><desc>实线为当前手臂，虚线圆环为挑战目标；下方数值均为世界坐标，单位毫米。</desc>';
  const floor = [
    [-210, -350, 0],
    [670, -350, 0],
    [670, 350, 0],
    [-210, 350, 0],
  ];
  svg += `<polygon points="${floor.map((v) => project(v).join(',')).join(' ')}" fill="#f3f7fd" stroke="#e5ecf6"/>`;
  for (let x = -200; x <= 600; x += 100) svg += line(project([x, -350, 0]), project([x, 350, 0]), '#e0e8f4');
  for (let y = -300; y <= 300; y += 100) svg += line(project([-210, y, 0]), project([670, y, 0]), '#e0e8f4');
  const shadow = points.map((v) => project([v[0], v[1], 0]));
  svg +=
    line(shadow[0], shadow[1], '#cbd7e9', 10, 'opacity=".55"') +
    line(shadow[1], shadow[2], '#cbd7e9', 8, 'opacity=".55"');
  axes.forEach(([end, color, label]) => {
    const end2 = project(end);
    svg +=
      arrow(p[0], end2, color, 1.8) +
      text(
        [end2[0] + 4, end2[1] - 9],
        label,
        color,
        16,
        `font-weight="700" text-anchor="${end2[0] > 405 ? 'end' : 'start'}"`,
      );
  });
  const target2 = project(target);
  svg += line(target2, project([target[0], target[1], 0]), '#93a5c4', 1, 'stroke-dasharray="4 5"');
  svg +=
    dot(target2, 15, '#275ee80c', `stroke="${BLUE}" stroke-width="1.5" stroke-dasharray="4 4"`) +
    line([target2[0] - 7, target2[1]], [target2[0] + 7, target2[1]], BLUE) +
    line([target2[0], target2[1] - 7], [target2[0], target2[1] + 7], BLUE);
  svg += text([clamp(target2[0] + 20, 30, 424), clamp(target2[1] - 16, 30, 325)], '目标', BLUE, 14);
  svg += line(p[2], shadow[2], '#8597b3', 1.2, 'stroke-dasharray="3 5"');
  // 按深度绘制，避免远端杆遮挡近端杆。
  const depth = (v) =>
    Math.cos(s.elevation * RAD) * (Math.cos(s.azimuth * RAD) * v[0] + Math.sin(s.azimuth * RAD) * v[1]) +
    Math.sin(s.elevation * RAD) * v[2];
  const links = [
    [0, 1, BLUE],
    [1, 2, TEAL],
  ].sort((a, b) => depth(add(points[a[0]], points[a[1]])) - depth(add(points[b[0]], points[b[1]])));
  for (const [a, b, color] of links)
    svg +=
      line(p[a], p[b], '#fff', 17) +
      line(p[a], p[b], color, 11) +
      line([p[a][0], p[a][1] - 2], [p[b][0], p[b][1] - 2], '#ffffff45', 2);
  p.forEach((point, i) => {
    svg += dot(point, i === 2 ? 6 : 9, '#fff', `stroke="${i === 2 ? TEAL : BLUE}" stroke-width="3"`);
  });
  const labelOffsets = [
    [-35, 24],
    [12, -14],
    [12, 22],
  ];
  ['O 肩', 'E 肘', 'P 末端'].forEach((label, i) => {
    const position = add(p[i], labelOffsets[i]);
    if (p[i][0] > 375) position[0] = p[i][0] - 12;
    svg += text(
      position,
      label,
      INK,
      14,
      `text-anchor="${p[i][0] > 375 ? 'end' : 'start'}" font-weight="650" stroke="#fff" stroke-width="4" paint-order="stroke"`,
    );
  });
  svg += `<rect x="16" y="16" width="192" height="30" rx="8" fill="#edf3ff"/>${text([27, 37], '世界坐标 · 正交投影', '#496690', 12)}`;
  return { svg, points, distance: norm(sub(points[2], target)), target };
}

function planarArm(upper, forearm, hand) {
  const points = [[0, 0]];
  [upper, forearm, hand].forEach((angle, i) => {
    const length = [L1, L2, L3][i];
    points.push(add(points[i], [length * Math.cos(angle * RAD), length * Math.sin(angle * RAD)]));
  });
  return points;
}
function imuModel(s) {
  const absolute = IMU_ANGLES.map((angle, i) => angle + [s.upper, s.forearm, s.hand][i]);
  const truthWorld = planarArm(...IMU_ANGLES);
  const estimateWorld = planarArm(...absolute);
  // 各自扣除上臂方向，才能比较共模误差抵消后的重建。
  const truthUpper = planarArm(...IMU_ANGLES.map((angle) => angle - IMU_ANGLES[0]));
  const estimateUpper = planarArm(...absolute.map((angle) => angle - absolute[0]));
  return {
    absolute,
    truthWorld,
    estimateWorld,
    truthUpper,
    estimateUpper,
    elbowError: s.forearm - s.upper,
    wristError: s.hand - s.forearm,
    worldError: norm(sub(estimateWorld[3], truthWorld[3])),
    upperError: norm(sub(estimateUpper[3], truthUpper[3])),
  };
}
function renderIMU(s, m) {
  const world = s.frame === 'world';
  const truth = world ? m.truthWorld : m.truthUpper;
  const estimate = world ? m.estimateWorld : m.estimateUpper;
  const points = [...truth, ...estimate];
  const axes = [
    [Math.max(160, ...points.map((p) => p[0])) + 60, 0],
    [0, Math.max(160, ...points.map((p) => p[1])) + 60],
  ];
  const anchors = [...points, ...axes];
  const lo = [0, 1].map((i) => Math.min(...anchors.map((p) => p[i])));
  const hi = [0, 1].map((i) => Math.max(...anchors.map((p) => p[i])));
  // 同时包住真值、估计与坐标轴，极限偏差时也不截断第三杆。
  const scale = Math.min(380 / Math.max(1, hi[0] - lo[0]), 218 / Math.max(1, hi[1] - lo[1]));
  const project = (p) => [
    235 + scale * (p[0] - (lo[0] + hi[0]) / 2),
    179 - scale * (p[1] - (lo[1] + hi[1]) / 2),
  ];
  const t = truth.map(project),
    e = estimate.map(project),
    origin = project([0, 0]);
  const xAxis = project(axes[0]),
    yAxis = project(axes[1]);
  let svg = `<title>${world ? '世界' : '上臂'}参考系下的真实三连杆与 IMU 重建三连杆</title><desc>肩原点固定。U、F、H 分别为上臂、前臂、手背 IMU；绿色实线为真值，蓝色虚线为重建值，橙色线段为手部末端偏差。</desc>`;
  for (let x = Math.ceil(lo[0] / 100) * 100; x <= hi[0]; x += 100)
    svg += line(project([x, lo[1]]), project([x, hi[1]]), '#e6edf7');
  for (let y = Math.ceil(lo[1] / 100) * 100; y <= hi[1]; y += 100)
    svg += line(project([lo[0], y]), project([hi[0], y]), '#e6edf7');
  svg +=
    arrow(origin, xAxis, '#bf4256') +
    text(
      [xAxis[0], xAxis[1] + 25],
      world ? '+Xw' : '+Xu',
      '#bf4256',
      16,
      'text-anchor="end" font-weight="700"',
    );
  svg +=
    arrow(origin, yAxis, TEAL) +
    text([yAxis[0] + 10, yAxis[1] + 5], world ? '+Yw' : '+Yu', TEAL, 16, 'font-weight="700"');
  svg +=
    dot([29, 331], 9, '#fff', 'stroke="#275ee8" stroke-width="1.5"') +
    dot([29, 331], 2.5, BLUE) +
    text([46, 336], '+Z 垂直屏幕向外', BLUE, 12);
  for (let i = 0; i < 3; i++)
    svg += line(t[i], t[i + 1], '#fff', 12) + line(t[i], t[i + 1], TEAL, 8, 'opacity=".7"');
  for (let i = 0; i < 3; i++) svg += line(e[i], e[i + 1], BLUE, 4, 'stroke-dasharray="8 5"');
  t.forEach((v) => {
    svg += dot(v, 5, '#fff', `stroke="${TEAL}" stroke-width="2"`);
  });
  e.forEach((v) => {
    svg += dot(v, 3.5, BLUE);
  });
  const sensor = (p, name) =>
    `<rect x="${p[0] - 11}" y="${p[1] - 9}" width="22" height="18" rx="4" fill="#fff" stroke="${BLUE}" stroke-width="2"/>${text([p[0], p[1] + 4], name, BLUE, 11, 'text-anchor="middle" font-weight="750"')}`;
  ['U', 'F', 'H'].forEach((name, i) => {
    svg += sensor(
      add(e[i], e[i + 1]).map((v) => v / 2),
      name,
    );
  });
  ['O 肩', 'E 肘', 'W 腕', 'P 末端'].forEach((label, i) => {
    const right = t[i][0] > 340;
    svg += text(
      [t[i][0] + (right ? -12 : 10), t[i][1] + (i === 0 ? 24 : -12)],
      label,
      INK,
      13,
      `text-anchor="${right ? 'end' : 'start'}" stroke="#fff" stroke-width="4" paint-order="stroke"`,
    );
  });
  svg +=
    line(t[3], e[3], ORANGE, 2) +
    dot(t[3], 8, 'none', `stroke="${TEAL}" stroke-width="1.5"`) +
    dot(e[3], 5, BLUE);
  svg += text(
    [463, 336],
    `偏差 ${fmt(world ? m.worldError : m.upperError)} mm`,
    ORANGE,
    13,
    'text-anchor="end" font-weight="650"',
  );
  svg += text(
    [17, 22],
    world ? '固定世界轴 · 三节段绝对方向' : '各自扣除上臂方向 · 三节段相对重建',
    '#536c94',
    12,
  );
  return svg;
}

const DT = 0.02;
const SAMPLE_COUNT = 251;
function truthAt(t) {
  return 250 + 90 * Math.sin(2 * Math.PI * 0.6 * t) + 28 * Math.sin(2 * Math.PI * 1.2 * t + 0.3);
}
// 固定随机流，便于公平比较不同参数。
function sampleRandom(i, salt) {
  let x = ((i + 2048) ^ salt) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}
function trajectory(s) {
  const warm = 64; // 预热需覆盖最大窗口和传输延时。
  const measured = [],
    held = [],
    filtered = [];
  let last = truthAt(-warm * DT);
  for (let i = -warm; i < SAMPLE_COUNT; i++) {
    const valid = i === -warm || sampleRandom(i, 98317) >= s.loss / 100;
    const value = valid ? truthAt(i * DT) + s.noise * Math.sqrt(3) * (2 * sampleRandom(i, 739391) - 1) : null;
    if (valid) last = value;
    measured.push(value);
    held.push(last);
    const k = held.length - 1;
    let sum = 0;
    for (let j = Math.max(0, k - s.window + 1); j <= k; j++) sum += held[j];
    filtered.push(sum / Math.min(s.window, k + 1));
  }
  const delaySamples = Math.round(s.delay / 20);
  const lag = ((s.window - 1) / 2) * 20 + s.delay;
  const samples = Array.from({ length: SAMPLE_COUNT }, (_, i) => {
    const t = i * DT;
    return { t, truth: truthAt(t), raw: measured[i + warm], output: filtered[i + warm - delaySamples] };
  });
  let rawSum = 0,
    alignedSum = 0,
    realtimeSum = 0,
    count = 0;
  for (const v of samples) {
    if (v.raw !== null) {
      count++;
      rawSum += (v.raw - v.truth) ** 2;
    }
    realtimeSum += (v.output - v.truth) ** 2;
    alignedSum += (v.output - truthAt(v.t - lag / 1000)) ** 2;
  }
  return {
    samples,
    lag,
    valid: (count / SAMPLE_COUNT) * 100,
    missing: SAMPLE_COUNT - count,
    rawRMSE: Math.sqrt(rawSum / Math.max(1, count)),
    alignedRMSE: Math.sqrt(alignedSum / SAMPLE_COUNT),
    realtimeRMSE: Math.sqrt(realtimeSum / SAMPLE_COUNT),
  };
}
function plotPath(samples, value, x, y) {
  let path = '',
    open = false;
  for (const s of samples) {
    const v = value(s);
    if (v === null) {
      open = false;
      continue;
    }
    path += `${open ? 'L' : 'M'}${fmt(x(s.t), 2)},${fmt(y(v), 2)}`;
    open = true;
  }
  return path;
}
function renderPlots(s, m) {
  const left = 48,
    right = 458,
    top = 25,
    bottom = 212;
  const x = (t) => left + (t / 5) * (right - left);
  const y = (v) => bottom - ((v - 90) / 330) * (bottom - top);
  const probe = m.samples[clamp(Math.round(s.time / 20), 0, SAMPLE_COUNT - 1)];
  let signal =
    '<title>五秒轨迹：真值、原始测量、因果滤波输出</title><desc>横轴为时间秒，纵轴为位置毫米。原始测量在丢帧处断开，不将保持值算作有效测量。</desc>';
  [100, 200, 300, 400].forEach((v) => {
    signal +=
      line([left, y(v)], [right, y(v)], '#e1e8f3') +
      text([left - 9, y(v) + 4], v, '#60728d', 12, 'text-anchor="end"');
  });
  for (let t = 0; t <= 5; t++)
    signal +=
      line([x(t), top], [x(t), bottom], '#edf1f8') +
      text([x(t), 236], t, '#60728d', 13, `text-anchor="middle"${t % 2 ? ' class="al-minor-tick"' : ''}`);
  signal +=
    text([left, 21], '位置 / mm', '#60728d', 12) +
    text([right, 257], '时间 / s', '#60728d', 12, 'text-anchor="end"');
  signal += `<path d="${plotPath(m.samples, (v) => v.raw, x, y)}" fill="none" stroke="#9aaac2" stroke-width="1.2" opacity=".65"/>`;
  // 单独画点，保留丢帧间的孤立样本。
  m.samples.forEach((v) => {
    if (v.raw !== null) signal += dot([x(v.t), y(v.raw)], 1.1, '#8b9db9');
  });
  signal += `<path d="${plotPath(m.samples, (v) => v.truth, x, y)}" fill="none" stroke="${TEAL}" stroke-width="2" stroke-dasharray="6 4"/>`;
  signal += `<path d="${plotPath(m.samples, (v) => v.output, x, y)}" fill="none" stroke="${BLUE}" stroke-width="2.7" stroke-linejoin="round"/>`;
  signal +=
    line([x(probe.t), top], [x(probe.t), bottom], '#526a91', 1.1, 'stroke-dasharray="3 4"') +
    dot([x(probe.t), y(probe.truth)], 4, TEAL, 'stroke="#fff" stroke-width="1.5"') +
    dot([x(probe.t), y(probe.output)], 4.5, BLUE, 'stroke="#fff" stroke-width="1.5"');
  const maxError = Math.max(
    30,
    Math.ceil(Math.max(...m.samples.map((v) => Math.abs(v.output - v.truth))) / 20) * 20,
  );
  const ey = (v) => 70 - (v / maxError) * 40;
  let error = '<title>实时误差曲线：输出减去当前时刻真值</title>';
  error += `<rect x="${left}" y="${ey(10)}" width="${right - left}" height="${ey(-10) - ey(10)}" fill="#eef7f3"/>`;
  [-maxError, 0, maxError].forEach((v) => {
    error +=
      line([left, ey(v)], [right, ey(v)], v === 0 ? '#a8b9d1' : '#e6ecf6', 1) +
      text([left - 8, ey(v) + 4], signed(v, 0), '#64738a', 11, 'text-anchor="end"');
  });
  error += text([left, 22], '实时误差 / mm · 浅绿带 ±10 mm', '#60728d', 12);
  error += `<path d="${plotPath(m.samples, (v) => v.output - v.truth, x, ey)}" fill="none" stroke="${ORANGE}" stroke-width="1.6"/>`;
  error += line([x(probe.t), 30], [x(probe.t), 110], '#526a91', 1, 'stroke-dasharray="3 4"');
  return { signal, error, probe };
}

function initialState(index) {
  if (index === 0) return { yaw: -20, shoulder: 15, elbow: 40, azimuth: -55, elevation: 25 };
  if (index === 1) return { upper: 8, forearm: -6, hand: 4, frame: 'world' };
  return { noise: 18, window: 1, delay: 60, loss: 8, time: 2000 };
}
function content(index) {
  if (index === 0)
    return {
      main: `<figure class="al-card"><div class="al-card-head"><h3>正运动学 · 空间工作台</h3><span class="al-small">上臂 320 / 前臂 260 mm</span></div>${legend(
        [
          ['上臂', BLUE],
          ['前臂', TEAL],
          ['目标位置', BLUE, true],
        ],
      )}<svg class="al-scene al-orbit" data-scene viewBox="0 0 480 350" role="img" tabindex="0" aria-label="三维手臂，拖动旋转视角，或使用方向键，每次五度"></svg><figcaption class="al-caption"><div class="al-axes"><span>X / 前方</span><span>Y / 左方</span><span>Z / 上方</span></div>拖动图形或使用视角滑条；图形聚焦后可用方向键旋转。正交视图自动取景，网格间距 100 mm。</figcaption></figure><div class="al-metrics" data-metrics></div><section class="al-card al-pad"><h3>从关节到位置</h3><div class="al-formula">r = 320 cos α + 260 cos(α + β)<br>x = r cos ψ　 y = r sin ψ<br>z = 320 sin α + 260 sin(α + β)</div><p class="al-note">ψ 绕世界 +Z 旋转，α 从水平面向上抬臂，β 是<strong>相对上臂</strong>的屈肘角。前臂世界仰角为 α + β，而不是 β。零位时两段均沿 +X；这是三自由度、两连杆简化模型。</p><details><summary>旋转顺序与坐标约定</summary><p class="al-note">右手系、列向量；R<sub>上臂</sub> = Rz(ψ) Ry(−α)，R<sub>前臂</sub> = Rz(ψ) Ry(−α) Ry(−β)。正抬臂绕 −Y，因此向 +Z 抬起。末端是两个旋转后的连杆向量之和；交换一般三维旋转的顺序会得到不同结果。视角旋转只作用于投影。</p></details></section>`,
      controls: `<h3>关节角度</h3>${slider('yaw', '航向 ψ · 绕世界 Z', -90, 90, 1, '°')}${slider('shoulder', '抬臂 α · 相对水平', -30, 85, 1, '°')}${slider('elbow', '屈肘 β · 相对上臂', 0, 140, 1, '°')}<hr class="al-divider"><div class="al-controls-title" style="margin-top:14px"><h3>观察视角</h3><button type="button" data-action="camera">恢复视角</button></div>${slider('azimuth', '观察方位角', -180, 180, 1, '°')}${slider('elevation', '观察俯视角', 5, 70, 1, '°')}<p class="al-note" style="margin-top:10px">这里只改变相机，不改变手臂的世界坐标。</p>`,
    };
  if (index === 1)
    return {
      main: `<figure class="al-card"><div class="al-card-head"><h3>三连杆 · 真值与重建对照</h3><div class="al-tabs" role="group" aria-label="重建参考系"><button type="button" data-frame="world" aria-pressed="true">世界参考系</button><button type="button" data-frame="upper" aria-pressed="false">上臂参考系</button></div></div>${legend(
        [
          ['真值', TEAL],
          ['IMU 重建', BLUE, true],
          ['末端偏差', ORANGE],
        ],
      )}<svg class="al-scene" data-scene viewBox="0 0 480 350" role="img" aria-label="上臂、前臂、手部三连杆与三 IMU 重建位置对照"></svg><div class="al-sensors" data-sensors></div><figcaption class="al-caption">U / F / H 分别为上臂、前臂、手背 IMU。卡片始终显示<strong>世界绝对姿态</strong>。肩原点固定，P 是手部末端；两种参考系均包含全部三杆。图形动态取景，网格间距 100 mm。</figcaption></figure><div class="al-metrics" data-metrics></div><section class="al-card al-pad"><h3>绝对方向不等于相对关节角</h3><div class="al-formula">肘相对角 = θF − θU　误差 = εF − εU<br>腕相对角 = θH − θF　误差 = εH − εF<br>v(θ) = (cos θ, sin θ)<br>pW = 320 v(θU) + 260 v(θF) + 100 v(θH)<br>pU = 320 v(θU − θU) + 260 v(θF − θU) + 100 v(θH − θU)</div><p class="al-note">这是<strong>同轴 Z 旋转的三连杆平面教学模型</strong>。上臂 / 前臂 / 手部长度为 320 / 260 / 100 mm，世界绝对真角为 40° / 100° / 120°；肘、腕相对真角为 60° / 20°。世界末端是三根绝对方向向量之和。上臂参考系仍以肩为原点：真值三杆方向都减 40°，估计三杆方向都减 (40° + εU)，不是只减相邻关节角。不模拟平移、陀螺积分或软组织误差。</p><details><summary>推广到三维时，不能直接减欧拉角</summary><p class="al-note">三维应使用 R肘 = RUᵀ RF、R腕 = RFᵀ RH（或相对四元数）。世界末端使用 RU、RF、RH；上臂参考系对三根世界向量统一左乘 RUᵀ，真值与估计分别使用各自的 RU。只有作用在各传感器世界姿态左侧的<strong>相同公共旋转</strong>才会在相对姿态中抵消；三个任意欧拉分量偏置相等不一定满足这一条件。</p></details></section>`,
      controls: `<h3>给三枚 IMU 加入方向偏差</h3><p class="al-note" style="margin-top:6px">测量方向 = 真值 + 偏差。正值表示绕 +Z 逆时针偏转。</p>${slider('upper', 'εU · 上臂 IMU', -20, 20, 0.5, '°')}${slider('forearm', 'εF · 前臂 IMU', -20, 20, 0.5, '°')}${slider('hand', 'εH · 手背 IMU', -20, 20, 0.5, '°')}<div class="al-formula" data-relative></div><p class="al-note">绝对误差以世界为参照；肘、腕相对误差以相邻肢段为参照。<strong>肘、腕角正确，也不保证世界末端正确。</strong></p>`,
    };
  return {
    main: `<figure class="al-card"><div class="al-card-head"><h3>同一段运动 · 三条轨迹</h3><span class="al-small">50 Hz / 5 s / 251 帧</span></div>${legend(
      [
        ['真值', TEAL, true],
        ['原始测量', '#8b9db9'],
        ['因果滤波输出', BLUE],
      ],
    )}<svg class="al-plot" data-signal viewBox="0 0 480 270" role="img" aria-label="轨迹曲线，横轴时间秒，纵轴位置毫米"></svg><svg class="al-plot" data-error viewBox="0 0 480 130" role="img" aria-label="实时误差曲线，与上图共享时间轴"></svg><figcaption class="al-caption">输出只使用当前和过去的样本。灰线断点是丢帧；误差图会自适应纵轴，比较时请看刻度。</figcaption></figure><div class="al-metrics" data-metrics></div><section class="al-card al-pad"><h3>数据质量与时间探针</h3><div class="al-quality" data-quality aria-hidden="true"></div><p class="al-note" data-quality-text></p>${slider('time', '观察时刻', 0, 5000, 20, 's', ['0 s', '5 s'])}<div class="al-probe" data-probe></div></section><section class="al-card al-pad"><h3>把平滑度与实时性分开评估</h3><div class="al-formula">标称延时 = (窗口 − 1) ÷ 2 × 20 ms + 传输延时</div><p class="al-note"><strong>对齐后 RMSE</strong>：输出与延时前的真值比较，含残余噪声和形状失真；不是纯噪声标准差。<strong>实时 RMSE</strong>：输出与当前真值比较，包含滞后代价。有效率只计真正收到的测量。</p><details><summary>可复现的数据与缺失值处理</summary><p class="al-note">真值 x(t) = 250 + 90 sin(2π·0.6t) + 28 sin(2π·1.2t + 0.3) mm。噪声为固定种子均匀白噪声，滑条给出理论标准差；丢帧概率也使用固定种子，实际有效率会与期望值略有不同。丢帧时保持上一有效值，再做因果移动平均；有 64 帧预热，全部指标在显示的 251 帧上计算。标称延时只含线性相位滤波与传输，<strong>不含丢帧保持带来的额外、不恒定滞后</strong>。对齐指标仅用于离线评价，不会让实时信号提前。</p></details></section>`,
    controls: `<h3>信号处理参数</h3>${slider('noise', '原始噪声标准差', 0, 30, 1, 'mm')}${slider('window', '因果平均窗口', 1, 21, 2, '点', ['1 点 · 不平滑', '21 点 · 强平滑'])}${slider('delay', '额外传输延时', 0, 160, 20, 'ms')}${slider('loss', '丢帧概率', 0, 30, 1, '%')}<p class="al-note" style="margin-top:14px">参数更新会重算同一组确定性样本，不生成新随机噪声，便于公平对比。窗口越大，通常越平滑，也越滞后。</p>`,
  };
}

function challenge(index, stage, s, model) {
  if (index === 0) {
    const target = stage === 0 ? [580, 0, 0] : TARGET;
    const distance = norm(sub(model.points[2], target));
    return stage === 0
      ? {
          title: '01 / 认识世界坐标',
          copy: '让手臂沿世界 +X 完全伸直：ψ = 0°、α = 0°、β = 0°。预期末端 (580, 0, 0) mm。',
          checks: [
            [
              near(s.yaw, 0, 1) && near(s.shoulder, 0, 1) && near(s.elbow, 0, 1),
              '三个关节角均距 0° 不超过 1°',
            ],
            [distance <= 15, `末端距目标 ≤ 15 mm；当前 ${fmt(distance)} mm`],
          ],
          question: '只旋转观察视角，末端的世界坐标会怎样？',
          options: ['随画面一起改变', '保持不变，只改变屏幕投影', '只改变世界 Z 坐标'],
          answer: 1,
          hint: '把三个关节滑条都设为 0°，再试着拖动图形。下方 X / Y / Z 数值不随相机改变。',
          success: '世界坐标验证正确。接下来用相对关节角到达空间目标。',
        }
      : {
          title: '02 / 用正运动学到达目标',
          copy: `让末端到达 (${target.map((v) => fmt(v)).join(', ')}) mm，距离不超过 15 mm。目标不是屏幕中的重合，而是三维距离达标。`,
          checks: [[distance <= 15, `空间距离 ≤ 15 mm；当前 ${fmt(distance)} mm`]],
          question: '此模型中，前臂的世界仰角是多少？',
          options: ['只等于屈肘 β', '等于 ψ + β', '等于抬臂 α + 屈肘 β'],
          answer: 2,
          hint: '先用 ψ 对准目标在 XY 平面的方向，再调整高度。一个可行解是 ψ = 35°、α = 25°、β = 65°，此时前臂竖直。',
          success: '已用相对角完成三维定位，并区分了世界坐标与观察投影。',
        };
  }
  if (index === 1)
    return stage === 0
      ? {
          title: '01 / 共同漂移会抵消什么？',
          copy: '把上臂、前臂、手背 IMU 偏差都设为 +12°（各容差 0.5°）。对照世界与上臂参考系，看“肘、腕角正确”是否等于“世界位置正确”。',
          checks: [
            [
              ['upper', 'forearm', 'hand'].every((k) => near(s[k], 12, 0.5)),
              '三枚 IMU 都具有约 +12° 的绝对偏差',
            ],
            [
              Math.abs(model.elbowError) <= 1 && Math.abs(model.wristError) <= 1,
              '肘、腕相对角误差绝对值均 ≤ 1°',
            ],
            [
              model.worldError >= 60 && model.upperError <= 5,
              `世界偏差 ≥ 60 mm，上臂参考系偏差 ≤ 5 mm；当前 ${fmt(model.worldError)} / ${fmt(model.upperError)} mm`,
            ],
          ],
          question: '为什么会出现这组结果？',
          options: [
            '肘、腕相对角正确，因此世界末端也一定正确',
            '共同旋转在肘、腕相对姿态及上臂参考系中抵消，但三杆世界方向仍偏转',
            '任何三个相等的欧拉角偏置在三维中都能直接抵消',
          ],
          answer: 1,
          hint: '将 εU、εF、εH 都调到 +12°。εF−εU 与 εH−εF 都为 0；三杆世界方向仍共同旋转了 12°。上臂参考系中，真值三杆都减 40°，估计三杆都减 52°，因此完全重合。',
          success: '你已区分三节段共模误差的世界偏差与上臂参考系抵消。接着隔离手背传感器。',
        }
      : {
          title: '02 / 隔离手背传感器误差',
          copy: '设 εU = 0°、εF = 0°、εH = +10°（各容差 0.5°）。验证肘角不变、只有腕相对角受影响，手部末端偏差约 17.4 mm。',
          checks: [
            [
              near(s.upper, 0, 0.5) && near(s.forearm, 0, 0.5) && near(s.hand, 10, 0.5),
              '上臂、前臂约 0°；手背约 +10°',
            ],
            [
              Math.abs(model.elbowError) <= 0.5 && near(model.wristError, 10, 0.5),
              `肘相对误差绝对值 ≤ 0.5°、腕相对误差约 +10°；当前 ${signed(model.elbowError)}° / ${signed(model.wristError)}°`,
            ],
            [
              near(model.worldError, 2 * L3 * Math.sin(5 * RAD), 2) &&
                near(model.upperError, 2 * L3 * Math.sin(5 * RAD), 2),
              `世界 / 上臂参考系末端偏差均约 17.4 mm（±2 mm）；当前 ${fmt(model.worldError)} / ${fmt(model.upperError)} mm`,
            ],
          ],
          question: '这次偏差来自哪里？',
          options: [
            '手背独立偏差只改变腕相对角；手部绕固定腕点转动，100 mm 杆产生约 17.4 mm 的弦长偏差',
            '手背独立偏差同时改变肘、腕相对角',
            '手背方向不参与末端计算，所以末端没有偏差',
          ],
          answer: 0,
          hint: '按上臂 / 前臂 / 手背顺序设为 0° / 0° / +10°。肘误差为 0°，腕误差为 +10°；前两杆不变，末端绕腕转动。偏差弦长 = 2 × 100 × sin(10° / 2) ≈ 17.4 mm。上臂无误差，两参考系仅相差旋转，误差长度相同。',
          success: '已验证手背独立误差只影响腕相对角，并由 100 mm 手部杆产生约 17.4 mm 的末端偏差。',
        };
  return stage === 0
    ? {
        title: '01 / 降噪，但不牺牲响应',
        copy: '固定噪声 18 mm、丢帧 0%、传输延时 0 ms。调平均窗口，使对齐后 RMSE ≤ 9 mm，标称延时 ≤ 80 ms。',
        checks: [
          [s.noise === 18 && s.loss === 0 && s.delay === 0, '测试条件：18 mm 噪声 / 无丢帧 / 无传输延时'],
          [model.alignedRMSE <= 9, `对齐后 RMSE ≤ 9 mm；当前 ${fmt(model.alignedRMSE)} mm`],
          [model.lag <= 80, `标称延时 ≤ 80 ms；当前 ${fmt(model.lag, 0)} ms`],
        ],
        question: '曲线更平滑，就代表实时跟随更好吗？',
        options: [
          '是，只需挑选最大的窗口',
          '不是，还要检查延时与实时误差',
          '是，对齐后误差就是当前时刻的误差',
        ],
        answer: 1,
        hint: '先设噪声 18、丢帧 0、传输 0。试试 7 点平均：滤波延时为 (7−1)÷2×20 = 60 ms。比较“对齐后”和“实时”两种 RMSE，不要只看曲线光滑程度。',
        success: '降噪与响应均已达标。下一步把传输与缺失值加入预算。',
      }
    : {
        title: '02 / 给真实数据留出余量',
        copy: '固定噪声 18 mm、丢帧概率 4%、传输延时 20 ms。调窗口达到对齐后 RMSE ≤ 10 mm、标称延时 ≤ 100 ms、有效率 ≥ 94%。',
        checks: [
          [
            s.noise === 18 && s.loss === 4 && s.delay === 20,
            '测试条件：18 mm 噪声 / 4% 丢帧概率 / 20 ms 传输',
          ],
          [model.alignedRMSE <= 10, `对齐后 RMSE ≤ 10 mm；当前 ${fmt(model.alignedRMSE)} mm`],
          [
            model.lag <= 100 && model.valid >= 94,
            `延时 ≤ 100 ms 且有效率 ≥ 94%；当前 ${fmt(model.lag, 0)} ms / ${fmt(model.valid)}%`,
          ],
        ],
        question: '丢帧后，用上一帧的值保持输出，应如何计数？',
        options: [
          '输出连续，所以可以计为有效测量',
          '平滑之后就没有丢帧了',
          '仍是缺失测量；保持值不能提高有效采样率',
        ],
        answer: 2,
        hint: '设噪声 18、丢帧 4、传输 20，保留 7 点平均即可尝试。橙色条代表缺失测量；保持值能维持输出，但不是新测量，也可能带来额外滞后。',
        success: '已完成降噪、延时与有效采样率的联合验证，理解了补值不等于测量。',
      };
}

export function mountLab(root, index, done, options = {}) {
  if (!root || root.nodeType !== 1 || !root.ownerDocument || typeof root.replaceChildren !== 'function')
    throw new TypeError('mountLab: root 必须是 DOM 元素。');
  if (!Number.isInteger(index) || index < 0 || index > 2)
    throw new RangeError('mountLab: index 必须为 0、1 或 2。');
  if (typeof done !== 'function') throw new TypeError('mountLab: done 必须是函数。');
  const previous = mounted.get(root);
  if (previous) previous();

  const doc = root.ownerDocument;
  const id = `al-lab-${++nextId}`;
  const host = doc.createElement('section');
  host.className = 'al-lab';
  host.lang = 'zh-CN';
  host.setAttribute('aria-labelledby', `${id}-title`);
  const body = content(index);
  host.innerHTML = `<style>${CSS}</style><header class="al-header"><div><div class="al-eyebrow">ARMLAB / 交互实验 0${index + 1}</div><h2 id="${id}-title">${titles[index]}</h2><p class="al-desc">${descriptions[index]}</p></div><span class="al-badge" data-status>待完成 · 2 个挑战</span></header><div class="al-layout"><div class="al-main">${body.main}</div><aside class="al-aside" aria-label="参数和挑战"><section class="al-card al-pad">${body.controls}</section><section class="al-card al-pad al-task" aria-label="可验证挑战"><div class="al-task-header"><h3>动手挑战</h3><ol class="al-steps" aria-label="挑战进度" data-steps></ol></div><div data-task></div><div class="al-actions"><button type="button" class="al-primary" data-action="verify">验证并继续</button><button type="button" data-action="hint" aria-expanded="false" aria-controls="${id}-hint">查看提示</button></div><div class="al-hint" id="${id}-hint" data-hint hidden></div><div class="al-feedback" data-feedback role="status" aria-live="polite" aria-atomic="true">先调整参数，再选择解释，最后点击验证。</div></section></aside></div><footer class="al-footer"><span>离线计算<br>参数不保存，完成记录由训练室保存</span><span class="al-log-actions"><button type="button" data-action="log">记录当前读数</button><button type="button" data-action="export">导出 CSV</button><small data-log-count aria-live="polite"></small></span><button type="button" data-action="reset">重置实验</button></footer>`;
  root.replaceChildren(host);

  const $ = (selector) => host.querySelector(selector);
  const inputs = [...host.querySelectorAll('input[data-key]')];
  for (const input of inputs) {
    input.id = `${id}-${input.dataset.key}`;
    $(`[data-label="${input.dataset.key}"]`).htmlFor = input.id;
    $(`[data-output="${input.dataset.key}"]`).setAttribute('for', input.id);
  }
  const scene = $('[data-scene]');
  let state = initialState(index);
  let stage = 0,
    complete = false,
    notified = false,
    disposed = false,
    choice = null;
  let model,
    currentTask,
    drag = null,
    callback = done;
  const disposers = [];
  const log = Array.isArray(options.log) ? options.log.slice() : [];
  const onLog = typeof options.onLog === 'function' ? options.onLog : null;
  const LAB_LABELS = [
    ['末端 X / mm', '末端 Y / mm', '末端 Z / mm', '距目标 / mm', '前臂仰角 / °'],
    ['肘相对角误差 / °', '腕相对角误差 / °', '末端偏差 · 世界系 / mm', '末端偏差 · 上臂系 / mm'],
    ['对齐后 RMSE / mm', '实时 RMSE / mm', '原始有效帧 RMSE / mm', '标称延时 / ms', '有效采样率 / %'],
  ];
  function listen(node, event, listener, options) {
    node.addEventListener(event, listener, options);
    disposers.push(() => node.removeEventListener(event, listener, options));
  }
  function feedback(message, kind = 'info') {
    const el = $('[data-feedback]');
    el.textContent = message;
    el.dataset.kind = kind;
  }
  function syncControls() {
    for (const input of inputs) {
      const key = input.dataset.key;
      input.value = String(state[key]);
      const value =
        key === 'time'
          ? `${fmt(state[key] / 1000, 2)} s`
          : `${fmt(state[key], Number(input.step) < 1 ? 1 : 0)} ${input.dataset.unit}`;
      $(`[data-output="${key}"]`).textContent = value;
      input.setAttribute('aria-valuetext', value);
    }
  }
  function renderTask(rebuild = false) {
    currentTask = challenge(index, stage, state, model);
    $('[data-steps]').innerHTML = [0, 1]
      .map(
        (i) =>
          `<li class="${complete || i < stage ? 'al-passed' : i === stage ? 'al-current' : ''}" aria-label="挑战 ${i + 1}：${complete || i < stage ? '已通过' : i === stage ? '进行中' : '待完成'}"${!complete && i === stage ? ' aria-current="step"' : ''}>${complete || i < stage ? '✓' : i + 1}</li>`,
      )
      .join('');
    if (complete) {
      if (rebuild)
        $('[data-task]').innerHTML =
          `<div class="al-complete"><strong>两个挑战均已通过</strong><br>${currentTask.success}<br>你可以继续探索参数，或重置后重新练习。</div>`;
      $('[data-action="verify"]').disabled = true;
      $('[data-action="verify"]').textContent = '本轮已完成';
      $('[data-action="hint"]').hidden = true;
      $('[data-hint]').hidden = true;
      return;
    }
    if (rebuild) {
      $('[data-task]').innerHTML =
        `<p class="al-task-title">${currentTask.title}</p><p class="al-task-copy">${currentTask.copy}</p><ul class="al-checks" data-checks aria-label="实时参数达标情况"></ul><fieldset><legend>${currentTask.question}</legend>${currentTask.options.map((label, i) => `<label class="al-choice"><input type="radio" name="${id}-answer" value="${i}" data-answer><span>${label}</span></label>`).join('')}</fieldset>`;
      $('[data-hint]').hidden = true;
      $('[data-action="hint"]').hidden = false;
      $('[data-action="hint"]').setAttribute('aria-expanded', 'false');
      $('[data-action="hint"]').textContent = '查看提示';
    }
    $('[data-checks]').innerHTML = currentTask.checks
      .map(([ok, label]) => `<li data-ok="${ok}">${label}</li>`)
      .join('');
    $('[data-hint]').textContent = currentTask.hint;
    $('[data-action="verify"]').disabled = false;
    $('[data-action="verify"]').textContent = stage === 0 ? '验证并继续' : '验证并完成';
  }
  function render(rebuild = false) {
    if (disposed) return;
    syncControls();
    if (index === 0) {
      model = renderArm(state, stage);
      scene.innerHTML = model.svg;
      const p = model.points[2];
      $('[data-metrics]').innerHTML =
        metric('末端 X · 世界', fmt(p[0]), 'mm') +
        metric('末端 Y · 世界', fmt(p[1]), 'mm') +
        metric('末端 Z · 世界', fmt(p[2]), 'mm') +
        metric('距挑战目标', fmt(model.distance), 'mm') +
        metric('前臂世界仰角 α + β', fmt(state.shoulder + state.elbow, 0), '°');
    } else if (index === 1) {
      model = imuModel(state);
      scene.innerHTML = renderIMU(state, model);
      $('[data-sensors]').innerHTML = ['U / 上臂', 'F / 前臂', 'H / 手背']
        .map(
          (label, i) =>
            `<div class="al-sensor"><b>${label}</b><strong>${fmt(model.absolute[i])}°</strong><small>真值 ${IMU_ANGLES[i]}°</small><small>偏差 ${signed([state.upper, state.forearm, state.hand][i])}°</small></div>`,
        )
        .join('');
      $('[data-metrics]').innerHTML =
        metric(
          '最大绝对方向误差',
          fmt(Math.max(Math.abs(state.upper), Math.abs(state.forearm), Math.abs(state.hand))),
          '°',
        ) +
        metric('肘相对角误差', signed(model.elbowError), '°') +
        metric('腕相对角误差', signed(model.wristError), '°') +
        metric('末端偏差 · 世界系', fmt(model.worldError), 'mm') +
        metric('末端偏差 · 上臂系', fmt(model.upperError), 'mm');
      $('[data-relative]').innerHTML =
        `测量肘相对角：${fmt(60 + model.elbowError)}°（真值 60°）<br>测量腕相对角：${fmt(20 + model.wristError)}°（真值 20°）`;
      host
        .querySelectorAll('[data-frame]')
        .forEach((button) =>
          button.setAttribute('aria-pressed', String(button.dataset.frame === state.frame)),
        );
    } else {
      model = trajectory(state);
      const charts = renderPlots(state, model);
      $('[data-signal]').innerHTML = charts.signal;
      $('[data-error]').innerHTML = charts.error;
      $('[data-metrics]').innerHTML =
        metric('原始有效帧 RMSE', fmt(model.rawRMSE), 'mm') +
        metric('对齐后 RMSE', fmt(model.alignedRMSE), 'mm') +
        metric('实时 RMSE', fmt(model.realtimeRMSE), 'mm') +
        metric('滤波 + 传输标称延时', fmt(model.lag, 0), 'ms') +
        metric('有效采样率', fmt(model.valid), '%');
      $('[data-quality]').innerHTML = model.samples
        .map((v) => `<i data-missing="${v.raw === null}"></i>`)
        .join('');
      $('[data-quality-text]').textContent =
        `蓝色：有效 ${SAMPLE_COUNT - model.missing} 帧 / 橙色：缺失 ${model.missing} 帧。保持值不计入有效帧。`;
      const v = charts.probe;
      $('[data-probe]').innerHTML =
        `<div><span>真值 / mm</span><b>${fmt(v.truth)}</b></div><div><span>原始 / mm</span><b>${v.raw === null ? '丢帧' : fmt(v.raw)}</b></div><div><span>输出 / mm</span><b>${fmt(v.output)}</b></div>`;
    }
    renderTask(rebuild);
  }
  function snapshot() {
    if (index === 0) {
      if (!model) return null;
      const p = model.points[2];
      return {
        tag: `ψ=${fmt(state.yaw, 0)}° α=${fmt(state.shoulder, 0)}° β=${fmt(state.elbow, 0)}°`,
        vals: [
          ['末端 X / mm', fmt(p[0])],
          ['末端 Y / mm', fmt(p[1])],
          ['末端 Z / mm', fmt(p[2])],
          ['距目标 / mm', fmt(model.distance)],
          ['前臂仰角 / °', fmt(state.shoulder + state.elbow, 0)],
        ],
      };
    }
    if (index === 1) {
      if (!model) return null;
      return {
        tag: `εU=${signed(state.upper)}° εF=${signed(state.forearm)}° εH=${signed(state.hand)}° · ${state.frame === 'world' ? '世界系' : '上臂系'}`,
        vals: [
          ['肘相对角误差 / °', signed(model.elbowError)],
          ['腕相对角误差 / °', signed(model.wristError)],
          ['末端偏差 · 世界系 / mm', fmt(model.worldError)],
          ['末端偏差 · 上臂系 / mm', fmt(model.upperError)],
        ],
      };
    }
    if (!model || !model.samples) return null;
    return {
      tag: `噪声 ${fmt(state.noise, 0)} mm · 窗口 ${fmt(state.window, 0)} 点 · 传输 ${fmt(state.delay, 0)} ms · 丢帧 ${fmt(state.loss, 0)}%`,
      vals: [
        ['对齐后 RMSE / mm', fmt(model.alignedRMSE, 2)],
        ['实时 RMSE / mm', fmt(model.realtimeRMSE, 2)],
        ['原始有效帧 RMSE / mm', fmt(model.rawRMSE, 2)],
        ['标称延时 / ms', fmt(model.lag, 0)],
        ['有效采样率 / %', fmt(model.valid, 1)],
      ],
    };
  }
  function syncLogCount() {
    const el = $('[data-log-count]');
    if (el) el.textContent = log.length ? `已记录 ${log.length} 条` : '尚无记录';
  }
  function exportCsv() {
    if (!log.length) {
      feedback('还没有记录读数：先调整参数，点击“记录当前读数”，再导出。', 'error');
      return;
    }
    const quote = (value) => `"${String(value).replace(/"/g, '""')}"`;
    const labels = LAB_LABELS[index];
    const lines = [['实验', '记录时间', '条件', ...labels].map(quote).join(',')];
    for (const row of log) {
      const map = new Map((row.vals || []).map(([k, v]) => [k, v]));
      lines.push([titles[index], row.at, row.tag, ...labels.map((l) => map.get(l) ?? '')].map(quote).join(','));
    }
    const blob = new Blob(['\ufeff' + lines.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
    const a = doc.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `ArmLab-lab${index + 1}-readings.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    feedback(`已导出 ${log.length} 条读数（CSV，含条件与记录时间），可直接贴进项目报告。`, 'success');
  }
  function changed() {
    render();
    if (!complete) feedback('参数已更新；实时条件如下，请重新验证当前挑战。');
  }
  function releaseDrag() {
    if (!drag) return;
    const pointerId = drag.pointerId;
    drag = null;
    if (scene && scene.hasPointerCapture && scene.hasPointerCapture(pointerId))
      scene.releasePointerCapture(pointerId);
  }
  function verify() {
    if (complete || disposed) return;
    const failed = currentTask.checks.filter(([ok]) => !ok).map(([, label]) => label);
    if (failed.length) {
      feedback(
        `尚未通过。请先满足：${failed.join('；')}。${choice === null ? '也请完成下方解释选择。' : ''}`,
        'error',
      );
      return;
    }
    if (choice === null) {
      feedback('参数已达标。请再选择一个解释，证明你理解了这次实验。', 'error');
      return;
    }
    if (choice !== currentTask.answer) {
      feedback('参数已达标，但解释还不正确。请比较图中参考系或误差指标，也可以查看提示后再试。', 'error');
      return;
    }
    const message = currentTask.success;
    if (stage === 0) {
      stage = 1;
      choice = null;
      render(true);
      feedback(`第一项挑战通过。${message}`, 'success');
      return;
    }
    complete = true;
    renderTask(true);
    $('[data-status]').dataset.complete = 'true';
    $('[data-status]').textContent = '已完成 · 可继续探索';
    feedback(`全部通过。${message}`, 'success');
    if (!notified) {
      notified = true; // 先标记，避免重入或异常时重复通知。
      const onDone = callback;
      callback = null;
      onDone();
    }
  }
  listen(host, 'input', (event) => {
    const input = event.target;
    if (!input.matches('input[data-key]')) return;
    const v = Number(input.value);
    if (!Number.isFinite(v)) return;
    const step = Number(input.step),
      min = Number(input.min),
      max = Number(input.max);
    state[input.dataset.key] = clamp(min + Math.round((v - min) / step) * step, min, max);
    changed();
  });
  listen(host, 'change', (event) => {
    if (event.target.matches('input[data-answer]')) {
      choice = Number(event.target.value);
      if (!complete) feedback('解释已选择；点击验证检查当前参数和答案。');
    }
  });
  listen(host, 'click', (event) => {
    const button = event.target.closest('button');
    if (!button || !host.contains(button)) return;
    if (button.dataset.frame) {
      state.frame = button.dataset.frame;
      render();
      return;
    }
    switch (button.dataset.action) {
      case 'verify':
        verify();
        break;
      case 'hint': {
        const hint = $('[data-hint]');
        hint.hidden = !hint.hidden;
        button.setAttribute('aria-expanded', String(!hint.hidden));
        button.textContent = hint.hidden ? '查看提示' : '收起提示';
        break;
      }
      case 'camera':
        state.azimuth = -55;
        state.elevation = 25;
        render();
        break;
      case 'log': {
        const snap = snapshot();
        if (!snap) return;
        log.push({ at: new Date().toISOString(), tag: snap.tag, vals: snap.vals });
        onLog?.(log.slice());
        syncLogCount();
        feedback(`已记录第 ${log.length} 条读数；需要时点“导出 CSV”写入表格或报告。`, 'success');
        break;
      }
      case 'export':
        exportCsv();
        break;
      case 'reset':
        releaseDrag();
        state = initialState(index);
        stage = 0;
        complete = false;
        choice = null;
        $('[data-status]').dataset.complete = 'false';
        $('[data-status]').textContent = '本轮待完成 · 2 个挑战';
        render(true);
        feedback('已重置参数和挑战，请重新开始。');
        break;
      default:
        break;
    }
  });
  if (index === 0) {
    listen(scene, 'pointerdown', (event) => {
      if (event.button !== 0 || event.isPrimary === false) return;
      event.preventDefault();
      scene.focus({ preventScroll: true });
      drag = {
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        azimuth: state.azimuth,
        elevation: state.elevation,
      };
      if (scene.setPointerCapture) scene.setPointerCapture(event.pointerId);
    });
    listen(scene, 'pointermove', (event) => {
      if (!drag || drag.pointerId !== event.pointerId) return;
      state.azimuth = Math.round(wrap(drag.azimuth - (event.clientX - drag.x) * 0.5));
      state.elevation = Math.round(clamp(drag.elevation + (event.clientY - drag.y) * 0.35, 5, 70));
      render();
    });
    listen(scene, 'pointerup', releaseDrag);
    listen(scene, 'pointercancel', releaseDrag);
    listen(scene, 'lostpointercapture', () => {
      drag = null;
    });
    listen(scene, 'keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
      event.preventDefault();
      if (event.key === 'ArrowLeft') state.azimuth = wrap(state.azimuth - 5);
      if (event.key === 'ArrowRight') state.azimuth = wrap(state.azimuth + 5);
      if (event.key === 'ArrowUp') state.elevation = clamp(state.elevation + 5, 5, 70);
      if (event.key === 'ArrowDown') state.elevation = clamp(state.elevation - 5, 5, 70);
      render();
    });
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    releaseDrag();
    disposers.forEach((remove) => remove());
    disposers.length = 0;
    callback = null;
    host.remove();
    if (mounted.get(root) === dispose) mounted.delete(root);
  }
  mounted.set(root, dispose);
  render(true);
  syncLogCount();
  return dispose;
}
