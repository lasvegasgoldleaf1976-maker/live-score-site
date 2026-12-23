/**
 * 观演评分 · 在线打分网站
 *
 * 无第三方依赖，Node.js 20+。
 *   node server.js        → http://127.0.0.1:4180
 *   node server.js --lan  → 监听 0.0.0.0（同一局域网可访问）
 */

import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

import { DIMENSIONS, MODES, sanitizeScores, buildStats } from "./lib/scoring.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "public");
const DATA_FILE = process.env.SCORE_DATA_FILE
  ? path.resolve(process.env.SCORE_DATA_FILE)
  : path.join(__dirname, "data", "score-data.json");

const PORT = Number(process.env.SCORE_PORT || process.env.PORT || 4180);
const LAN_MODE = process.argv.includes("--lan");
const HOST = process.env.SCORE_HOST || process.env.HOST || (LAN_MODE ? "0.0.0.0" : "127.0.0.1");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml; charset=utf-8",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8"
};

/* --------------------------- data --------------------------- */

function normalizeData(raw) {
  const options = Array.isArray(raw?.options)
    ? raw.options
        .filter((o) => o && typeof o.id === "string" && typeof o.name === "string")
        .map((o) => ({ id: o.id, name: o.name }))
    : [];
  const ballots = Array.isArray(raw?.ballots) ? raw.ballots : [];
  return { version: 1, options, ballots };
}

function loadData() {
  try {
    return normalizeData(JSON.parse(fs.readFileSync(DATA_FILE, "utf8")));
  } catch {
    return { version: 1, options: [], ballots: [] };
  }
}

