const state = {
  data: null,
  view: "overview",
  range: 252,
  interval: "daily"
};

const SYMBOLS = ["TSLA", "NVDA", "AAPL"];
const RANGES = [
  ["90D", 90],
  ["180D", 180],
  ["1Y", 252]
];
const INTERVALS = [
  ["daily", "日K"],
  ["weekly", "周K"]
];

const fmt = {
  usd: new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }),
  number: new Intl.NumberFormat("en-US"),
  date: new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" })
};

const els = {
  status: document.querySelector("#status"),
  hero: document.querySelector("#hero"),
  content: document.querySelector("#content"),
  tabs: [...document.querySelectorAll(".tab")]
};

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function signedPercent(value) {
  if (!Number.isFinite(value)) return "N/A";
  return `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`;
}

function percent(value) {
  if (!Number.isFinite(value)) return "N/A";
  return `${value.toFixed(2)}%`;
}

function money(value) {
  if (!Number.isFinite(value)) return "N/A";
  return fmt.usd.format(value);
}

function compactNumber(value) {
  if (!Number.isFinite(value)) return "N/A";
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  return fmt.number.format(value);
}

function colorForChange(value) {
  return value >= 0 ? "up" : "down";
}

function setActiveTab(view) {
  els.tabs.forEach((tab) => {
    tab.classList.toggle("is-active", tab.dataset.view === view);
  });
}

function getCompany(symbol) {
  return state.data.companies[symbol];
}

function sliceHistory(history, days = state.range) {
  return history.slice(Math.max(0, history.length - days));
}

function selectedCandles(payload, days = state.range) {
  const source = state.interval === "weekly" ? payload.weeklyHistory : payload.history;
  const count = state.interval === "weekly" ? Math.ceil(days / 5) : days;
  return source.slice(Math.max(0, source.length - count));
}

function pointsToPath(points) {
  return points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join(" ");
}

function buildLinePoints(series, width, height, pad, valueGetter) {
  const values = series.map(valueGetter);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const spread = max - min || 1;
  return series.map((item, index) => {
    const x = pad.left + (index / Math.max(1, series.length - 1)) * (width - pad.left - pad.right);
    const y = pad.top + ((max - valueGetter(item)) / spread) * (height - pad.top - pad.bottom);
    return { x, y };
  });
}

function sparkline(history, color) {
  const width = 260;
  const height = 72;
  const pad = { top: 8, right: 4, bottom: 8, left: 4 };
  const series = sliceHistory(history, 60);
  const points = buildLinePoints(series, width, height, pad, (day) => day.close);
  return `
    <svg class="sparkline" viewBox="0 0 ${width} ${height}" aria-hidden="true">
      <path d="${pointsToPath(points)}" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" />
    </svg>
  `;
}

function chartGrid(width, height, pad, min, max) {
  const rows = 4;
  let output = "";
  for (let i = 0; i <= rows; i += 1) {
    const y = pad.top + (i / rows) * (height - pad.top - pad.bottom);
    const value = max - (i / rows) * (max - min);
    output += `<line class="grid-line" x1="${pad.left}" x2="${width - pad.right}" y1="${y}" y2="${y}" />`;
    output += `<text class="chart-axis" x="${pad.left - 8}" y="${y + 4}" text-anchor="end">${value.toFixed(0)}</text>`;
  }
  return output;
}

