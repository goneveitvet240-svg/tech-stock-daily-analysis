# Tech Stock Daily

一个可公开托管的静态网站，用于展示特斯拉、英伟达、苹果的每日股票分析。

## 功能

- 特斯拉、英伟达、苹果每日行情分析
- 个股日K / 周K 切换，包含成交量柱
- 综合评分和趋势、动量、量能、风控分项评分
- RSI、MACD、布林带、ATR、均线距离、52周位置、成交量 Z-score 等指标
- 静态 JSON API，适合公开访问和二次开发

## 本地运行

```bash
cd stock-daily-site
npm run dev
```

打开 `http://localhost:4173`。

## 更新数据

```bash
cd stock-daily-site
npm run update:data
```

脚本会从 Nasdaq 公开历史行情接口拉取近两年日线，自动聚合周线，并生成：

- `public/data/market.json`
- `public/api/daily-analysis.json`
- `public/api/manifest.json`

## 公开部署

推荐使用 GitHub Pages：

1. 将整个仓库推送到 GitHub。
2. 在仓库 Settings -> Pages 中选择 GitHub Actions。
3. 保持仓库为 Public。
4. workflow 会在交易日收盘后自动构建并发布 `stock-daily-site/public`。

也可以把 `stock-daily-site/public` 直接部署到 Netlify、Vercel 或任意静态托管服务。

## 免责声明

本网站内容仅用于学习和研究，不构成投资建议、收益承诺或买卖推荐。
