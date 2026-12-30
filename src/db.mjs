import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { normalizeUrl } from "./parser.mjs";
import { scoreCandidate } from "./scoring.mjs";

const FIELDS = [
  "name", "track", "platform", "profile_url", "platform_id", "bio", "avatar_url", "region",
  "follower_count", "account_type", "tags", "shop_url", "wechat_id", "contact_authorized",
  "contact_source", "sales_amount", "sales_source", "sales_level", "chanmama_url", "viral_url",
  "viral_views", "viral_likes", "status", "priority", "contacted", "notes", "source_url", "source_note",
  "raw_excerpt", "fit_score", "is_demo",
  "added_from_discovery", "added_order",
];
const JSON_FIELDS = new Set(["tags"]);
const NUMBER_FIELDS = new Set(["follower_count", "sales_amount", "viral_views", "viral_likes", "priority", "fit_score", "is_demo", "added_from_discovery"]);
const BOOL_FIELDS = new Set(["contact_authorized", "contacted"]);
const TRACKS = new Set(["creator", "leader", "scout"]);
const PLATFORMS = new Set(["douyin", "xiaohongshu", "other"]);
const ACCOUNT_TYPES = new Set(["live", "affiliate", "live_and_affiliate", "unknown"]);
const STATUSES = new Set(["new", "to_contact", "contacted", "replied", "cooperating", "rejected", "archived"]);