function renderCandlestickChart(payload, days = state.range) {
  const width = 920;
  const height = 392;
  const pad = { top: 22, right: 24, bottom: 34, left: 58 };
  const series = selectedCandles(payload, days);
  const highs = series.map((day) => day.high);
  const lows = series.map((day) => day.low);
  const min = Math.min(...lows);
  const max = Math.max(...highs);
  const spread = max - min || 1;
  const yMin = min - spread * 0.08;
  const yMax = max + spread * 0.08;
  const priceBottom = height - pad.bottom - 82;
  const plotWidth = width - pad.left - pad.right;
  const priceHeight = priceBottom - pad.top;
  const yForPrice = (value) => pad.top + ((yMax - value) / (yMax - yMin)) * priceHeight;
  const maxVolume = Math.max(...series.map((day) => day.volume));
  const slot = plotWidth / Math.max(1, series.length);
  const candleWidth = Math.max(2, Math.min(14, slot * 0.58));
  const volumeTop = priceBottom + 18;
  const volumeHeight = height - pad.bottom - volumeTop;
  const candles = series
    .map((day, index) => {
      const x = pad.left + slot * index + slot / 2;
      const openY = yForPrice(day.open);
      const closeY = yForPrice(day.close);
      const highY = yForPrice(day.high);
      const lowY = yForPrice(day.low);
      const rising = day.close >= day.open;
      const color = rising ? "#24724c" : "#b64b43";
      const bodyY = Math.min(openY, closeY);
      const bodyHeight = Math.max(2, Math.abs(openY - closeY));
      const barHeight = (day.volume / maxVolume) * volumeHeight;
      return `
        <line x1="${x.toFixed(2)}" x2="${x.toFixed(2)}" y1="${highY.toFixed(2)}" y2="${lowY.toFixed(2)}" stroke="${color}" stroke-width="1.4" />
        <rect x="${(x - candleWidth / 2).toFixed(2)}" y="${bodyY.toFixed(2)}" width="${candleWidth.toFixed(2)}" height="${bodyHeight.toFixed(2)}" fill="${color}" rx="1.4" />
        <rect x="${(x - candleWidth / 2).toFixed(2)}" y="${(height - pad.bottom - barHeight).toFixed(2)}" width="${candleWidth.toFixed(2)}" height="${barHeight.toFixed(2)}" fill="${color}" opacity="0.28" />
      `;
    })
    .join("");
  const first = series[0];
  const last = series.at(-1);
  const label = state.interval === "weekly" ? "周K" : "日K";
  const grid = chartGrid(width, priceBottom, pad, yMin, yMax);

  return `
    <svg class="main-chart kline-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${payload.meta.cnName}${label}图">
      ${grid}
      <line class="grid-line" x1="${pad.left}" x2="${width - pad.right}" y1="${volumeTop}" y2="${volumeTop}" />
      ${candles}
      <text class="chart-axis" x="${width - pad.right}" y="${pad.top + 2}" text-anchor="end">${label}</text>
      <text class="chart-axis" x="${pad.left}" y="${volumeTop + 14}">Volume</text>
      <text class="chart-axis" x="${pad.left}" y="${height - 8}">${escapeHtml(first.date)}</text>
      <text class="chart-axis" x="${width - pad.right}" y="${height - 8}" text-anchor="end">${escapeHtml(last.date)}</text>
    </svg>
  `;
}

function renderCompareChart(days = state.range) {
  const width = 920;
  const height = 360;
  const pad = { top: 24, right: 28, bottom: 34, left: 58 };
  const normalized = SYMBOLS.map((symbol) => {
    const payload = getCompany(symbol);
    const history = sliceHistory(payload.history, days);
    const base = history[0].close;
    return {
      symbol,
      color: payload.meta.color,
      name: payload.meta.cnName,
      series: history.map((day) => ({ date: day.date, value: ((day.close - base) / base) * 100 }))
    };
  });
  const allValues = normalized.flatMap((item) => item.series.map((day) => day.value));
  const min = Math.min(...allValues);
  const max = Math.max(...allValues);
  const yMin = min - Math.max(2, (max - min) * 0.12);
  const yMax = max + Math.max(2, (max - min) * 0.12);
  const paths = normalized
    .map((item) => {
      const points = buildLinePoints(item.series, width, height, pad, (day) => day.value);
      const last = points.at(-1);
      return `
        <path d="${pointsToPath(points)}" fill="none" stroke="${item.color}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" />
        <text class="chart-axis" x="${last.x - 4}" y="${last.y - 9}" text-anchor="end" fill="${item.color}">${item.symbol}</text>
      `;
    })
    .join("");
  const firstDate = normalized[0].series[0].date;
  const lastDate = normalized[0].series.at(-1).date;

  return `
    <svg class="main-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="三家公司阶段收益对比图">
      ${chartGrid(width, height, pad, yMin, yMax)}
      ${paths}
      <text class="chart-axis" x="${pad.left}" y="${height - 8}">${escapeHtml(firstDate)}</text>
      <text class="chart-axis" x="${width - pad.right}" y="${height - 8}" text-anchor="end">${escapeHtml(lastDate)}</text>
    </svg>
  `;
}

