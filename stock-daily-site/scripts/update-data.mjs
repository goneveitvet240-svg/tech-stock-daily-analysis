import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PUBLIC_DIR = path.join(ROOT, "public");
const DATA_DIR = path.join(PUBLIC_DIR, "data");
const API_DIR = path.join(PUBLIC_DIR, "api");
const MARKET_PATH = path.join(DATA_DIR, "market.json");

const COMPANIES = [
  {
    symbol: "TSLA",
    name: "Tesla",
    cnName: "特斯拉",
    exchange: "NASDAQ",
    theme: "电动车、能源存储、自动驾驶与机器人",
    watch: "交付节奏、毛利率、FSD/Robotaxi 商业化、能源业务扩张",
    color: "#c94b43"
  },
  {
    symbol: "NVDA",
    name: "NVIDIA",
    cnName: "英伟达",
    exchange: "NASDAQ",
    theme: "AI 算力、GPU、数据中心与 CUDA 生态",
    watch: "数据中心收入、Blackwell 供给、云厂商资本开支、毛利率",
    color: "#5a8f3e"
  },
  {
    symbol: "AAPL",
    name: "Apple",
    cnName: "苹果",
    exchange: "NASDAQ",
    theme: "消费电子、服务收入、端侧 AI 与生态粘性",
    watch: "iPhone 周期、服务业务、端侧 AI 落地、回购力度",
    color: "#3c6fb6"
  }
];

const SOURCE = {
  name: "Nasdaq Historical Data API",
  url: "https://api.nasdaq.com/api/quote/{SYMBOL}/historical",
  licenseNote: "公开网页接口，站点仅做教育研究和数据展示，不构成投资建议。"
};

function dateToISO(date) {
  return date.toISOString().slice(0, 10);
}