function saveData() {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  const tmp = `${DATA_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, DATA_FILE);
}

let data = loadData();

function snapshot() {
  return {
    dimensions: DIMENSIONS,
    modes: MODES,
    options: data.options,
    stats: buildStats(data.ballots, data.options),
    totalBallots: data.ballots.length,
    updatedAt: new Date().toISOString()
  };
}

/* --------------------------- http helpers --------------------------- */

function setCommonHeaders(res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
}

function sendJson(res, status, payload) {
  if (res.writableEnded || res.destroyed) return;
  const body = JSON.stringify(payload);
  setCommonHeaders(res);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Length", Buffer.byteLength(body));
  res.end(body);
}

function sendText(res, status, text) {
  if (res.writableEnded || res.destroyed) return;
  setCommonHeaders(res);
  res.statusCode = status;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.end(text);
}

function readJsonBody(req, limit = 128 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error("请求体过大"), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (size === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(Object.assign(new Error("请求体不是合法 JSON"), { statusCode: 400 }));
      }
    });
    req.on("error", reject);
  });
}

/* --------------------------- SSE --------------------------- */

const sseChannels = new Set();

function broadcast(event, payload) {
  const frame = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const channel of sseChannels) {
    try {
      channel.write(frame);
    } catch {
      /* closed; cleaned in close handler */
    }
  }
}

function attachSse(req, res) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no"
  });
  res.write("retry: 2000\n\n");
  res.write(`event: snapshot\ndata: ${JSON.stringify(snapshot())}\n\n`);
  sseChannels.add(res);
  const heartbeat = setInterval(() => {
    try {
      res.write(": ping\n\n");
    } catch {
      /* ignore */
    }
  }, 20_000);
  req.on("close", () => {
    clearInterval(heartbeat);
    sseChannels.delete(res);
  });
}

/* --------------------------- static files --------------------------- */

function serveFile(req, res, filePath) {
  fs.stat(filePath, (error, stats) => {
    if (error || !stats.isFile()) {
      sendText(res, 404, "页面不存在");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    setCommonHeaders(res);
    res.statusCode = 200;
    res.setHeader("Content-Type", MIME_TYPES[ext] ?? "application/octet-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Content-Length", stats.size);
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    fs.createReadStream(filePath).pipe(res);
  });
}

function resolveInside(baseDir, relative) {
  const resolved = path.resolve(baseDir, relative);
  if (resolved !== baseDir && !resolved.startsWith(baseDir + path.sep)) return null;
  if (relative.split(/[\\/]/).some((part) => part.startsWith("."))) return null;
  return resolved;
}

/* --------------------------- routes --------------------------- */

const bad = (res, status, code, message) =>
  sendJson(res, status, { error: { code, message } });

const server = http.createServer(async (req, res) => {
  let url;
  try {
    url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
  } catch {
    sendText(res, 400, "Bad Request");
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    sendText(res, 400, "Bad Request");
    return;
  }

  try {
    if (pathname === "/api/health") {
      sendJson(res, 200, { ok: true, time: new Date().toISOString() });
      return;
    }

    // TierMaker 宿主页的插件清单：观演评分插件（client 复用网站同一份 app.js）
    if (pathname === "/api/plugins" && req.method === "GET") {
      sendJson(res, 200, {
        plugins: [
          {
            id: "scoreboard",
            name: "观演评分",
            version: "1.0.0",
            description: "7 维度加权评分 · 现地 / 配信分开 · 可跳过维度 · 雷达图对比 · 全员实时平均",
            client: "/plugins/scoreboard/client.js",
            styles: "/plugins/scoreboard/client.css"
          }
        ]
      });
      return;
    }

    if (pathname === "/plugins/scoreboard/client.js" && req.method === "GET") {
      serveFile(req, res, path.join(PUBLIC_DIR, "app.js"));
      return;
    }

    if (pathname === "/plugins/scoreboard/client.css" && req.method === "GET") {
      serveFile(req, res, path.join(PUBLIC_DIR, "app.css"));
      return;
    }

    if (pathname === "/api/scoreboard/snapshot" && req.method === "GET") {
      sendJson(res, 200, snapshot());
      return;
    }

    if (pathname === "/api/scoreboard/events" && req.method === "GET") {
      attachSse(req, res);
      return;
    }

    if (pathname === "/api/scoreboard/submit" && req.method === "POST") {
      let body;
      try {
        body = await readJsonBody(req);
      } catch (error) {
        return bad(res, error.statusCode ?? 400, "BAD_BODY", error.message);
      }
      if (!body || typeof body !== "object") body = {};

      const optionId = String(body.optionId ?? "");
      const mode = String(body.mode ?? "");
      if (!data.options.some((o) => o.id === optionId)) {
        return bad(res, 400, "BAD_OPTION", "选项不存在");
      }
      if (!MODES.some((m) => m.id === mode)) {
        return bad(res, 400, "BAD_MODE", "mode 只能是 live（现地）或 stream（配信）");
      }

      const scores = sanitizeScores(body.scores);
      const scoredCount = Object.values(scores).filter((v) => typeof v === "number").length;
      if (scoredCount === 0) {
        return bad(res, 400, "BAD_SCORES", "至少给一个维度打分；其余维度可以跳过");
      }

      const voter = String(body.voter ?? "").trim().slice(0, 30);
      const clientId = String(body.clientId ?? "").trim().slice(0, 80);
      const existing = clientId
        ? data.ballots.find(
            (b) => b.clientId === clientId && b.optionId === optionId && b.mode === mode
          )
        : null;

      if (existing) {
        existing.scores = scores;
        existing.voter = voter;
        existing.updatedAt = new Date().toISOString();
        saveData();
        const snap = snapshot();
        broadcast("snapshot", snap);
        return sendJson(res, 200, {
          ok: true,
          updated: true,
          ballotId: existing.id,
          snapshot: snap
        });
      }

      const ballot = {
        id: crypto.randomUUID(),
        optionId,
        mode,
        scores,
        voter,
        clientId,
        createdAt: new Date().toISOString()
      };
      data.ballots.push(ballot);
      saveData();
      const snap = snapshot();
      broadcast("snapshot", snap);
      sendJson(res, 200, { ok: true, ballotId: ballot.id, snapshot: snap });
      return;
    }

    if (pathname === "/api/scoreboard/options" && req.method === "POST") {
      let body;
      try {
        body = await readJsonBody(req);
      } catch (error) {
        return bad(res, error.statusCode ?? 400, "BAD_BODY", error.message);
      }
      if (!body || typeof body !== "object") body = {};
      const name = String(body.name ?? "").trim();
      if (!name) return bad(res, 400, "BAD_NAME", "演出名称不能为空");
      if (name.length > 60) return bad(res, 400, "BAD_NAME", "演出名称最多 60 个字符");
      if (data.options.some((o) => o.name === name)) {
        return bad(res, 409, "DUPLICATE", "已有同名演出");
      }
      const option = { id: `opt-${crypto.randomBytes(4).toString("hex")}`, name };
      data.options.push(option);
      saveData();
      const snap = snapshot();
      broadcast("snapshot", snap);
      sendJson(res, 200, { ok: true, option, snapshot: snap });
      return;
    }

    if (pathname.startsWith("/api/")) {
      sendJson(res, 404, { error: { code: "NOT_FOUND", message: "接口不存在" } });
      return;
    }

    if (req.method !== "GET" && req.method !== "HEAD") {
      sendText(res, 405, "Method Not Allowed");
      return;
    }

    if (pathname === "/tiermaker") {
      res.writeHead(302, { Location: "/tiermaker/" });
      res.end();
      return;
    }
    if (pathname === "/") pathname = "/index.html";
    else if (pathname.endsWith("/")) pathname += "index.html";
    const filePath = resolveInside(PUBLIC_DIR, pathname.replace(/^\/+/, ""));
    if (!filePath) {
      sendText(res, 403, "Forbidden");
      return;
    }
    serveFile(req, res, filePath);
  } catch (error) {
    console.error("[server] error:", error);
    if (!res.headersSent) sendJson(res, 500, { error: { code: "INTERNAL_ERROR", message: "服务器内部错误" } });
    else if (!res.writableEnded) res.end();
  }
});

server.listen(PORT, HOST, () => {
  console.log(`观演评分 · 在线打分已启动：http://${HOST === "0.0.0.0" ? "127.0.0.1" : HOST}:${PORT}`);
  if (HOST === "0.0.0.0") {
    for (const addresses of Object.values(os.networkInterfaces())) {
      for (const address of addresses ?? []) {
        if ((address.family === "IPv4" || address.family === 4) && !address.internal) {
          console.log(`  局域网: http://${address.address}:${PORT}`);
        }
      }
    }
  }
});

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
