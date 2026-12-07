const chart = document.querySelector('#growth-chart');
const context = chart?.getContext('2d');

function drawChart() {
  const { width, height } = chart.getBoundingClientRect();
  const scale = window.devicePixelRatio || 1;
  chart.width = Math.round(width * scale);
  chart.height = Math.round(height * scale);
  context.setTransform(scale, 0, 0, scale, 0, 0);

  const bounds = { left: 27, top: 13, right: width - 12, bottom: height - 29 };
  const plotWidth = bounds.right - bounds.left;
  const plotHeight = bounds.bottom - bounds.top;
  const position = ([time, signal]) => [
    bounds.left + (time / 10) * plotWidth,
    bounds.bottom - signal * plotHeight,
  ];

  const observed = [[0, .13], [1, .18], [2, .25], [3, .29], [4, .37], [5, .45]];
  const forecast = [[5, .45], [6, .53], [7, .62], [8, .71], [9, .8], [10, .9]];
  const [forecastStart] = position(forecast[0]);
  context.fillStyle = '#19354a';
  context.fillRect(forecastStart, bounds.top, bounds.right - forecastStart, plotHeight);

  context.strokeStyle = '#3a5263';
  context.lineWidth = 1;
  context.beginPath();
  for (const fraction of [0, .25, .5, .75, 1]) {
    const y = bounds.bottom - fraction * plotHeight;
    context.moveTo(bounds.left, y);
    context.lineTo(bounds.right, y);
  }
  for (const time of [0, 2, 4, 6, 8, 10]) {
    const [x] = position([time, 0]);
    context.moveTo(x, bounds.top);
    context.lineTo(x, bounds.bottom);
  }
  context.stroke();

  context.font = '13px Segoe UI, Microsoft YaHei, sans-serif';
  context.fillStyle = '#b7cbd4';
  context.textAlign = 'center';
  for (const time of [0, 2, 4, 6, 8, 10]) {
    const [x] = position([time, 0]);
    context.fillText(String(time), x, bounds.bottom + 19);
  }

  const trace = (data, color, dash) => {
    context.strokeStyle = color;
    context.lineWidth = 2.5;
    context.lineJoin = 'round';
    context.lineCap = 'round';
    context.setLineDash(dash);
    context.beginPath();
    const [x, y] = position(data[0]);
    context.moveTo(x, y);
    for (const sample of data.slice(1)) context.lineTo(...position(sample));
    context.stroke();
    context.setLineDash([]);
  };

  trace(observed, '#84edcb', []);
  trace(forecast, '#a6cafa', [5, 5]);
  context.fillStyle = '#84edcb';
  for (const sample of observed) {
    context.beginPath();
    context.arc(...position(sample), 3.5, 0, Math.PI * 2);
    context.fill();
  }
}

if (context) {
  drawChart();
  if ('ResizeObserver' in window) new ResizeObserver(drawChart).observe(chart);
}

const countFormat = new Intl.NumberFormat('en-US');
const rateFormat = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 });
const usdFormat = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', maximumFractionDigits: 6,
});
const completionFormat = new Intl.DateTimeFormat('zh-CN', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Shanghai',
});

function validateSummary(value) {
  if (!value || !['2.0.0', 'v2.0.0'].includes(value.dataset_version)) return false;
  const { model, agent, passed_trials, total_trials, resolution_rate, tokens, model_cost_usd, completed_at } = value;
  const hasLabel = label => typeof label === 'string' && label.trim().length > 0;
  const isCount = number => Number.isSafeInteger(number) && number >= 0;
  return hasLabel(model) && hasLabel(agent)
    && isCount(total_trials) && total_trials > 0 && isCount(passed_trials) && passed_trials <= total_trials
    && Number.isFinite(resolution_rate) && resolution_rate >= 0 && resolution_rate <= 1
    && Math.abs(resolution_rate - passed_trials / total_trials) < .001
    && (tokens == null || isCount(tokens))
    && (model_cost_usd == null || (Number.isFinite(model_cost_usd) && model_cost_usd >= 0))
    && typeof completed_at === 'string' && Number.isFinite(Date.parse(completed_at));
}

function createLeaderboardRow(entry) {
  const cost = entry.model_cost_usd;
  const values = [
    entry.model,
    entry.agent,
    rateFormat.format(entry.resolution_rate),
    `${countFormat.format(entry.passed_trials)} / ${countFormat.format(entry.total_trials)}`,
    entry.tokens == null ? '—' : countFormat.format(entry.tokens),
    cost == null ? '—' : cost > 0 && cost < .000001 ? '<$0.000001' : usdFormat.format(cost),
  ];
  const row = document.createElement('tr');
  values.forEach((value, index) => {
    const cell = document.createElement(index === 0 ? 'th' : 'td');
    if (index === 0) cell.scope = 'row';
    if (index === 2) cell.className = 'leaderboard-rate';
    cell.textContent = value;
    row.append(cell);
  });
  return row;
}

async function loadLeaderboard() {
  const rows = document.querySelector('#leaderboard-rows');
  const status = document.querySelector('#leaderboard-status');
  const detail = document.querySelector('#leaderboard-detail');
  const unpublished = '本版托管评测成绩尚未发布。';

  try {
    const response = await fetch('./leaderboard.json', { cache: 'no-cache' });
    if (response.status === 404) {
      status.textContent = unpublished;
      return;
    }
    if (!response.ok) throw new Error('Leaderboard request failed');
    const payload = await response.json();
    const entries = Array.isArray(payload) ? [...payload] : [payload];
    if (!entries.length) {
      status.textContent = unpublished;
      return;
    }
    if (!entries.every(validateSummary)) throw new Error('Invalid leaderboard summary');

    entries.sort((left, right) => right.resolution_rate - left.resolution_rate);
    const latestCompletion = entries.reduce(
      (latest, entry) => Math.max(latest, Date.parse(entry.completed_at)),
      -Infinity,
    );
    rows.replaceChildren(...entries.map(createLeaderboardRow));
    detail.hidden = false;
    detail.textContent = `评测完成于 ${completionFormat.format(latestCompletion)}（北京时间）。模型费用以美元计，仅包含模型推理。`;
  } catch {
    status.textContent = '暂时无法读取榜单，请稍后刷新页面。';
  }
}

loadLeaderboard();

const copyFeedback = document.querySelector('.copy-feedback');
for (const button of document.querySelectorAll('[data-copy]')) {
  button.addEventListener('click', async () => {
    const command = document.getElementById(button.dataset.copy);
    try {
      await navigator.clipboard.writeText(command.textContent.trim());
      copyFeedback.textContent = '命令已复制。';
    } catch {
      const range = document.createRange();
      range.selectNodeContents(command);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      copyFeedback.textContent = '已选中命令，按 Ctrl+C 复制。';
    }
  });
}