function normalizeTags(value) {
  let tags = value;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      tags = Array.isArray(parsed) ? parsed : value.split(/[,，#\n]/);
    } catch {
      tags = value.split(/[,，#\n]/);
    }
  }
  if (!Array.isArray(tags)) return [];
  return [...new Set(tags.map((item) => String(item).trim()).filter(Boolean))].slice(0, 20);
}

function cleanValue(key, value) {
  if (JSON_FIELDS.has(key)) return JSON.stringify(normalizeTags(value));
  if (BOOL_FIELDS.has(key)) return value === true || value === 1 || value === "1" || value === "是" ? 1 : 0;
  if (NUMBER_FIELDS.has(key)) {
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
  }
  if (["profile_url", "shop_url", "viral_url", "source_url", "avatar_url", "chanmama_url"].includes(key)) {
    return normalizeUrl(String(value || "")) || "";
  }
  return String(value ?? "").trim().slice(0, key === "notes" || key === "raw_excerpt" ? 5000 : 1000);
}

function cleanInput(input = {}, existing = null) {
  const result = {};
  for (const key of FIELDS) {
    if (!(key in input)) continue;
    result[key] = cleanValue(key, input[key]);
  }
  if (!existing) {
    result.name = result.name || "待补充达人名称";
    result.track = TRACKS.has(result.track) ? result.track : "creator";
    result.platform = PLATFORMS.has(result.platform) ? result.platform : "other";
    result.account_type = ACCOUNT_TYPES.has(result.account_type) ? result.account_type : "unknown";
    result.status = STATUSES.has(result.status) ? result.status : "new";
    result.priority = result.priority || 0;
    result.is_demo = result.is_demo ? 1 : 0;
  }
  if ("track" in result && !TRACKS.has(result.track)) delete result.track;
  if ("platform" in result && !PLATFORMS.has(result.platform)) delete result.platform;
  if ("account_type" in result && !ACCOUNT_TYPES.has(result.account_type)) result.account_type = "unknown";
  if ("status" in result && !STATUSES.has(result.status)) delete result.status;
  return result;
}

function hydrate(row) {
  if (!row) return null;
  const candidate = { ...row };
  candidate.tags = normalizeTags(row.tags);
  candidate.contact_authorized = Boolean(row.contact_authorized);
  candidate.contacted = Boolean(row.contacted);
  candidate.is_demo = Boolean(row.is_demo);
  candidate.fit = scoreCandidate(candidate);
  candidate.fit_score = candidate.fit.score;
  return candidate;
}

const DEMO_ROWS = [
  { name: "奶油柯基日记（演示）", track: "creator", platform: "douyin", profile_url: "https://www.douyin.com/user/PETLINK_DEMO_C01", platform_id: "demo_dog_01", bio: "小型犬柯基｜原创宠物用品分享", region: "浙江", follower_count: 38600, account_type: "affiliate", tags: ["宠物", "小型犬", "宠物饰品"], wechat_id: "demo_link_c01", contact_authorized: 1, sales_amount: 368000, sales_source: "蝉妈妈演示导入", sales_level: "Lv.4（演示）", status: "to_contact", priority: 2, is_demo: 1 },
  { name: "软糖和猫（演示）", track: "creator", platform: "douyin", profile_url: "https://www.douyin.com/user/PETLINK_DEMO_C02", platform_id: "demo_cat_02", bio: "一只布偶的精致生活｜猫咪好物测评", region: "上海", follower_count: 128000, account_type: "live_and_affiliate", tags: ["宠物", "猫咪", "宠物饰品"], wechat_id: "demo_link_c02", contact_authorized: 1, sales_amount: 1260000, sales_source: "蝉妈妈演示导入", sales_level: "Lv.6（演示）", status: "contacted", priority: 3, is_demo: 1 },
  { name: "比熊柚柚（演示）", track: "creator", platform: "douyin", profile_url: "https://www.douyin.com/user/PETLINK_DEMO_C03", platform_id: "demo_dog_03", bio: "比熊穿搭与出门装备", region: "广东", follower_count: 8600, account_type: "affiliate", tags: ["宠物", "小型犬", "宠物饰品", "人物出镜"], sales_amount: 68000, sales_source: "蝉妈妈演示导入", sales_level: "Lv.2（演示）", status: "new", priority: 1, is_demo: 1 },
  { name: "猫舍主理人阿梨（演示）", track: "creator", platform: "douyin", profile_url: "https://www.douyin.com/user/PETLINK_DEMO_C04", platform_id: "demo_cat_04", bio: "猫舍日常｜养猫经验｜直播答疑", region: "四川", follower_count: 526000, account_type: "live", tags: ["宠物", "猫咪"], sales_amount: 790000, sales_source: "蝉妈妈演示导入", sales_level: "Lv.5（演示）", status: "new", is_demo: 1 },
  { name: "爪爪选品局（演示）", track: "leader", platform: "douyin", profile_url: "https://www.douyin.com/user/PETLINK_DEMO_L01", platform_id: "demo_leader_01", bio: "宠物团长｜每周开团｜饰品与出门装备", follower_count: 18600, account_type: "unknown", tags: ["宠物", "开团", "宠物饰品"], wechat_id: "demo_leader_l01", contact_authorized: 1, contact_source: "https://www.douyin.com/user/PETLINK_DEMO_L01", status: "replied", priority: 3, is_demo: 1 },
  { name: "小猫生活提案（演示）", track: "leader", platform: "xiaohongshu", profile_url: "https://www.xiaohongshu.com/user/profile/PETLINK_DEMO_L02", platform_id: "demo_xhs_02", bio: "猫咪生活方式｜宠友拼团｜高颜值配饰", follower_count: 9200, account_type: "unknown", tags: ["宠物", "猫咪", "开团", "宠物饰品", "高级生活场景"], wechat_id: "demo_leader_l02", contact_authorized: 1, contact_source: "https://www.xiaohongshu.com/user/profile/PETLINK_DEMO_L02", status: "to_contact", priority: 3, is_demo: 1 },
  { name: "狗狗出门研究所（演示）", track: "leader", platform: "douyin", profile_url: "https://www.douyin.com/user/PETLINK_DEMO_L03", platform_id: "demo_leader_03", bio: "小型犬用品拼团｜牵引与项圈", follower_count: 6500, account_type: "unknown", tags: ["宠物", "小型犬", "开团", "宠物饰品"], wechat_id: "demo_leader_l03", contact_authorized: 1, contact_source: "https://www.douyin.com/user/PETLINK_DEMO_L03", status: "new", priority: 2, is_demo: 1 },
  { name: "毛孩子的衣帽间（演示）", track: "leader", platform: "xiaohongshu", profile_url: "https://www.xiaohongshu.com/user/profile/PETLINK_DEMO_L04", platform_id: "demo_xhs_04", bio: "宠物服饰团购｜原创设计分享", follower_count: 42000, account_type: "unknown", tags: ["宠物", "开团", "宠物饰品", "穿搭"], status: "new", priority: 1, is_demo: 1 },
  { name: "周末法式午后（演示）", track: "scout", platform: "douyin", profile_url: "https://www.douyin.com/user/PETLINK_DEMO_S01", platform_id: "demo_scout_01", bio: "记录真实又松弛的周末", follower_count: 6800, account_type: "unknown", tags: ["高级生活场景", "人物出镜", "宠物饰品", "内容种草"], viral_url: "https://www.douyin.com/video/PETLINK_DEMO_V01", viral_views: 1280000, viral_likes: 76000, notes: "咖啡馆外景，人物抱小型犬，项圈清晰露出（演示记录）", status: "to_contact", priority: 3, is_demo: 1 },
  { name: "一只栗子的日常（演示）", track: "scout", platform: "douyin", profile_url: "https://www.douyin.com/user/PETLINK_DEMO_S02", platform_id: "demo_scout_02", bio: "独居女孩与小狗的极简生活", follower_count: 18600, account_type: "unknown", tags: ["高级生活场景", "人物出镜", "小型犬", "内容种草"], viral_url: "https://www.douyin.com/video/PETLINK_DEMO_V02", viral_views: 386000, viral_likes: 24000, status: "new", priority: 2, is_demo: 1 },
  { name: "今天也要精致出门（演示）", track: "scout", platform: "douyin", profile_url: "https://www.douyin.com/user/PETLINK_DEMO_S03", platform_id: "demo_scout_03", bio: "通勤穿搭｜周末度假｜家有博美", follower_count: 3200, account_type: "unknown", tags: ["高级生活场景", "人物出镜", "小型犬", "宠物饰品", "内容种草"], viral_url: "https://www.douyin.com/video/PETLINK_DEMO_V03", viral_views: 760000, viral_likes: 41000, status: "new", priority: 3, is_demo: 1 },
  { name: "高级感家居切片（演示）", track: "scout", platform: "douyin", profile_url: "https://www.douyin.com/user/PETLINK_DEMO_S04", platform_id: "demo_scout_04", bio: "极简家居与两只长毛猫", follower_count: 43600, account_type: "unknown", tags: ["高级生活场景", "居家美学", "内容种草"], viral_url: "https://www.douyin.com/video/PETLINK_DEMO_V04", viral_views: 215000, viral_likes: 15000, status: "rejected", priority: 0, notes: "未充分露出人物，暂不符合（演示记录）", is_demo: 1 },
];

export function openDatabase(path = ":memory:", options = {}) {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;");
  db.exec(`
    CREATE TABLE IF NOT EXISTS candidates (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, track TEXT NOT NULL DEFAULT 'creator',
      platform TEXT NOT NULL DEFAULT 'other', profile_url TEXT DEFAULT '', platform_id TEXT DEFAULT '',
      bio TEXT DEFAULT '', avatar_url TEXT DEFAULT '', region TEXT DEFAULT '', follower_count REAL DEFAULT 0,
      account_type TEXT NOT NULL DEFAULT 'unknown', tags TEXT DEFAULT '[]', shop_url TEXT DEFAULT '',
      wechat_id TEXT DEFAULT '', contact_authorized INTEGER DEFAULT 0, contact_source TEXT DEFAULT '',
      sales_amount REAL DEFAULT 0, sales_source TEXT DEFAULT '', sales_level TEXT DEFAULT '', chanmama_url TEXT DEFAULT '',
      viral_url TEXT DEFAULT '', viral_views REAL DEFAULT 0, viral_likes REAL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'new', priority INTEGER DEFAULT 0, contacted INTEGER DEFAULT 0, notes TEXT DEFAULT '',
      source_url TEXT DEFAULT '', source_note TEXT DEFAULT '', raw_excerpt TEXT DEFAULT '',
      fit_score INTEGER DEFAULT 0, is_demo INTEGER DEFAULT 0,
      added_from_discovery INTEGER DEFAULT 0, added_order TEXT DEFAULT '',
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_candidates_track ON candidates(track);
    CREATE INDEX IF NOT EXISTS idx_candidates_status ON candidates(status);
    CREATE INDEX IF NOT EXISTS idx_candidates_platform_id ON candidates(platform, platform_id);
    CREATE TABLE IF NOT EXISTS activities (
      id TEXT PRIMARY KEY, candidate_id TEXT NOT NULL, type TEXT NOT NULL, content TEXT DEFAULT '',
      next_followup_at TEXT DEFAULT '', created_at TEXT NOT NULL,
      FOREIGN KEY(candidate_id) REFERENCES candidates(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS discovery_searches (
      id TEXT PRIMARY KEY, track TEXT NOT NULL, platform TEXT NOT NULL, query TEXT NOT NULL,
      search_url TEXT NOT NULL, sequence INTEGER NOT NULL, created_at TEXT NOT NULL,
      UNIQUE(track, platform, query)
    );
    CREATE INDEX IF NOT EXISTS idx_discovery_track ON discovery_searches(track, created_at);
    CREATE TABLE IF NOT EXISTS discovery_runs (
      id TEXT PRIMARY KEY, track TEXT NOT NULL, target_count INTEGER NOT NULL,
      found_count INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'processing',
      search_url TEXT NOT NULL, prompt TEXT DEFAULT '', reference_image TEXT DEFAULT '',
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_discovery_runs_track ON discovery_runs(track, status, updated_at);
    CREATE TABLE IF NOT EXISTS discovery_staged (
      id TEXT PRIMARY KEY, run_id TEXT NOT NULL, track TEXT NOT NULL, keyword TEXT NOT NULL,
      name TEXT NOT NULL, profile_url TEXT NOT NULL, platform_id TEXT DEFAULT '',
      record_json TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
      candidate_id TEXT DEFAULT '', created_at TEXT NOT NULL, confirmed_at TEXT DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_discovery_staged_run ON discovery_staged(run_id, status, created_at);
  `);
  const candidateColumns = db.prepare("PRAGMA table_info(candidates)").all();
  if (!candidateColumns.some((column) => column.name === "contacted")) db.exec("ALTER TABLE candidates ADD COLUMN contacted INTEGER DEFAULT 0");
  if (!candidateColumns.some((column) => column.name === "added_from_discovery")) db.exec("ALTER TABLE candidates ADD COLUMN added_from_discovery INTEGER DEFAULT 0");
  if (!candidateColumns.some((column) => column.name === "added_order")) db.exec("ALTER TABLE candidates ADD COLUMN added_order TEXT DEFAULT ''");
  const count = db.prepare("SELECT COUNT(*) AS count FROM candidates").get().count;
  const seeded = db.prepare("SELECT value FROM settings WHERE key = 'demo_seeded'").get();
  if (options.seed !== false && count === 0 && !seeded) {
    for (const row of DEMO_ROWS) createCandidate(db, row);
    db.prepare("INSERT INTO settings(key, value) VALUES('demo_seeded', '1')").run();
  }
  backfillStagedDiscoveryResults(db);
  return db;
}

function backfillStagedDiscoveryResults(db) {
  for (const track of ["creator", "leader", "scout"]) {
    const run = db.prepare("SELECT * FROM discovery_runs WHERE track = ? ORDER BY updated_at DESC LIMIT 1").get(track);
    if (!run) continue;
    const rows = db.prepare(`
      SELECT * FROM candidates
      WHERE track = ? AND source_note LIKE '平台搜索结果批量收录%' AND created_at >= ?
    `).all(track, run.created_at);
    for (const row of rows) {
      const exists = db.prepare("SELECT 1 FROM discovery_staged WHERE run_id = ? AND candidate_id = ?").get(run.id, row.id);
      if (exists) continue;
      const keyword = String(row.source_note || "").match(/关键词「(.+?)」/)?.[1] || "平台搜索结果";
      db.prepare(`
        INSERT INTO discovery_staged(
          id, run_id, track, keyword, name, profile_url, platform_id,
          record_json, status, candidate_id, created_at, confirmed_at
        ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, '')
      `).run(`legacy-${row.id}`, run.id, track, keyword, row.name, row.profile_url || "", row.platform_id || "", JSON.stringify(row), row.id, row.created_at);
    }
  }
}

export function listCandidates(db) {
  return db.prepare("SELECT * FROM candidates ORDER BY priority DESC, updated_at DESC").all().map(hydrate);
}

export function getCandidate(db, id) {
  return hydrate(db.prepare("SELECT * FROM candidates WHERE id = ?").get(id));
}

export function createCandidate(db, input) {
  const id = input.id || randomUUID();
  const now = new Date().toISOString();
  const data = cleanInput({ ...input, id });
  const keys = Object.keys(data).filter((key) => key !== "id");
  const placeholders = ["id", ...keys, "created_at", "updated_at"].map(() => "?").join(", ");
  db.prepare(`INSERT INTO candidates (${["id", ...keys, "created_at", "updated_at"].join(", ")}) VALUES (${placeholders})`)
    .run(id, ...keys.map((key) => data[key]), now, now);
  return getCandidate(db, id);
}

export function updateCandidate(db, id, patch) {
  const existing = getCandidate(db, id);
  if (!existing) return null;
  const data = cleanInput(patch, existing);
  delete data.id;
  const keys = Object.keys(data);
  if (!keys.length) return existing;
  keys.push("updated_at");
  db.prepare(`UPDATE candidates SET ${keys.map((key) => `${key} = ?`).join(", ")} WHERE id = ?`)
    .run(...keys.map((key) => key === "updated_at" ? new Date().toISOString() : data[key]), id);
  return getCandidate(db, id);
}

export function deleteCandidate(db, id) {
  return db.prepare("DELETE FROM candidates WHERE id = ?").run(id).changes > 0;
}

export function addActivity(db, candidateId, input = {}) {
  if (!getCandidate(db, candidateId)) throw new Error("线索不存在");
  const id = randomUUID();
  const type = ["note", "wechat", "follow_up", "status"].includes(input.type) ? input.type : "note";
  db.prepare("INSERT INTO activities(id, candidate_id, type, content, next_followup_at, created_at) VALUES(?, ?, ?, ?, ?, ?)")
    .run(id, candidateId, type, String(input.content || "").slice(0, 2000), String(input.next_followup_at || ""), new Date().toISOString());
  if (input.status && STATUSES.has(input.status)) updateCandidate(db, candidateId, { status: input.status });
  return db.prepare("SELECT * FROM activities WHERE id = ?").get(id);
}

export function listActivities(db, candidateId = "") {
  if (candidateId) return db.prepare("SELECT * FROM activities WHERE candidate_id = ? ORDER BY created_at DESC").all(candidateId);
  return db.prepare("SELECT a.*, c.name AS candidate_name FROM activities a JOIN candidates c ON c.id = a.candidate_id ORDER BY a.created_at DESC LIMIT 100").all();
}

export function clearDemo(db) {
  const changes = db.prepare("DELETE FROM candidates WHERE is_demo = 1").run().changes;
  db.prepare("INSERT INTO settings(key, value) VALUES('demo_seeded', '1') ON CONFLICT(key) DO UPDATE SET value = '1'").run();
  return changes;
}

const DISCOVERY_PRESETS = {
  creator: [
    ["douyin", "小型犬 博主"], ["douyin", "猫咪 博主"], ["douyin", "柯基 日常 好物"],
    ["douyin", "比熊 穿搭"], ["douyin", "博美 日常"], ["douyin", "约克夏 好物"],
    ["douyin", "马尔济斯 穿搭"], ["douyin", "泰迪 宠物测评"], ["douyin", "西高地 日常"],
    ["douyin", "腊肠犬 好物"], ["douyin", "英短 猫咪好物"], ["douyin", "布偶猫 日常测评"],
    ["douyin", "长毛猫 好物"], ["douyin", "金渐层 日常"], ["douyin", "猫咪 饰品 测评"],
    ["douyin", "小型犬 项圈 穿搭"], ["douyin", "宠物好物推荐 猫"], ["douyin", "宠物好物推荐 小型犬"],
    ["douyin", "精致小狗的一天"], ["douyin", "猫咪开箱 好物"], ["douyin", "狗狗开箱 好物"],
    ["douyin", "萌宠测评 猫咪"], ["douyin", "萌宠测评 狗狗"], ["douyin", "多猫家庭 好物"],
  ],
  leader: [
    ["douyin", "宠物开团团长"], ["douyin", "宠友团 团长"], ["douyin", "宠物拼团 团长"],
    ["douyin", "宠物用品团购 团长"], ["douyin", "宠物饰品开团"], ["douyin", "宠物项圈团购"],
    ["douyin", "狗狗用品开团"], ["douyin", "猫咪用品开团"], ["douyin", "宠物服饰团购"],
    ["douyin", "宠物牵引用品团购"], ["douyin", "宠物好物团"], ["douyin", "宠物选品团"],
    ["douyin", "宠物团长 选品"], ["douyin", "宠物团长 跟团"], ["douyin", "多猫家庭 团长"],
    ["douyin", "猫咪 团长 跟团"], ["douyin", "狗狗 团长 开团"], ["douyin", "宠物团长 测评 选品"],
    ["douyin", "宠物团长 开团好物"], ["douyin", "猫狗用品 团长"], ["douyin", "宠物团长 推荐"],
    ["douyin", "宠物用品团长 跟团"], ["douyin", "宠物跟团 好物"], ["douyin", "萌宠团长 选品"],
    ["douyin", "猫舍主理人 团长"], ["douyin", "宠物穿搭 团长"], ["douyin", "狗狗用品 团长 跟团"],
    ["douyin", "养猫 团长 选品"], ["douyin", "宠物用品跟团 团长"], ["douyin", "宠物团长 开箱"],
    ["douyin", "宠物团长 测评选品"], ["douyin", "狗狗团长 选品"],
    ["douyin", "宠物用品 开团 团长"], ["douyin", "猫狗好物 开团"], ["douyin", "萌宠好物 开团"],
    ["douyin", "宠物用品 团长 团购"], ["douyin", "萌宠用品 团长 跟团"], ["douyin", "猫狗用品 开团"],
    ["douyin", "宠物用品 团长 开团"], ["douyin", "宠物好物 团长 跟团"], ["douyin", "宠物用品 开团 好物"],
    ["douyin", "宠物开团 团长 跟团"],
    ["douyin", "宠物用品团长"], ["douyin", "宠物用品 头部团长"], ["douyin", "宠物用品 团长 团购"],
    ["douyin", "宠物用品 团长 跟团好物"], ["douyin", "宠物用品 开团 团长 选品"], ["douyin", "猫咪用品 团购 团长"],
    ["douyin", "狗狗用品 团购 团长"], ["douyin", "宠物零食 团购 团长"], ["douyin", "宠物玩具 团长 跟团"],
    ["douyin", "宠物用品 好物团长"],
    ["douyin", "宠物 社区团购"], ["douyin", "宠物拼团群"], ["douyin", "宠物用品 拼团群"],
    ["douyin", "宠物团购群"], ["douyin", "宠物用品 福利群"], ["douyin", "宠物用品 快团"],
    ["douyin", "宠物团长 快团团"], ["douyin", "宠物用品 私域团长"], ["douyin", "宠物团长 粉丝群"],
    ["douyin", "宠物用品 团购群"],
    ["xiaohongshu", "宠物饰品开团"], ["xiaohongshu", "宠物项圈团购"], ["xiaohongshu", "宠友团购"],
    ["xiaohongshu", "猫咪用品拼团"], ["xiaohongshu", "狗狗用品团购"], ["xiaohongshu", "宠物团长选品"],
    ["xiaohongshu", "宠物服饰团购"], ["xiaohongshu", "宠物用品开团"], ["xiaohongshu", "宠物拼团团长"],
  ],
  scout: [
    ["douyin", "高级感 养狗 日常"], ["douyin", "氛围感 猫咪 vlog"], ["douyin", "精致小狗的一天"],
    ["douyin", "法式 宠物 生活"], ["douyin", "酒店 小狗 vlog"], ["douyin", "居家美学 猫咪"],
    ["douyin", "美女 养狗 日常"], ["douyin", "通勤穿搭 宠物"], ["douyin", "下午茶 小狗"],
    ["douyin", "极简生活 猫咪"], ["douyin", "周末生活 小狗"], ["douyin", "独居女生 养狗"],
    ["douyin", "高级感 宠物穿搭"], ["douyin", "氛围感 宠物饰品"], ["douyin", "精致养猫生活"],
    ["douyin", "轻奢 宠物日常"], ["douyin", "高颜值 女生 养狗"], ["douyin", "气质美女 猫咪"],
    ["douyin", "法式穿搭 小狗"], ["douyin", "咖啡馆 宠物 vlog"], ["douyin", "度假 狗狗 穿搭"],
    ["douyin", "质感生活 宠物"], ["douyin", "小众饰品 猫咪"], ["douyin", "精致女孩 小狗"],
  ],
};

function discoveryUrl(platform, query, track) {
  const encoded = encodeURIComponent(query);
  if (platform === "xiaohongshu") return `https://www.xiaohongshu.com/search_result?keyword=${encoded}&pl_track=${track}`;
  const videoOriented = /高级感|氛围感|精致小狗|法式|酒店|居家美学|美女|通勤穿搭|下午茶|极简生活|周末生活|独居女生|轻奢|高颜值|气质|咖啡馆|度假|质感生活|小众饰品|精致女孩/.test(query);
  return `https://www.douyin.com/search/${encoded}?${videoOriented ? "" : "type=user&"}pl_track=${track}`;
}

export function nextDiscoverySearch(db, track) {
  if (!DISCOVERY_PRESETS[track]) throw new Error("不支持的查找分类");
  const used = db.prepare("SELECT platform, query FROM discovery_searches WHERE track = ?").all(track);
  const usedKeys = new Set(used.map((row) => `${row.platform}\u0000${row.query}`));
  const next = DISCOVERY_PRESETS[track].find(([platform, query]) => !usedKeys.has(`${platform}\u0000${query}`));
  if (!next) return null;
  const [platform, query] = next;
  const id = randomUUID();
  const now = new Date().toISOString();
  const sequence = db.prepare("SELECT COUNT(*) AS count FROM discovery_searches WHERE track = ?").get(track).count + 1;
  const searchUrl = discoveryUrl(platform, query, track);
  db.prepare("INSERT INTO discovery_searches(id, track, platform, query, search_url, sequence, created_at) VALUES(?, ?, ?, ?, ?, ?, ?)")
    .run(id, track, platform, query, searchUrl, sequence, now);
  return {
    id, track, platform, query, searchUrl, sequence, createdAt: now,
    remaining: DISCOVERY_PRESETS[track].length - sequence,
  };
}

export function stageDiscoveryCandidate(db, item = {}) {
  const id = randomUUID();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO discovery_staged(
      id, run_id, track, keyword, name, profile_url, platform_id,
      record_json, status, candidate_id, created_at, confirmed_at
    ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, 'pending', '', ?, '')
  `).run(
    id, item.runId, item.track, item.keyword || "平台搜索结果",
    item.record?.name || "待补充达人名称", item.record?.profile_url || "",
    item.record?.platform_id || "", JSON.stringify(item.record || {}), now,
  );
  return { id, name: item.record?.name || "待补充达人名称", profile_url: item.record?.profile_url || "", status: "pending" };
}

export function hasStagedDiscoveryDuplicate(db, runId, parsed) {
  if (parsed.profile_url) {
    if (db.prepare("SELECT 1 FROM discovery_staged WHERE run_id = ? AND profile_url = ? LIMIT 1").get(runId, parsed.profile_url)) return true;
  }
  if (parsed.platform_id) {
    if (db.prepare("SELECT 1 FROM discovery_staged WHERE run_id = ? AND lower(platform_id) = lower(?) LIMIT 1").get(runId, parsed.platform_id)) return true;
  }
  return false;
}

export function confirmDiscoveryResults(db, runId) {
  const staged = db.prepare("SELECT * FROM discovery_staged WHERE run_id = ? AND status = 'pending' ORDER BY created_at ASC").all(runId);
  const rows = listCandidates(db);
  const now = new Date().toISOString();
  const result = { confirmed: 0, created: 0, alreadyExisted: 0 };
  for (const [index, item] of staged.entries()) {
    let record;
    try { record = JSON.parse(item.record_json); } catch { record = {}; }
    let candidate = rows.find((row) =>
      (item.profile_url && row.profile_url === item.profile_url)
      || (item.platform_id && row.platform_id && row.platform_id.toLowerCase() === item.platform_id.toLowerCase() && row.platform === record.platform)
    );
    if (!candidate) {
      candidate = createCandidate(db, {
        ...record,
        id: undefined,
        status: "new",
        added_from_discovery: 1,
        added_order: `${item.created_at}-${String(index).padStart(4, "0")}`,
        source_note: record.source_note || `平台搜索结果批量收录 · 关键词「${item.keyword}」· 仅使用结果页公开信息`,
      });
      rows.push(candidate);
      result.created += 1;
    } else {
      candidate = updateCandidate(db, candidate.id, {
        added_from_discovery: 1,
        added_order: `${item.created_at}-${String(index).padStart(4, "0")}`,
      });
      result.alreadyExisted += 1;
    }
    db.prepare("UPDATE discovery_staged SET status = 'added', candidate_id = ?, confirmed_at = ? WHERE id = ?")
      .run(candidate.id, now, item.id);
    result.confirmed += 1;
  }
  return result;
}

export function discoveryStats(db, track = "") {
  if (track) {
    const rows = db.prepare("SELECT * FROM discovery_searches WHERE track = ? ORDER BY sequence DESC").all(track);
    const activeRun = db.prepare("SELECT * FROM discovery_runs WHERE track = ? AND status = 'processing' ORDER BY updated_at DESC LIMIT 1").get(track);
    const lastRun = db.prepare("SELECT * FROM discovery_runs WHERE track = ? ORDER BY updated_at DESC LIMIT 1").get(track);
    const results = lastRun ? db.prepare(`
      SELECT id, name, profile_url, status, candidate_id
      FROM discovery_staged WHERE run_id = ? ORDER BY created_at ASC
    `).all(lastRun.id) : [];
    return {
      used: rows.length, total: DISCOVERY_PRESETS[track]?.length || 0, recent: rows.slice(0, 6),
      activeRun: activeRun || null, lastRun: lastRun || null, results,
    };
  }
  return Object.fromEntries(Object.keys(DISCOVERY_PRESETS).map((key) => [key, discoveryStats(db, key)]));
}

export function parseDiscoveryPrompt(prompt = "", fallbackTrack = "creator") {
  const text = String(prompt || "").trim();
  let track = DISCOVERY_PRESETS[fallbackTrack] ? fallbackTrack : "creator";
  if (/团长|开团|跟团|团购/.test(text)) track = "leader";
  else if (/素人|美女|高质感|高级生活|人物出镜/.test(text)) track = "scout";
  else if (/博主|达人|小型犬|猫咪/.test(text)) track = "creator";
  const countMatch = text.match(/(?:找|需要|想要|目标)?\s*(\d{1,3})\s*(?:位|个|人|名|条)/);
  const targetCount = Math.min(50, Math.max(1, Number(countMatch?.[1]) || 10));
  return { track, targetCount, prompt: text };
}

export function startDiscoveryRun(db, track, requestedCount = 10, prompt = "", referenceImage = "") {
  if (!DISCOVERY_PRESETS[track]) throw new Error("不支持的查找分类");
  const targetCount = Math.min(50, Math.max(1, Math.floor(Number(requestedCount) || 10)));
  const recentCutoff = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  const active = db.prepare("SELECT * FROM discovery_runs WHERE track = ? AND status = 'processing' AND updated_at >= ? ORDER BY updated_at DESC LIMIT 1").get(track, recentCutoff);
  if (active) return { ...active, targetCount: active.target_count, foundCount: active.found_count, searchUrl: active.search_url, resumed: true };
  const search = nextDiscoverySearch(db, track);
  if (!search) return null;
  const id = randomUUID();
  const now = new Date().toISOString();
  const runUrl = new URL(search.searchUrl);
  runUrl.searchParams.set("pl_run", id);
  runUrl.searchParams.set("pl_target", String(targetCount));
  const searchUrl = runUrl.toString();
  db.prepare("INSERT INTO discovery_runs(id, track, target_count, found_count, status, search_url, prompt, reference_image, created_at, updated_at) VALUES(?, ?, ?, 0, 'processing', ?, ?, ?, ?, ?)")
    .run(id, track, targetCount, searchUrl, String(prompt || "").slice(0, 1000), String(referenceImage || "").slice(0, 260), now, now);
  return { id, runId: id, track, targetCount, foundCount: 0, status: "processing", searchUrl, resumed: false, query: search.query, sequence: search.sequence, prompt: String(prompt || "").slice(0, 1000), referenceImage: String(referenceImage || "").slice(0, 260) };
}

export function getDiscoveryRun(db, id) {
  return db.prepare("SELECT * FROM discovery_runs WHERE id = ?").get(id) || null;
}

export function addDiscoveryRunResults(db, id, added) {
  const run = getDiscoveryRun(db, id);
  if (!run) return null;
  const foundCount = Math.min(run.target_count, run.found_count + Math.max(0, Number(added) || 0));
  const status = foundCount >= run.target_count ? "completed" : "processing";
  const now = new Date().toISOString();
  db.prepare("UPDATE discovery_runs SET found_count = ?, status = ?, updated_at = ? WHERE id = ?").run(foundCount, status, now, id);
  return getDiscoveryRun(db, id);
}

export function dashboard(db) {
  const rows = listCandidates(db);
  const count = (predicate) => rows.filter(predicate).length;
  const sum = (predicate, field) => rows.filter(predicate).reduce((total, row) => total + Number(row[field] || 0), 0);
  return {
    total: rows.length,
    creators: count((row) => row.track === "creator"),
    leaders: count((row) => row.track === "leader"),
    scouts: count((row) => row.track === "scout"),
    highFit: count((row) => row.fit.score >= 68 && !["rejected", "archived"].includes(row.status)),
    contactable: count((row) => row.wechat_id && row.contact_authorized),
    contacted: count((row) => ["contacted", "replied", "cooperating"].includes(row.status)),
    replied: count((row) => ["replied", "cooperating"].includes(row.status)),
    cooperating: count((row) => row.status === "cooperating"),
    creatorSales: sum((row) => row.track === "creator", "sales_amount"),
    demo: count((row) => row.is_demo),
    pipeline: Object.fromEntries(["new", "to_contact", "contacted", "replied", "cooperating"].map((status) => [status, count((row) => row.status === status)])),
    recentActivities: listActivities(db).slice(0, 6),
  };
}
