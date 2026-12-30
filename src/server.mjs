import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import {
  addActivity, clearDemo, createCandidate, dashboard, deleteCandidate, getCandidate,
  listActivities, listCandidates, openDatabase, updateCandidate, nextDiscoverySearch, discoveryStats,
  parseDiscoveryPrompt, startDiscoveryRun, getDiscoveryRun, addDiscoveryRunResults, confirmDiscoveryResults,
} from "./db.mjs";
import { parseCapture } from "./parser.mjs";
import { parseTabularFile } from "./tabular.mjs";
import { buildPreview, commitImport, FIELD_LABELS } from "./importer.mjs";
import { findCaptureTarget, mergeCapturePatch } from "./capture-merge.mjs";
import { collectSearchResults } from "./discovery.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const PUBLIC = join(ROOT, "public");
const DB_PATH = process.env.PETLINK_DB || join(ROOT, "data", "petlink.db");
const PORT = Number(process.env.PETLINK_PORT || 4318);
const HOST = "127.0.0.1";
const db = openDatabase(DB_PATH);
const previews = new Map();
const MIME = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon",
};

function openUrlExternally(url) {
  if (process.platform === "win32") {
    const candidates = [
      process.env.PETLINK_BROWSER,
      "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
      "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    ].filter(Boolean);
    const browser = candidates.find((candidate) => existsSync(candidate));
    if (!browser) throw new Error("未找到 Edge 或 Chrome，请在 PETLINK_BROWSER 中指定浏览器程序路径");
    const child = spawn(browser, [url], { detached: true, stdio: "ignore", windowsHide: true });
    child.on("error", () => {});
    child.unref();
    return;
  }
  const child = spawn(process.platform === "darwin" ? "open" : "xdg-open", [url], { detached: true, stdio: "ignore" });
  child.on("error", () => {});
  child.unref();
}

function json(res, status, data, extraHeaders = {}) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extraHeaders });
  res.end(JSON.stringify(data));
}

function corsHeaders(req) {
  const origin = req.headers.origin || "";
  return /^chrome-extension:\/\//i.test(origin) || /^http:\/\/(127\.0\.0\.1|localhost):4318$/.test(origin) ? {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "Content-Type, X-PetLink-Client",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Vary": "Origin",
  } : {};
}

async function bodyJson(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 25 * 1024 * 1024) throw new Error("请求超过 25MB 限制");
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new Error("请求内容不是有效的 JSON");
  }
}

