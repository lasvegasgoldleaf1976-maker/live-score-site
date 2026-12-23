# 观演评分 · 在线打分网站

一个可直接运行的在线打分网站：给演出打 7 个维度加权分，**现地 / 配信分开**，**可跳过任意维度**，
**雷达图对比**，**所有用户实时看到各选项平均得分**。

无第三方依赖，Node.js 20+。

## 快速开始

```bash
cd score-site
node server.js
# 打开 http://127.0.0.1:4180
```

局域网 / 手机访问：`node server.js --lan`。

## 上线（部署）

> 零基础手把手步骤见 [`DEPLOY.md`](DEPLOY.md)；已打包 `live-score-site-deploy.zip` 可直接上传 GitHub。

服务读取 `PORT`（默认 4180）和 `HOST`（默认 127.0.0.1；部署时设 `HOST=0.0.0.0`）。

### 1) Render（推荐，仓库已带 Blueprint）

1. 把本仓库推送到 GitHub。
2. Render → **New → Blueprint** → 选仓库。仓库根目录的 `render.yaml` 已含 `live-score-site` 服务（`rootDir: score-site`、`startCommand: npm start`、`healthCheckPath: /api/health`）。
3. 部署完成后得到 `https://live-score-site.onrender.com` 之类的地址。
   也可手动 **New → Web Service**：Root Directory=`score-site`，Build Command=`npm install`，Start Command=`npm start`，Health Check=`/api/health`。
4. 环境变量：`NODE_VERSION=22`、`HOST=0.0.0.0`（`PORT` 由平台注入，server 已读）。
5. ⚠️ 免费实例会休眠，且文件系统是临时的：重启 / 重新部署会丢 `data/score-data.json` 的评分。
   要持久化：付费实例 + Persistent Disk，挂载到 `/var/data`，再设 `SCORE_DATA_FILE=/var/data/score-data.json`（server.js 已支持）。

### 2) 任意 Docker 平台（Railway / Fly.io / Koyeb / 自建）

`score-site/Dockerfile` 已写好：

```bash
docker build -t live-score-site .
docker run -p 4180:4180 -v "$PWD/data:/app/data" live-score-site
```

### 3) 自己的 VPS

Node 20+，`node server.js`，前面用 Caddy / Nginx 做 HTTPS 反代。
Nginx 对 SSE 要关缓冲：`proxy_buffering off; proxy_read_timeout 1h;`（响应已带 `X-Accel-Buffering: no`）。
systemd 保活：`ExecStart=/usr/bin/node /path/score-site/server.js`，`Environment=HOST=0.0.0.0`。

### 临时公网分享（不部署）

```bash
cloudflared tunnel --url http://127.0.0.1:4180
```

> 公开后任何人拿到链接都能打分 / 加选项（无登录）。正式公开前建议加管理员口令、限流，告诉我可以加。

## 评分规则

| 维度 | 权重 |
| --- | ---: |
| ① 演出编排 | 15% |
| ② 歌单 | 20% |
| ③ 演出水平 | 20% |
| ④ 活动氛围 | 15% |
| ⑤ 舞台制作 | 10% |
| ⑥ 现场体验 | 5% |
| ⑦ 情感价值 | 15% |
| **合计** | **100%** |

- 每个维度 0–10 分（0.5 一档）。
- **现地**（`live`）/ **配信**（`stream`）是两套独立的评分与统计。
- **跳过**任意维度：该维度记 `null`，不参与计算；单条评分总分 =
  `Σ(得分 × 权重) ÷ Σ(已评维度权重)`（按已评维度重新归一）。
- **平均得分** = 所有有效评分的加权总分的算术平均；维度平均只统计该维度没跳过的评分。
- 同一浏览器再次提交同一「演出 × 模式」会覆盖自己的旧评分（按 `clientId`），不重复计票。

## 页面

- 顶部：网站名、锚点导航。
- Hero：一句话介绍 + 5 个能力标签。
- **开始打分**（`#score`）：内嵌完整评分界面（`#app`）
  - 我的评分：选演出、现地/配信切换、7 维度滑杆 + 「跳过」、实时「预估总分」、提交
  - 全部选项平均得分：排名、现地/配信平均、评分数、维度平均明细
  - 雷达图对比：勾选 2–4 个「选项 × 模式」系列叠加
  - 候选演出：可新增
- 怎么打分（`#howto`）：4 步说明。
- 关于（`#about`）：数据位置与说明。

## TierMaker 插件内嵌版（/tiermaker/）

`/tiermaker/` 是「用插件的模式内嵌到 TierMaker」的页面：

- 上面是 TierMaker 等级表（S/A/B/C/D，拖拽候选演出卡片）
- 下面 `#plugin-mount` 由「观演评分」插件挂载：宿主读 `GET /api/plugins` 的插件清单，
  动态加载 `/plugins/scoreboard/client.js` + `client.css`，调用 `window.TierMakerPlugins.scoreboard.mount()`；
- 插件与网站共用同一套 `/api/scoreboard/*` 数据（同一份平均分、同一 SSE 实时流）
- 首页导航和 Hero 都有「TierMaker 插件版」入口

## 实时平均

`GET /api/scoreboard/events`（SSE）：连接时推一份 `snapshot`，之后每次提交广播最新 `snapshot`；
所有在线页面立即刷新平均分。页面右上角显示「● 实时已连接 / ○ 重连中…」。

## API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 健康检查 |
| GET | `/api/scoreboard/snapshot` | 全量快照：`dimensions`、`modes`、`options`、`stats`、`totalBallots` |
| GET | `/api/scoreboard/events` | SSE，事件 `snapshot` |
| POST | `/api/scoreboard/submit` | `{optionId, mode, scores, voter?, clientId?}`，`scores[dimId] = 0..10 \| null` |
| POST | `/api/scoreboard/options` | `{name}` 新增候选演出 |

`stats[optionId][mode]`：`{count, average, dimensions:{dimId:{average,count,weight}}}`。

## 文件

```
score-site/
├─ server.js                # HTTP 服务：静态页 + API + SSE
├─ lib/scoring.js           # 纯计算：7 维度、权重、加权总分、聚合
├─ public/
│  ├─ index.html            # 网站首页
│  ├─ site.css              # 页面外壳样式
│  ├─ app.js                # 评分界面（复用自 scoreboard 插件客户端）
│  ├─ app.css
│  └─ main.js               # 挂载 #app
│  └─ tiermaker/             # TierMaker 插件内嵌版（/tiermaker/）
│     ├─ index.html
│     ├─ tiermaker.css
│     └─ tiermaker.js        # 读 /api/plugins → 加载并挂载 scoreboard 插件
├─ data/score-data.json     # 3 个示例选项 + 9 条示例评分（可清空）
├─ test/scoring.test.js     # 8 个单元测试
├─ package.json
└─ render.yaml
```

## 测试

```bash
cd score-site
node test/scoring.test.js
```

## 与 tiermaker 插件的关系

上一版的 TierMaker 宿主 + 观演评分插件仍在 `tiermaker/`（`node tiermaker/server.js` → 4180）。
本目录是「做成网站」后的独立网站版：同一套评分界面/接口，去掉 TierMaker 等级表外壳，改为网站首页 + 锚点导航 + 部署配置。