function rangeControls() {
  return `
    <div class="range-controls" aria-label="图表区间">
      ${RANGES.map(
        ([label, days]) => `<button class="range-btn ${state.range === days ? "is-active" : ""}" data-range="${days}" type="button">${label}</button>`
      ).join("")}
    </div>
  `;
}

function intervalControls() {
  return `
    <div class="interval-controls" aria-label="K线周期">
      ${INTERVALS.map(
        ([value, label]) => `<button class="interval-btn ${state.interval === value ? "is-active" : ""}" data-interval="${value}" type="button">${label}</button>`
      ).join("")}
    </div>
  `;
}

function bindRangeControls() {
  document.querySelectorAll(".range-btn").forEach((button) => {
    button.addEventListener("click", () => {
      state.range = Number(button.dataset.range);
      render();
    });
  });
  document.querySelectorAll(".interval-btn").forEach((button) => {
    button.addEventListener("click", () => {
      state.interval = button.dataset.interval;
      render();
    });
  });
}

function renderHero(title, copy, rows = []) {
  els.hero.innerHTML = `
    <div class="hero-inner">
      <div>
        <div class="eyebrow">Daily Market Chronicle</div>
        <h1 class="hero-title">${title}</h1>
        <p class="hero-copy">${copy}</p>
      </div>
      <aside class="hero-meta" aria-label="市场元信息">
        ${rows
          .map(
            (row) => `
              <div class="meta-row">
                <span class="meta-label">${row.label}</span>
                <span class="meta-value">${row.value}</span>
              </div>
            `
          )
          .join("")}
      </aside>
    </div>
  `;
}

function companyCard(payload) {
  const { meta, latest, labels, score } = payload;
  return `
    <article class="company-card" tabindex="0" data-symbol="${meta.symbol}" aria-label="${meta.cnName}分析">
      <div class="card-top">
        <span class="ticker" style="background:${meta.color}">${meta.symbol}</span>
        <span class="pill">${labels.outlook}</span>
      </div>
      <div>
        <h2 class="company-name">${meta.cnName}</h2>
        <div class="price-row">
          <span class="price">${money(latest.close)}</span>
          <strong class="${colorForChange(latest.changePct)}">${signedPercent(latest.changePct)}</strong>
        </div>
      </div>
      ${sparkline(payload.history, meta.color)}
      <div class="pill-row">
        <span class="pill">评分 ${score}/100</span>
        <span class="pill">风险 ${labels.risk}</span>
      </div>
    </article>
  `;
}