function addDays(date, days) {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function parseUSDate(value) {
  const [month, day, year] = String(value).split("/");
  return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
}

function parseNumber(value) {
  if (value === null || value === undefined) return null;
  const normalized = String(value).replace(/[$,%\s,]/g, "");
  const number = Number(normalized);
  return Number.isFinite(number) ? number : null;
}

function round(value, digits = 2) {
  if (!Number.isFinite(value)) return null;
  return Number(value.toFixed(digits));
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function pct(current, base) {
  if (!Number.isFinite(current) || !Number.isFinite(base) || base === 0) return null;
  return ((current - base) / base) * 100;
}

function avg(values) {
  const valid = values.filter(Number.isFinite);
  if (!valid.length) return null;
  return valid.reduce((sum, value) => sum + value, 0) / valid.length;
}

function stddev(values) {
  const valid = values.filter(Number.isFinite);
  if (!valid.length) return null;
  const mean = avg(valid);
  return Math.sqrt(avg(valid.map((value) => (value - mean) ** 2)));
}

function movingAverage(history, period) {
  if (history.length < period) return null;
  return avg(history.slice(-period).map((day) => day.close));
}

function emaValues(values, period) {
  const result = new Array(values.length).fill(null);
  if (values.length < period) return result;
  let previous = avg(values.slice(0, period));
  result[period - 1] = previous;
  const multiplier = 2 / (period + 1);
  for (let i = period; i < values.length; i += 1) {
    previous = values[i] * multiplier + previous * (1 - multiplier);
    result[i] = previous;
  }
  return result;
}

function latestEma(history, period) {
  const values = emaValues(history.map((day) => day.close), period);
  return values.at(-1);
}

function macd(history) {
  const closes = history.map((day) => day.close);
  const ema12 = emaValues(closes, 12);
  const ema26 = emaValues(closes, 26);
  const macdLineSeries = ema12.map((value, index) =>
    Number.isFinite(value) && Number.isFinite(ema26[index]) ? value - ema26[index] : null
  );
  const compactMacd = macdLineSeries.filter(Number.isFinite);
  const signalSeries = emaValues(compactMacd, 9);
  const line = compactMacd.at(-1);
  const signal = signalSeries.at(-1);
  return {
    line,
    signal,
    histogram: Number.isFinite(line) && Number.isFinite(signal) ? line - signal : null
  };
}

function bollingerBands(history, period = 20, multiplier = 2) {
  if (history.length < period) return { middle: null, upper: null, lower: null, widthPct: null, percentB: null };
  const closes = history.slice(-period).map((day) => day.close);
  const middle = avg(closes);
  const deviation = stddev(closes);
  const upper = middle + multiplier * deviation;
  const lower = middle - multiplier * deviation;
  const latest = history.at(-1).close;
  return {
    middle,
    upper,
    lower,
    widthPct: ((upper - lower) / middle) * 100,
    percentB: ((latest - lower) / (upper - lower)) * 100
  };
}

function rsi(history, period = 14) {
  if (history.length <= period) return null;
  const window = history.slice(-(period + 1));
  let gains = 0;
  let losses = 0;
  for (let i = 1; i < window.length; i += 1) {
    const diff = window[i].close - window[i - 1].close;
    if (diff >= 0) gains += diff;
    else losses += Math.abs(diff);
  }
  const avgGain = gains / period;
  const avgLoss = losses / period;
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

function annualizedVolatility(history, period = 20) {
  if (history.length <= period) return null;
  const slice = history.slice(-(period + 1));
  const returns = [];
  for (let i = 1; i < slice.length; i += 1) {
    returns.push(Math.log(slice[i].close / slice[i - 1].close));
  }
  const mean = avg(returns);
  const variance = avg(returns.map((value) => (value - mean) ** 2));
  return Math.sqrt(variance) * Math.sqrt(252) * 100;
}

function averageTrueRangePct(history, period = 14) {
  if (history.length <= period) return null;
  const slice = history.slice(-period);
  const trueRanges = slice.map((day, index) => {
    const previous = history[history.length - period + index - 1];
    const highLow = day.high - day.low;
    if (!previous) return highLow;
    return Math.max(highLow, Math.abs(day.high - previous.close), Math.abs(day.low - previous.close));
  });
  const latestClose = history.at(-1).close;
  return (avg(trueRanges) / latestClose) * 100;
}

function maxDrawdown(history) {
  let peak = -Infinity;
  let drawdown = 0;
  for (const day of history) {
    peak = Math.max(peak, day.close);
    drawdown = Math.min(drawdown, pct(day.close, peak));
  }
  return drawdown;
}

function returnFromTradingDays(history, days) {
  if (history.length < 2) return null;
  const latest = history.at(-1);
  const index = Math.max(0, history.length - 1 - days);
  return pct(latest.close, history[index].close);
}

function returnYtd(history) {
  const latest = history.at(-1);
  const year = latest.date.slice(0, 4);
  const firstThisYear = history.find((day) => day.date.startsWith(year)) ?? history[0];
  return pct(latest.close, firstThisYear.close);
}

function trendSlope(history, days = 50) {
  if (history.length <= days) return null;
  return pct(history.at(-1).close, history.at(-(days + 1)).close);
}

function volumeZScore(history, period = 20) {
  if (history.length < period) return null;
  const volumes = history.slice(-period).map((day) => day.volume);
  const deviation = stddev(volumes);
  if (!deviation) return 0;
  return (history.at(-1).volume - avg(volumes)) / deviation;
}

function weekStartISO(dateString) {
  const date = new Date(`${dateString}T00:00:00Z`);
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() - day + 1);
  return dateToISO(date);
}

function aggregateWeekly(history) {
  const weeks = [];
  let current = null;
  for (const day of history) {
    const key = weekStartISO(day.date);
    if (!current || current.weekStart !== key) {
      current = {
        weekStart: key,
        date: day.date,
        open: day.open,
        high: day.high,
        low: day.low,
        close: day.close,
        volume: day.volume
      };
      weeks.push(current);
    } else {
      current.date = day.date;
      current.high = Math.max(current.high, day.high);
      current.low = Math.min(current.low, day.low);
      current.close = day.close;
      current.volume += day.volume;
    }
  }
  return weeks;
}

function nearestLevelLabel(latest, metrics) {
  const close = latest.close;
  const distances = [
    ["20日均线", metrics.sma20],
    ["50日均线", metrics.sma50],
    ["200日均线", metrics.sma200],
    ["52周高点", metrics.high52w],
    ["52周低点", metrics.low52w]
  ]
    .filter(([, value]) => Number.isFinite(value))
    .map(([label, value]) => ({ label, distance: pct(close, value) }))
    .sort((a, b) => Math.abs(a.distance) - Math.abs(b.distance));
  const nearest = distances[0];
  if (!nearest) return "关键均线数据不足，先观察成交量和收盘价连续性。";
  const side = nearest.distance >= 0 ? "上方" : "下方";
  return `现价位于${nearest.label}${side} ${Math.abs(nearest.distance).toFixed(2)}%，这是短线最接近的参考位。`;
}

function buildTechnicalLabel(latest, metrics) {
  if (latest.close > metrics.sma50 && latest.close > metrics.sma200 && metrics.sma50 > metrics.sma200) {
    return "多头排列";
  }
  if (latest.close > metrics.sma200 && latest.close < metrics.sma50) {
    return "长期趋势仍在，短线整理";
  }
  if (latest.close < metrics.sma200) {
    return "低于长期均线";
  }
  return "震荡过渡";
}

function buildRiskLabel(metrics) {
  if (metrics.vol20 > 48 || metrics.atr14Pct > 6.5 || metrics.rsi14 > 76 || metrics.drawdown52w < -35 || metrics.bollinger.percentB > 110) {
    return "高";
  }
  if (metrics.vol20 > 30 || metrics.atr14Pct > 4.2 || metrics.rsi14 > 68 || metrics.drawdown52w < -22 || metrics.bollinger.percentB > 95) {
    return "中";
  }
  return "低";
}

function buildFactorScores(latest, metrics) {
  const trend = clamp(
    50 +
      (metrics.distanceToSma20 > 0 ? 8 : -5) +
      (metrics.distanceToSma50 > 0 ? 12 : -8) +
      (metrics.distanceToSma200 > 0 ? 16 : -14) +
      (metrics.sma50 > metrics.sma200 ? 10 : -8) +
      clamp(metrics.trendSlope50, -18, 18),
    0,
    100
  );
  const momentum = clamp(
    50 +
      clamp(metrics.returns["5D"] ?? 0, -10, 10) +
      clamp((metrics.returns["1M"] ?? 0) * 0.8, -14, 14) +
      clamp((metrics.returns["3M"] ?? 0) * 0.35, -16, 16) +
      (metrics.rsi14 >= 45 && metrics.rsi14 <= 65 ? 10 : 0) +
      (metrics.rsi14 > 72 ? -12 : 0) +
      (metrics.rsi14 < 35 ? -10 : 0) +
      (metrics.macd.histogram > 0 ? 8 : -6),
    0,
    100
  );
  const volume = clamp(
    50 +
      (metrics.volumeRatio20 >= 1.25 && latest.changePct > 0 ? 16 : 0) +
      (metrics.volumeRatio20 >= 1.25 && latest.changePct < 0 ? -16 : 0) +
      clamp((metrics.volumeZScore ?? 0) * 8, -18, 18),
    0,
    100
  );
  const riskControl = clamp(
    100 -
      clamp(metrics.vol20 - 18, 0, 45) -
      clamp(metrics.atr14Pct * 3, 0, 28) -
      clamp(Math.abs(Math.min(metrics.drawdown52w, 0)) * 0.55, 0, 26) -
      (metrics.bollinger.percentB > 105 ? 8 : 0),
    0,
    100
  );
  return {
    trend: Math.round(trend),
    momentum: Math.round(momentum),
    volume: Math.round(volume),
    riskControl: Math.round(riskControl)
  };
}

function buildScore(factorScores) {
  return Math.round(
    clamp(
      factorScores.trend * 0.35 +
        factorScores.momentum * 0.25 +
        factorScores.riskControl * 0.22 +
        factorScores.volume * 0.18,
      0,
      100
    )
  );
}

function buildOutlook(score) {
  if (score >= 72) return "偏强跟踪";
  if (score >= 58) return "温和偏多";
  if (score >= 43) return "震荡观察";
  return "防守优先";
}

function buildNarrative(company, history, metrics, score, factorScores) {
  const latest = { ...history.at(-1), changePct: pct(history.at(-1).close, history.at(-2).close) };
  const direction = latest.changePct >= 0 ? "收涨" : "收跌";
  const rsiState = metrics.rsi14 >= 70 ? "偏热" : metrics.rsi14 <= 35 ? "偏冷" : "中性";
  const trend = buildTechnicalLabel(latest, metrics);
  const risk = buildRiskLabel(metrics);
  const volumeText = metrics.volumeRatio20 >= 1.25 ? "成交量明显高于20日均量" : metrics.volumeRatio20 <= 0.8 ? "成交量低于20日均量" : "成交量接近20日均量";
  const scoreText = score >= 58 ? "价格结构对多头更友好" : score <= 42 ? "价格结构需要更多修复" : "价格结构处在等待确认区间";
  const macdText = metrics.macd.histogram >= 0 ? "MACD柱线为正" : "MACD柱线为负";
  const bollText = metrics.bollinger.percentB >= 80 ? "接近布林带上沿" : metrics.bollinger.percentB <= 20 ? "接近布林带下沿" : "位于布林带中部";
  return [
    `${company.cnName}最新收盘 ${latest.close.toFixed(2)} 美元，单日${direction} ${Math.abs(latest.changePct).toFixed(2)}%，${volumeText}。`,
    `趋势结构为「${trend}」：20/50/200日均线分别为 ${metrics.sma20.toFixed(2)}、${metrics.sma50.toFixed(2)}、${metrics.sma200.toFixed(2)} 美元。`,
    `动量读数 RSI(14) 为 ${metrics.rsi14.toFixed(1)}，处于${rsiState}区域；${macdText}，价格${bollText}。`,
    `分项评分：趋势 ${factorScores.trend}/100，动量 ${factorScores.momentum}/100，量能 ${factorScores.volume}/100，风控 ${factorScores.riskControl}/100；20日年化波动率约 ${metrics.vol20.toFixed(1)}%，短线风险评级为「${risk}」。`,
    `观察重点：${company.watch}。当前评分 ${score}/100，${scoreText}。`
  ];
}

function buildScenarios(company, latest, metrics) {
  const upside = Math.min(metrics.high52w, Math.max(metrics.sma20, metrics.sma50) * 1.04);
  const downside = Math.max(metrics.low52w, Math.min(metrics.sma20, metrics.sma50) * 0.96);
  return [
    {
      title: "强势情景",
      text: `若收盘价重新站稳 ${upside.toFixed(2)} 美元附近，且成交量保持在20日均量上方，${company.cnName}的短线趋势确认度会提高。`
    },
    {
      title: "震荡情景",
      text: `若价格围绕20日与50日均线来回切换，市场更可能在等待新的基本面或财报催化。`
    },
    {
      title: "防守情景",
      text: `若跌破 ${downside.toFixed(2)} 美元附近并放量，需重点观察风险偏好是否继续下降。`
    }
  ];
}

function buildCompanyPayload(company, history) {
  const latest = { ...history.at(-1) };
  const previous = history.at(-2);
  latest.change = latest.close - previous.close;
  latest.changePct = pct(latest.close, previous.close);

  const last252 = history.slice(-252);
  const high20 = Math.max(...history.slice(-20).map((day) => day.high));
  const low20 = Math.min(...history.slice(-20).map((day) => day.low));
  const high52w = Math.max(...last252.map((day) => day.high));
  const low52w = Math.min(...last252.map((day) => day.low));
  const bollinger = bollingerBands(history);
  const macdValues = macd(history);
  const metrics = {
    sma20: movingAverage(history, 20),
    sma50: movingAverage(history, 50),
    sma200: movingAverage(history, 200),
    ema12: latestEma(history, 12),
    ema26: latestEma(history, 26),
    rsi14: rsi(history, 14),
    macd: macdValues,
    bollinger,
    vol20: annualizedVolatility(history, 20),
    atr14Pct: averageTrueRangePct(history, 14),
    high20,
    low20,
    high52w,
    low52w,
    drawdown52w: maxDrawdown(last252),
    distanceToSma20: pct(latest.close, movingAverage(history, 20)),
    distanceToSma50: pct(latest.close, movingAverage(history, 50)),
    distanceToSma200: pct(latest.close, movingAverage(history, 200)),
    distanceToHigh20: pct(latest.close, high20),
    distanceToLow20: pct(latest.close, low20),
    distanceToHigh52w: pct(latest.close, high52w),
    distanceToLow52w: pct(latest.close, low52w),
    position52w: ((latest.close - low52w) / (high52w - low52w)) * 100,
    trendSlope50: trendSlope(history, 50),
    averageVolume20: avg(history.slice(-20).map((day) => day.volume)),
    volumeRatio20: latest.volume / avg(history.slice(-20).map((day) => day.volume)),
    volumeZScore: volumeZScore(history, 20),
    returns: {
      "5D": returnFromTradingDays(history, 5),
      "1M": returnFromTradingDays(history, 21),
      "3M": returnFromTradingDays(history, 63),
      YTD: returnYtd(history),
      "1Y": returnFromTradingDays(history, 252)
    }
  };

  const roundedMetrics = Object.fromEntries(
    Object.entries(metrics).map(([key, value]) => {
      if (key === "returns") {
        return [key, Object.fromEntries(Object.entries(value).map(([label, ret]) => [label, round(ret)]))];
      }
      if (key === "macd" || key === "bollinger") {
        return [key, Object.fromEntries(Object.entries(value).map(([label, item]) => [label, round(item)]))];
      }
      return [key, round(value)];
    })
  );

  const factorScores = buildFactorScores(latest, roundedMetrics);
  const score = buildScore(factorScores);
  const risk = buildRiskLabel(roundedMetrics);
  const outlook = buildOutlook(score);
  const weeklyHistory = aggregateWeekly(history);

  return {
    meta: company,
    latest: {
      ...latest,
      close: round(latest.close),
      open: round(latest.open),
      high: round(latest.high),
      low: round(latest.low),
      change: round(latest.change),
      changePct: round(latest.changePct)
    },
    metrics: roundedMetrics,
    labels: {
      technical: buildTechnicalLabel(latest, roundedMetrics),
      risk,
      outlook,
      nearestLevel: nearestLevelLabel(latest, roundedMetrics)
    },
    score,
    factorScores,
    analysis: buildNarrative(company, history, roundedMetrics, score, factorScores),
    scenarios: buildScenarios(company, latest, roundedMetrics),
    history: history.map((day) => ({
      date: day.date,
      open: round(day.open),
      high: round(day.high),
      low: round(day.low),
      close: round(day.close),
      volume: Math.round(day.volume)
    })),
    weeklyHistory: weeklyHistory.map((day) => ({
      weekStart: day.weekStart,
      date: day.date,
      open: round(day.open),
      high: round(day.high),
      low: round(day.low),
      close: round(day.close),
      volume: Math.round(day.volume)
    }))
  };
}

async function fetchNasdaqHistory(symbol) {
  const today = new Date();
  const fromDate = dateToISO(addDays(today, -760));
  const toDate = dateToISO(today);
  const url = `https://api.nasdaq.com/api/quote/${symbol}/historical?assetclass=stocks&fromdate=${fromDate}&todate=${toDate}&limit=1000`;
  const response = await fetch(url, {
    headers: {
      Accept: "application/json, text/plain, */*",
      "Accept-Language": "en-US,en;q=0.9",
      Origin: "https://www.nasdaq.com",
      Referer: `https://www.nasdaq.com/market-activity/stocks/${symbol.toLowerCase()}/historical`,
      "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36"
    }
  });

  if (!response.ok) {
    throw new Error(`Nasdaq returned ${response.status} for ${symbol}`);
  }

  const json = await response.json();
  const rows = json?.data?.tradesTable?.rows;
  if (!Array.isArray(rows) || rows.length < 220) {
    throw new Error(`Nasdaq returned insufficient rows for ${symbol}`);
  }

  return rows
    .map((row) => ({
      date: parseUSDate(row.date),
      close: parseNumber(row.close),
      volume: parseNumber(row.volume),
      open: parseNumber(row.open),
      high: parseNumber(row.high),
      low: parseNumber(row.low)
    }))
    .filter((day) => day.date && [day.open, day.high, day.low, day.close, day.volume].every(Number.isFinite))
    .sort((a, b) => a.date.localeCompare(b.date));
}

async function readExistingData() {
  if (!existsSync(MARKET_PATH)) return null;
  try {
    return JSON.parse(await readFile(MARKET_PATH, "utf8"));
  } catch {
    return null;
  }
}

async function getHistory(company, existingData) {
  try {
    const history = await fetchNasdaqHistory(company.symbol);
    console.log(`Fetched ${company.symbol}: ${history.length} rows, latest ${history.at(-1).date}`);
    return { history, stale: false };
  } catch (error) {
    const fallback = existingData?.companies?.[company.symbol]?.history;
    if (Array.isArray(fallback) && fallback.length > 220) {
      console.warn(`Using existing ${company.symbol} data because fetch failed: ${error.message}`);
      return { history: fallback, stale: true, error: error.message };
    }
    throw error;
  }
}

function buildTimeline(companies) {
  const bySymbol = Object.fromEntries(
    Object.entries(companies).map(([symbol, payload]) => [
      symbol,
      new Map(payload.history.map((day, index) => [day.date, { day, index }]))
    ])
  );
  const dates = [...new Set(Object.values(companies).flatMap((payload) => payload.history.map((day) => day.date)))]
    .sort()
    .slice(-12)
    .reverse();

  return dates.map((date) => {
    const moves = Object.entries(companies)
      .map(([symbol, payload]) => {
        const record = bySymbol[symbol].get(date);
        if (!record || record.index === 0) return null;
        const previous = payload.history[record.index - 1];
        return {
          symbol,
          name: payload.meta.cnName,
          changePct: round(pct(record.day.close, previous.close)),
          close: record.day.close
        };
      })
      .filter(Boolean)
      .sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct));

    const averageChange = round(avg(moves.map((move) => move.changePct)));
    const positives = moves.filter((move) => move.changePct >= 0).length;
    const leader = moves[0];
    let title = "科技三巨头分化";
    if (positives === moves.length) title = "三家公司同步走强";
    if (positives === 0) title = "三家公司同步承压";
    return {
      date,
      title,
      summary: leader
        ? `${leader.name}波动最大，收盘变动 ${leader.changePct >= 0 ? "+" : ""}${leader.changePct.toFixed(2)}%，三家公司平均变动 ${averageChange >= 0 ? "+" : ""}${averageChange.toFixed(2)}%。`
        : "暂无完整行情。",
      moves
    };
  });
}

