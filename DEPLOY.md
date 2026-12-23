# 观演评分网站 · 手把手部署指南（零基础）

这份指南只要求你会用浏览器。全程不需要写代码。

## 你要上传的「上线包」

已生成：`live-score-site-deploy.zip`（在仓库根目录）。

把它解压到一个文件夹，里面应该是：

```
server.js
package.json
render.yaml
Dockerfile
README.md
lib/scoring.js
public/index.html
public/app.js
public/app.css
public/site.css
public/main.js
public/tiermaker/index.html
public/tiermaker/tiermaker.css
public/tiermaker/tiermaker.js
data/score-data.json
test/scoring.test.js
```

> 重要：上传时要把**这些文件本身**放在仓库根目录，不要多套一层 `score-site` 文件夹。

---

# 方法 A：Render 免费建站（推荐）

## 第 1 步：注册 GitHub（已有账号可跳过）

1. 浏览器打开 <https://github.com/signup>
2. 填邮箱 → 密码 → 用户名 → 按提示收验证码，完成注册。
3. 已有 GitHub 账号直接去登录：<https://github.com/login>

## 第 2 步：新建一个仓库

1. 打开 <https://github.com/new>
2. **Repository name** 填：`live-score-site`
3. 选 **Public**（公开，免费）
4. 其它不用改，点最下面绿色的 **Create repository**

## 第 3 步：把上线包传上去

1. 新仓库页面中间有一行：**uploading an existing file**，点它
   （找不到就点 **Add file** → **Upload files**）
2. 打开你解压的文件夹，**全选里面的所有文件和文件夹**，拖进网页的上传框
   - 必须能看到 `server.js`、`package.json`、`render.yaml` 在上传列表里
   - `lib/`、`public/`、`data/` 也要在
3. 等文件上传完（下方会显示文件名）
4. 最下方 **Commit changes** 按钮，点它

## 第 4 步：在 Render 建站

1. 打开 <https://render.com> → 点 **Get Started** → 选 **GitHub** → 按提示授权（Authorize）
2. 登录后，点页面右上角 **New +** → **Blueprint**
3. 点 **Connect account** 连接 GitHub → 找到 `live-score-site` → 点 **Connect**
4. 页面会显示识别到 `render.yaml`，名字叫 `live-score-site` → 点 **Apply**
5. 等 1–3 分钟，服务状态变成绿色 **Live**
6. 页面上方会给一个网址，形如：`https://live-score-site-xxxx.onrender.com`
7. 点开它，看到「观演评分 · 在线打分」就是成功了 🎉

> 如果看不到 Blueprint：用 **New + → Web Service** → 选 `live-score-site` 仓库 →
> Root Directory 留空 → Runtime 选 Node → Build Command 填 `npm install` →
> Start Command 填 `npm start` → Health Check Path 填 `/api/health` → 点 Create Web Service。
> 环境变量（Environment）：`NODE_VERSION`=`22`，`HOST`=`0.0.0.0`。

## 第 5 步：检查是否成功

1. 打开 Render 给的网址：能看到「观演评分 · 在线打分」。
2. 选一个演出，打几个分，点「提交评分」→ 平均分数字会变。
3. 把网址发给朋友 / 用手机流量打开：同一份平均分、同一张雷达图。
4. 页面右上角显示「● 实时已连接」= 实时推送正常。

## 常见问题

- **打开很慢（30–60 秒）**：Render 免费实例 15 分钟没人访问会休眠，第一次打开等它醒来。
- **部署报错 No such file package.json**：你把 `score-site` 整个文件夹传上去了，多套了一层。把文件夹里的内容拖到仓库根目录。
- **页面 502 / 一直转圈**：等 1–2 分钟；再不行看 Render 的 Logs，确认 Start Command 是 `npm start`。
- **重启后评分没了**：免费版文件系统是临时的，会清零。想保留数据（要付费）：
  Render 服务 → **Settings → Disks → Add Disk** → Name 填 `data`，Mount Path 填 `/var/data`，Size 1GB →
  **Environment → Add Environment Variable**：`SCORE_DATA_FILE` = `/var/data/score-data.json` → Save。
- **想用自己的域名**：Render 服务 → **Settings → Custom Domain** → 填域名 → 按提示在域名商改 DNS。

---

# 方法 B：不注册任何东西，临时给朋友看（5 分钟）

前提：你的电脑上已经能 `cd score-site && node server.js` 打开 <http://127.0.0.1:4180>。

1. 下载 Cloudflare Tunnel 的 Windows 程序：
   <https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe>
   下载后改名为 `cloudflared.exe`。
2. 在这个文件所在文件夹打开 PowerShell（地址栏输入 `powershell` 回车），运行：
   ```powershell
   .\cloudflared.exe tunnel --url http://127.0.0.1:4180
   ```
3. 等几秒，屏幕上会出现一行 `https://xxxxx.trycloudflare.com` —— 这就是公网地址，发给朋友即可。
4. 这个窗口不要关，电脑不要关机；关掉链接就失效。这是临时的，适合先看效果。

---

# 方法 C：其他平台

- **Railway**：<https://railway.app> → New Project → Deploy from GitHub repo → 选 `live-score-site`；它会自动识别 `npm start`，再设置 `HOST=0.0.0.0`。
- **Docker 平台 / 自己的服务器**：`score-site/Dockerfile` 已写好，`docker build -t live-score-site .` 后 `docker run -p 4180:4180 -v $PWD/data:/app/data live-score-site`。
- **自己的 VPS**：装 Node 20+，`cd score-site && node server.js`，前面用 Caddy/Nginx 反向代理做 HTTPS；
  Nginx 对 SSE 要 `proxy_buffering off; proxy_read_timeout 1h;`。

> 提醒：网站没有登录。公开后任何人拿到链接都能打分、加选项。正式公开前建议加口令/限流——需要的话告诉我，我帮你加。