function renderOverview() {
  const latestTimeline = state.data.timeline[0];
  renderHero(
    "特斯拉、英伟达、苹果每日股票分析",
    `${latestTimeline.summary} 本站聚合价格、均线、动量、波动率和关键情景，形成每日可复盘的科技股观察记录。`,
    [
      { label: "最新交易日", value: state.data.marketDate },
      { label: "生成时间", value: fmt.date.format(new Date(state.data.generatedAt)) },
      { label: "覆盖股票", value: "TSLA / NVDA / AAPL" },
      { label: "公开属性", value: "静态站点 + JSON API" }
    ]
  );

  els.content.innerHTML = `
    <div class="section-inner">
      <section class="section">
        <div class="section-head">
          <h2 class="section-title">今日总览</h2>
          <p class="section-note">评分综合趋势、动量、波动率和成交量，只代表量化观察强弱，不代表买卖建议。</p>
        </div>
        <div class="company-grid">
          ${SYMBOLS.map((symbol) => companyCard(getCompany(symbol))).join("")}
        </div>
      </section>

      <section class="section">
        <div class="chart-panel">
          <div class="chart-head">
            <h2 class="chart-title">阶段收益对比</h2>
            ${rangeControls()}
          </div>
          ${renderCompareChart()}
        </div>
      </section>

      <section class="section">
        <div class="section-head">
          <h2 class="section-title">最近交易日时间线</h2>
          <p class="section-note">按交易日记录三家公司变化，方便像编年史一样回看市场节奏。</p>
        </div>
        <ol class="timeline-list">
          ${state.data.timeline.map(renderTimelineItem).join("")}
        </ol>
      </section>

      <section class="section">
        <div class="section-head">
          <h2 class="section-title">横向比较</h2>
        </div>
        ${renderComparisonTable()}
      </section>
    </div>
  `;

  document.querySelectorAll(".company-card").forEach((card) => {
    const open = () => {
      location.hash = card.dataset.symbol;
    };
    card.addEventListener("click", open);
    card.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") open();
    });
  });
  bindRangeControls();
}

function renderTimelineItem(item) {
  return `
    <li class="timeline-item">
      <div class="timeline-date">${escapeHtml(item.date)}</div>
      <div>
        <h3>${escapeHtml(item.title)}</h3>
        <p>${escapeHtml(item.summary)}</p>
        <div class="move-strip">
          ${item.moves
            .map((move) => `<span class="pill ${colorForChange(move.changePct)}">${move.symbol} ${signedPercent(move.changePct)}</span>`)
            .join("")}
        </div>
      </div>
    </li>
  `;
}

function renderComparisonTable() {
  return `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>股票</th>
            <th>收盘价</th>
            <th>当日</th>
            <th>1个月</th>
            <th>YTD</th>
            <th>评分</th>
            <th>趋势</th>
            <th>动量</th>
            <th>状态</th>
            <th>风险</th>
          </tr>
        </thead>
        <tbody>
          ${state.data.comparison
            .map(
              (item) => `
                <tr>
                  <td><strong>${item.symbol}</strong> ${item.name}</td>
                  <td>${money(item.close)}</td>
                  <td class="${colorForChange(item.changePct)}">${signedPercent(item.changePct)}</td>
                  <td class="${colorForChange(item.oneMonth)}">${signedPercent(item.oneMonth)}</td>
                  <td class="${colorForChange(item.ytd)}">${signedPercent(item.ytd)}</td>
                  <td>${item.score}/100</td>
                  <td>${item.trendScore}/100</td>
                  <td>${item.momentumScore}/100</td>
                  <td>${item.outlook}</td>
                  <td>${item.risk}</td>
                </tr>
              `
            )
            .join("")}
        </tbody>
      </table>
    </div>
  `;
}

function metricCard(label, value, sub = "") {
  return `
    <article class="metric-card">
      <div class="metric-label">${label}</div>
      <div class="metric-value">${value}</div>
      ${sub ? `<div class="metric-sub">${sub}</div>` : ""}
    </article>
  `;
}