function buildComparison(companies) {
  return Object.values(companies)
    .map((payload) => ({
      symbol: payload.meta.symbol,
      name: payload.meta.cnName,
      close: payload.latest.close,
      changePct: payload.latest.changePct,
      score: payload.score,
      trendScore: payload.factorScores.trend,
      momentumScore: payload.factorScores.momentum,
      riskControlScore: payload.factorScores.riskControl,
      outlook: payload.labels.outlook,
      risk: payload.labels.risk,
      oneMonth: payload.metrics.returns["1M"],
      ytd: payload.metrics.returns.YTD
    }))
    .sort((a, b) => b.score - a.score);
}

async function main() {
  await mkdir(DATA_DIR, { recursive: true });
  await mkdir(API_DIR, { recursive: true });

  const existingData = await readExistingData();
  const staleSymbols = [];
  const companies = {};

  for (const company of COMPANIES) {
    const { history, stale, error } = await getHistory(company, existingData);
    if (stale) staleSymbols.push({ symbol: company.symbol, reason: error });
    companies[company.symbol] = buildCompanyPayload(company, history);
  }

  const marketDate = Object.values(companies)
    .map((payload) => payload.latest.date)
    .sort()
    .at(-1);

  const payload = {
    version: "1.0.0",
    generatedAt: new Date().toISOString(),
    marketDate,
    timezone: "America/New_York",
    source: SOURCE,
    updatePolicy: "GitHub Actions 在美股交易日收盘后自动更新；也可手动运行 npm run update:data。",
    disclaimer: "本网站内容仅用于学习和研究，不构成投资建议、收益承诺或买卖推荐。",
    staleSymbols,
    companies,
    comparison: buildComparison(companies),
    timeline: buildTimeline(companies)
  };

  const manifest = {
    name: "Tech Stock Daily Analysis",
    generatedAt: payload.generatedAt,
    marketDate: payload.marketDate,
    symbols: COMPANIES.map((company) => company.symbol),
    endpoints: [
      { path: "/data/market.json", description: "站点主数据，包含行情、技术指标、分析文本和时间线。" },
      { path: "/api/daily-analysis.json", description: "公开 JSON API，与主数据保持一致。" },
      { path: "/api/manifest.json", description: "API 元信息。" }
    ],
    disclaimer: payload.disclaimer
  };

  const json = `${JSON.stringify(payload, null, 2)}\n`;
  await writeFile(MARKET_PATH, json, "utf8");
  await writeFile(path.join(API_DIR, "daily-analysis.json"), json, "utf8");
  await writeFile(path.join(API_DIR, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  console.log(`Wrote data for ${payload.marketDate}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