function csvCell(value) {
  const text = value == null ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function exportCsv(rows, includeContacts) {
  const columns = [
    ["线索类型", (row) => ({ creator: "宠物博主", leader: "开团团长", scout: "高质感素人" })[row.track]],
    ["名称", (row) => row.name],
    ["平台", (row) => ({ douyin: "抖音", xiaohongshu: "小红书" })[row.platform] || row.platform],
    ["主页链接", (row) => row.profile_url || row.viral_url],
  ];
  if (rows.some((row) => row.track === "creator")) columns.push(
    ["宠物方向", (row) => row.track === "creator" ? row.tags.filter((tag) => ["小型犬", "猫咪"].includes(tag)).join(" / ") : ""],
    ["微信号", (row) => includeContacts && row.track === "creator" && row.contact_authorized ? row.wechat_id : ""],
    ["账号类型", (row) => row.track === "creator" ? ({ live: "直播", affiliate: "挂车", live_and_affiliate: "直播+挂车", unknown: "待确认" })[row.account_type] : ""],
    ["蝉妈妈销售额", (row) => row.track === "creator" ? row.sales_amount : ""],
    ["蝉妈妈带货等级", (row) => row.track === "creator" ? row.sales_level : ""],
  );
  if (rows.some((row) => row.track === "leader")) columns.push(
    ["开团 / 饰品方向", (row) => row.track === "leader" ? row.tags.filter((tag) => ["开团", "宠物饰品", "宠物项圈", "宠物用品"].includes(tag)).join(" / ") : ""],
    ["团长微信", (row) => includeContacts && row.track === "leader" && row.contact_authorized ? row.wechat_id : ""],
  );
  if (rows.some((row) => row.track === "scout")) columns.push(
    ["场景与人物", (row) => row.track === "scout" ? row.tags.filter((tag) => ["高级生活场景", "人物出镜", "美女", "宠物饰品"].includes(tag)).join(" / ") : ""],
    ["爆款视频", (row) => row.track === "scout" ? row.viral_url : ""],
    ["播放 / 互动量", (row) => row.track === "scout" ? row.viral_views : ""],
    ["点赞数", (row) => row.track === "scout" ? row.viral_likes : ""],
    ["素人微信", (row) => includeContacts && row.track === "scout" && row.contact_authorized ? row.wechat_id : ""],
  );
  columns.push(["已建联", (row) => row.contacted ? "是" : "否"], ["备注", (row) => row.notes || ""]);
  const lines = [columns.map(([label]) => csvCell(label)).join(",")];
  for (const row of rows) lines.push(columns.map(([, getter]) => csvCell(getter(row))).join(","));
  return `\uFEFF${lines.join("\r\n")}`;
}

function filterRows(url) {
  let rows = listCandidates(db);
  const track = url.searchParams.get("track");
  const status = url.searchParams.get("status");
  const platform = url.searchParams.get("platform");
  const q = url.searchParams.get("q")?.trim().toLowerCase();
  if (track) rows = rows.filter((row) => row.track === track);
  if (status) rows = rows.filter((row) => row.status === status);
  if (platform) rows = rows.filter((row) => row.platform === platform);
  if (q) rows = rows.filter((row) => `${row.name} ${row.platform_id} ${row.bio} ${row.tags.join(" ")} ${row.region}`.toLowerCase().includes(q));
  const sort = url.searchParams.get("sort") || "priority";
  const sorters = {
    priority: (a, b) => b.priority - a.priority || b.fit.score - a.fit.score,
    fit: (a, b) => b.fit.score - a.fit.score,
    sales: (a, b) => b.sales_amount - a.sales_amount,
    followers: (a, b) => b.follower_count - a.follower_count,
    updated: (a, b) => b.updated_at.localeCompare(a.updated_at),
  };
  return rows.sort(sorters[sort] || sorters.priority);
}

async function api(req, res, url) {
  const headers = corsHeaders(req);
  if (req.method === "OPTIONS") {
    res.writeHead(204, headers);
    return res.end();
  }
  const path = url.pathname;
  if (req.method === "GET" && path === "/api/health") return json(res, 200, { ok: true, app: "宠链", version: "1.4.0", time: new Date().toISOString() }, headers);
  if (req.method === "GET" && path === "/api/dashboard") return json(res, 200, dashboard(db), headers);
  if (req.method === "GET" && path === "/api/candidates") return json(res, 200, { items: filterRows(url) }, headers);
  if (req.method === "GET" && path === "/api/meta") return json(res, 200, { fieldLabels: FIELD_LABELS, extensionPath: join(ROOT, "extension") }, headers);
  if (req.method === "GET" && path === "/api/discover/stats") return json(res, 200, discoveryStats(db, url.searchParams.get("track") || ""), headers);
  if (req.method === "POST" && path === "/api/discover/next") {
    const payload = await bodyJson(req);
    const run = nextDiscoverySearch(db, payload.track);
    if (!run) return json(res, 409, { error: "该分类的预设关键词已经全部查找过，没有重复打开任何搜索。" }, headers);
    return json(res, 200, run, headers);
  }
  if (req.method === "POST" && path === "/api/discover/start") {
    const payload = await bodyJson(req);
    const intent = parseDiscoveryPrompt(payload.prompt, payload.fallbackTrack);
    const run = startDiscoveryRun(db, intent.track, intent.targetCount, intent.prompt, payload.referenceImage);
    if (!run) return json(res, 409, { error: "这个方向的预设关键词已经全部查找过，没有重复打开搜索。" }, headers);
    if (payload.openExternal === true) openUrlExternally(run.searchUrl);
    return json(res, 200, { ...run, openedExternally: payload.openExternal === true }, headers);
  }
  if (req.method === "POST" && path === "/api/discover/run-results") {
    const origin = req.headers.origin || "";
    if (!/^chrome-extension:\/\//i.test(origin)) return json(res, 403, { error: "自动查找结果只接受宠链浏览器助手的请求" }, headers);
    const payload = await bodyJson(req);
    const run = getDiscoveryRun(db, payload.runId);
    if (!run) return json(res, 404, { error: "查找任务不存在或已过期" }, headers);
    if (run.status === "completed") return json(res, 200, { added: 0, duplicate: 0, irrelevant: 0, invalid: 0, run: { ...run, targetCount: run.target_count, foundCount: run.found_count }, completed: true }, headers);
    const collected = collectSearchResults(db, { ...payload, track: run.track, runId: run.id, stage: true, limit: run.target_count - run.found_count, contactAuthorized: false });
    const updated = addDiscoveryRunResults(db, run.id, collected.added);
    let nextSearchUrl = "";
    if (updated.status === "processing") {
      const next = nextDiscoverySearch(db, updated.track);
      if (next) {
        const url = new URL(next.searchUrl);
        url.searchParams.set("pl_run", updated.id);
        url.searchParams.set("pl_target", String(updated.target_count));
        nextSearchUrl = url.toString();
        db.prepare("UPDATE discovery_runs SET search_url = ? WHERE id = ?").run(nextSearchUrl, updated.id);
      }
    }
    return json(res, 200, {
      ...collected,
      run: { ...updated, targetCount: updated.target_count, foundCount: updated.found_count },
      completed: updated.status === "completed", nextSearchUrl,
    }, headers);
  }
  if (req.method === "POST" && path === "/api/discover/confirm-results") {
    const payload = await bodyJson(req);
    const run = getDiscoveryRun(db, payload.runId);
    if (!run) return json(res, 404, { error: "查找任务不存在或已过期" }, headers);
    return json(res, 200, confirmDiscoveryResults(db, run.id), headers);
  }
  if (req.method === "POST" && path === "/api/discover/capture-results") {
    const origin = req.headers.origin || "";
    if (!/^chrome-extension:\/\//i.test(origin)) return json(res, 403, { error: "批量收录仅接受宠链浏览器助手的请求" }, headers);
    return json(res, 200, collectSearchResults(db, await bodyJson(req)), headers);
  }

  const candidateMatch = path.match(/^\/api\/candidates\/([^/]+)$/);
  if (candidateMatch && req.method === "GET") {
    const row = getCandidate(db, candidateMatch[1]);
    return row ? json(res, 200, row, headers) : json(res, 404, { error: "线索不存在" }, headers);
  }
  if (candidateMatch && req.method === "PUT") {
    const row = updateCandidate(db, candidateMatch[1], await bodyJson(req));
    return row ? json(res, 200, row, headers) : json(res, 404, { error: "线索不存在" }, headers);
  }
  if (candidateMatch && req.method === "DELETE") {
    return deleteCandidate(db, candidateMatch[1]) ? json(res, 200, { ok: true }, headers) : json(res, 404, { error: "线索不存在" }, headers);
  }
  const activityMatch = path.match(/^\/api\/candidates\/([^/]+)\/activities$/);
  if (activityMatch && req.method === "GET") return json(res, 200, { items: listActivities(db, activityMatch[1]) }, headers);
  if (activityMatch && req.method === "POST") return json(res, 201, addActivity(db, activityMatch[1], await bodyJson(req)), headers);

  if (req.method === "POST" && path === "/api/candidates") return json(res, 201, createCandidate(db, await bodyJson(req)), headers);
  if (req.method === "POST" && path === "/api/capture") {
    const origin = req.headers.origin || "";
    if (!/^chrome-extension:\/\//i.test(origin) && origin !== `http://${req.headers.host}`) {
      return json(res, 403, { error: "采集接口仅接受本机工作台或宠链浏览器助手请求" }, headers);
    }
    const payload = await bodyJson(req);
    const parsed = parseCapture(payload);
    const meta = parsed._meta;
    delete parsed._meta;
    if (!parsed.source_url) return json(res, 400, { error: "当前页面地址不是可采集的 HTTP(S) 页面" }, { ...headers });
    let existing = null;
    const rows = listCandidates(db);
    existing = findCaptureTarget(rows, parsed);
    if (!existing && payload.existingId) existing = getCandidate(db, payload.existingId);
    let row;
    if (existing) {
      row = updateCandidate(db, existing.id, mergeCapturePatch(existing, parsed, meta));
    } else row = createCandidate(db, parsed);
    return json(res, 200, { candidate: row, meta, merged: Boolean(existing) }, headers);
  }
  if (req.method === "POST" && path === "/api/import/preview") {
    const payload = await bodyJson(req);
    const { rows, format } = parseTabularFile(String(payload.filename || "import.csv"), String(payload.base64 || ""));
    const previewData = buildPreview(rows, { track: payload.track, platform: payload.platform });
    const token = randomUUID();
    previews.set(token, { ...previewData, format, filename: payload.filename, createdAt: Date.now() });
    const { rows: _rows, ...safePreview } = previewData;
    return json(res, 200, { token, ...safePreview, format }, headers);
  }
  if (req.method === "POST" && path === "/api/import/commit") {
    const payload = await bodyJson(req);
    const pending = previews.get(payload.token);
    if (!pending || Date.now() - pending.createdAt > 30 * 60 * 1000) return json(res, 410, { error: "导入预览已过期，请重新选择文件" }, headers);
    const result = commitImport(db, pending, pending.filename || "表格导入", payload.contactAuthorized === true);
    previews.delete(payload.token);
    return json(res, 200, result, headers);
  }
  if (req.method === "POST" && path === "/api/demo/clear") {
    return json(res, 200, { removed: clearDemo(db) }, headers);
  }
  if (req.method === "GET" && path === "/api/export.csv") {
    const rows = filterRows(url);
    const content = exportCsv(rows, url.searchParams.get("contacts") === "1");
    res.writeHead(200, {
      ...headers, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="petlink-report-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    });
    return res.end(content);
  }
  return json(res, 404, { error: "接口不存在" }, headers);
}

async function staticFile(req, res, path) {
  const requested = path === "/" ? "/index.html" : path;
  let decoded;
  try { decoded = decodeURIComponent(requested); } catch { res.writeHead(400); return res.end("Bad request"); }
  const filePath = resolve(PUBLIC, `.${decoded}`);
  if (filePath !== PUBLIC && !filePath.startsWith(PUBLIC + sep)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }
  try {
    const info = await stat(filePath);
    if (!info.isFile()) throw new Error("not a file");
    const content = await readFile(filePath);
    res.writeHead(200, {
      "Content-Type": MIME[extname(filePath)] || "application/octet-stream", "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'self'; img-src 'self' data: https:; style-src 'self'; script-src 'self'; connect-src 'self'",
    });
    res.end(content);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("未找到页面");
  }
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${HOST}:${PORT}`);
    if (url.pathname.startsWith("/api/")) await api(req, res, url);
    else if (req.method === "GET" || req.method === "HEAD") await staticFile(req, res, url.pathname);
    else { res.writeHead(405); res.end("Method not allowed"); }
  } catch (error) {
    console.error(error);
    if (!res.headersSent) json(res, 500, { error: error.message || "服务器内部错误" });
    else res.end();
  }
});

server.listen(PORT, HOST, () => {
  const address = `http://${HOST}:${PORT}`;
  console.log(`\n  宠链工作台已启动：${address}\n  数据文件：${DB_PATH}\n  按 Ctrl+C 停止\n`);
  if (process.argv.includes("--open")) {
    openUrlExternally(address);
  }
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