function renderCompany(symbol) {
  const payload = getCompany(symbol);
  const { meta, latest, metrics, labels, score, factorScores } = payload;
  renderHero(
    `
      <span class="company-title-row">
        <span class="ticker" style="background:${meta.color}">${meta.symbol}</span>
        <span>${meta.cnName}</span>
      </span>
    `,
    `<span class="company-copy">${meta.theme}。${labels.nearestLevel}</span>`,
    [
      { label: "最新收盘", value: money(latest.close) },
      { label: "当日变化", value: `<span class="${colorForChange(latest.changePct)}">${signedPercent(latest.changePct)}</span>` },
      { label: "技术状态", value: labels.technical },
      { label: "观察评分", value: `${score}/100` }
    ]
  );

  els.content.innerHTML = `
    <div class="section-inner">
      <section class="section">
        <div class="chart-panel">
          <div class="chart-head">
            <h2 class="chart-title">${meta.cnName}K线与成交量</h2>
            <div class="chart-tools">
              ${intervalControls()}
              ${rangeControls()}
            </div>
          </div>
          ${renderCandlestickChart(payload)}
        </div>
      </section>

      <section class="section">
        <div class="metric-grid">
          ${metricCard("综合评分", `${score}/100`, `${labels.outlook} · 风险 ${labels.risk}`)}
          ${metricCard("趋势分", `${factorScores.trend}/100`, `50日斜率 ${signedPercent(metrics.trendSlope50)}`)}
          ${metricCard("动量分", `${factorScores.momentum}/100`, `MACD柱 ${metrics.macd.histogram.toFixed(2)}`)}
          ${metricCard("风控分", `${factorScores.riskControl}/100`, `ATR ${percent(metrics.atr14Pct)}`)}
          ${metricCard("RSI(14)", metrics.rsi14.toFixed(1), labels.risk === "高" ? "动量或波动需要警惕" : "动量读数处于可观察区间")}
          ${metricCard("布林位置", `${metrics.bollinger.percentB.toFixed(1)}%`, `带宽 ${percent(metrics.bollinger.widthPct)}`)}
          ${metricCard("52周位置", `${metrics.position52w.toFixed(1)}%`, `${money(metrics.low52w)} - ${money(metrics.high52w)}`)}
          ${metricCard("量能Z值", metrics.volumeZScore.toFixed(2), `20日均量 ${compactNumber(metrics.averageVolume20)}`)}
        </div>
      </section>

      <section class="section">
        <div class="section-head">
          <h2 class="section-title">每日分析</h2>
          <p class="section-note">${meta.watch}</p>
        </div>
        <ul class="analysis-list">
          ${payload.analysis.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}
        </ul>
      </section>

      <section class="section">
        <div class="section-head">
          <h2 class="section-title">情景观察</h2>
        </div>
        <div class="scenario-list">
          ${payload.scenarios
            .map(
              (scenario) => `
                <article class="scenario-item">
                  <h3>${escapeHtml(scenario.title)}</h3>
                  <p>${escapeHtml(scenario.text)}</p>
                </article>
              `
            )
            .join("")}
        </div>
      </section>

      <section class="section">
        <div class="section-head">
          <h2 class="section-title">关键指标</h2>
        </div>
        ${renderTechnicalTable(payload)}
      </section>
    </div>
  `;
  bindRangeControls();
}

function renderTechnicalTable(payload) {
  const { metrics, latest } = payload;
  const rows = [
    ["开盘 / 最高 / 最低", `${money(latest.open)} / ${money(latest.high)} / ${money(latest.low)}`],
    ["20日均线", money(metrics.sma20)],
    ["50日均线", money(metrics.sma50)],
    ["200日均线", money(metrics.sma200)],
    ["均线距离", `20日 ${signedPercent(metrics.distanceToSma20)} / 50日 ${signedPercent(metrics.distanceToSma50)} / 200日 ${signedPercent(metrics.distanceToSma200)}`],
    ["EMA(12/26)", `${money(metrics.ema12)} / ${money(metrics.ema26)}`],
    ["MACD", `DIF ${metrics.macd.line.toFixed(2)} / DEA ${metrics.macd.signal.toFixed(2)} / 柱 ${metrics.macd.histogram.toFixed(2)}`],
    ["布林带(20,2)", `上轨 ${money(metrics.bollinger.upper)} / 中轨 ${money(metrics.bollinger.middle)} / 下轨 ${money(metrics.bollinger.lower)}`],
    ["布林带位置", `%B ${metrics.bollinger.percentB.toFixed(1)}% / 带宽 ${percent(metrics.bollinger.widthPct)}`],
    ["ATR(14)", percent(metrics.atr14Pct)],
    ["20日突破距离", `距20日高点 ${signedPercent(metrics.distanceToHigh20)} / 距20日低点 ${signedPercent(metrics.distanceToLow20)}`],
    ["52周区间", `${money(metrics.low52w)} - ${money(metrics.high52w)}`],
    ["52周位置", `${metrics.position52w.toFixed(1)}%`],
    ["最大回撤(52周)", percent(metrics.drawdown52w)],
    ["成交量", `${compactNumber(latest.volume)} / 20日均量 ${compactNumber(metrics.averageVolume20)} / 倍数 ${metrics.volumeRatio20.toFixed(2)}x / Z ${metrics.volumeZScore.toFixed(2)}`],
    ["5日 / 1月 / 3月 / 1年", `${signedPercent(metrics.returns["5D"])} / ${signedPercent(metrics.returns["1M"])} / ${signedPercent(metrics.returns["3M"])} / ${signedPercent(metrics.returns["1Y"])}`]
  ];

  return `
    <div class="table-wrap">
      <table>
        <tbody>
          ${rows.map(([label, value]) => `<tr><th>${label}</th><td>${value}</td></tr>`).join("")}
        </tbody>
      </table>
    </div>
  `;
}

function renderApi() {
  renderHero(
    "公开数据接口",
    "页面数据以静态 JSON 暴露，适合公开托管、二次展示或后续接入你自己的 AI 分析流程。",
    [
      { label: "主数据", value: "/data/market.json" },
      { label: "API 镜像", value: "/api/daily-analysis.json" },
      { label: "更新策略", value: "交易日收盘后" },
      { label: "数据源", value: "Nasdaq" }
    ]
  );

  els.content.innerHTML = `
    <div class="section-inner">
      <section class="section">
        <div class="section-head">
          <h2 class="section-title">Endpoints</h2>
          <p class="section-note">${state.data.disclaimer}</p>
        </div>
        <ul class="api-list">
          <li class="api-row">
            <code>/data/market.json</code>
            <span>站点主数据，包含行情、技术指标、评分、分析文本、情景观察和时间线。</span>
          </li>
          <li class="api-row">
            <code>/api/daily-analysis.json</code>
            <span>公开 API 镜像，内容与主数据一致。</span>
          </li>
          <li class="api-row">
            <code>/api/manifest.json</code>
            <span>接口元信息，包含股票列表、更新时间和免责声明。</span>
          </li>
        </ul>
      </section>
    </div>
  `;
}

function render() {
  if (!state.data) return;
  const view = state.view;
  setActiveTab(view);
  els.status.innerHTML = `最新交易日 ${state.data.marketDate} · 数据生成 ${new Date(state.data.generatedAt).toLocaleString("zh-CN")} · ${state.data.disclaimer}`;
  if (view === "overview") renderOverview();
  else if (view === "api") renderApi();
  else renderCompany(view);
}

function setView(view) {
  state.view = SYMBOLS.includes(view) || view === "api" ? view : "overview";
  setActiveTab(state.view);
  render();
}

async function init() {
  els.tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      location.hash = tab.dataset.view;
    });
  });

  window.addEventListener("hashchange", () => {
    setView(location.hash.replace("#", ""));
  });

  try {
    const response = await fetch("data/market.json", { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    state.data = await response.json();
    setView(location.hash.replace("#", "") || "overview");
  } catch (error) {
    els.status.textContent = `数据加载失败：${error.message}`;
    els.hero.innerHTML = "";
    els.content.innerHTML = "";
  }
}

init();
