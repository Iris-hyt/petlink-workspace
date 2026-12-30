const PET_WORDS = /宠物|猫咪|猫猫|猫舍|养猫|小猫|喵|小型犬|狗狗|萌犬|汪星人|柯基|泰迪|比熊|博美|约克夏|马尔济斯|西高地|腊肠犬|雪纳瑞/;
const CAT_WORDS = /猫|喵|猫舍|养猫/;
const DOG_WORDS = /小型犬|狗狗|萌犬|柯基|泰迪|比熊|博美|约克夏|马尔济斯|西高地|腊肠|雪纳瑞|汪星人/;
const GROUP_WORDS = /开团|团长|团购|拼团|跟团|宠友团|好物团|返团|选品团/;
const ACCESSORY_WORDS = /项圈|牵引|胸背|饰品|配饰|项链|领巾|口水巾|服饰|穿搭|出门装备/;
const HIGH_END_WORDS = /高级感|高定|质感|氛围感|法式|极简|生活方式|居家美学|下午茶|酒店|度假|咖啡店|餐厅|家居|审美/;
const ON_CAMERA_WORDS = /出镜|本人|女生|美女|模特|穿搭|妆容|颜值|姐姐|女孩/;
const VIRAL_WORDS = /爆款|热门|vlog|日常|挑战|沉浸式|沉浸|测评|开箱/i;

export function normalizeUrl(value = "") {
  try {
    const url = new URL(value.trim());
    if (!["http:", "https:"].includes(url.protocol)) return "";
    url.hash = "";
    const removable = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "share_app_id", "share_link_id", "timestamp", "u_code", "did", "iid", "with_sec_did", "from", "app", "xsec_token", "xsec_source"];
    for (const key of removable) url.searchParams.delete(key);
    return url.toString();
  } catch {
    return "";
  }
}

export function detectPlatform(url = "") {
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (host === "douyin.com" || host.endsWith(".douyin.com") || host.endsWith(".jinritemai.com") || host === "jinritemai.com") return "douyin";
    if (host === "xiaohongshu.com" || host.endsWith(".xiaohongshu.com") || host === "xhslink.com") return "xiaohongshu";
  } catch {}
  return "other";
}

export function parseCompactNumber(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (value == null) return 0;
  let text = String(value).trim().replace(/[,，\s]/g, "");
  if (!text) return 0;
  let multiplier = 1;
  if (/亿$/.test(text)) multiplier = 100000000;
  else if (/万$|w$/i.test(text)) multiplier = 10000;
  text = text.replace(/[万亿wW]/g, "");
  const number = Number.parseFloat(text);
  return Number.isFinite(number) ? Math.round(number * multiplier * 100) / 100 : 0;
}

function firstMatch(text, patterns) {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) return match[1].trim().replace(/[|｜·•].*$/, "").trim();
  }
  return "";
}

export function extractWechat(text = "") {
  // Only labelled, explicitly visible contact details are recognized. The assistant
  // never expands a masked contact control or guesses missing characters.
  const patterns = [
    /(?:微信号?|薇信|V信|绿泡泡)\s*[:：\-]?\s*([A-Za-z][A-Za-z0-9_-]{5,19}|1[3-9]\d{9})/i,
    /(?:vx|wx|wechat)\s*[:：\-]?\s*([A-Za-z][A-Za-z0-9_-]{5,19}|1[3-9]\d{9})/i,
  ];
  return firstMatch(text, patterns);
}

export function redactWechat(text = "") {
  return text.replace(
    /((?:微信号?|薇信|V信|绿泡泡|vx|wx|wechat)\s*[:：\-]?\s*)([A-Za-z][A-Za-z0-9_-]{5,19}|1[3-9]\d{9})/gi,
    "$1[未确认授权，已隐藏]",
  );
}

export function inferTags(text = "") {
  const tags = [];
  const add = (tag) => {
    if (!tags.includes(tag)) tags.push(tag);
  };
  if (PET_WORDS.test(text)) add("宠物");
  if (CAT_WORDS.test(text)) add("猫咪");
  if (DOG_WORDS.test(text)) add("小型犬");
  if (GROUP_WORDS.test(text)) add("开团");
  if (ACCESSORY_WORDS.test(text)) add("宠物饰品");
  if (HIGH_END_WORDS.test(text)) add("高级生活场景");
  if (ON_CAMERA_WORDS.test(text)) add("人物出镜");
  if (VIRAL_WORDS.test(text)) add("内容种草");
  return tags;
}

export function inferAccountType(text = "") {
  const live = /直播带货|直播记录|直播动态|直播精选|直播回放|正在直播|直播中/.test(text);
  const affiliate = /商品橱窗|橱窗带货|好物推荐|带货达人|商品卡|进入橱窗|逛橱窗/.test(text);
  if (live && affiliate) return "live_and_affiliate";
  if (live) return "live";
  if (affiliate) return "affiliate";
  return "unknown";
}

function cleanTitle(title = "", platform = "other") {
  let result = title.trim();
  result = result.replace(/\s*[-_|｜]\s*(抖音|Douyin|小红书|小红书\s*-\s*你的生活兴趣社区).*$/i, "").trim();
  return result.slice(0, 80);
}

export function parseCapture(payload = {}) {
  const rawUrl = normalizeUrl(payload.url || "");
  const platform = payload.platform && ["douyin", "xiaohongshu"].includes(payload.platform)
    ? payload.platform
    : detectPlatform(rawUrl);
  const title = String(payload.title || "").trim();
  const text = String(payload.text || "").slice(0, 120000);
  const combined = `${title}\n${text}`;
  const track = ["creator", "leader", "scout"].includes(payload.track) ? payload.track : "creator";
  const tags = inferTags(combined);
  const authorized = payload.contactAuthorized === true;
  const visibleWechat = extractWechat(combined);
  let isShopPage = false;
  try { isShopPage = /(^|\.)jinritemai\.com$/i.test(new URL(rawUrl).hostname); } catch {}
  const isProfile = !isShopPage && (/\/(?:user|people)\//i.test(rawUrl) || !/\/(?:video|note|explore)\//i.test(rawUrl));
  const nameFromLine = text.split(/\r?\n/).map((line) => line.trim()).find((line) =>
    line.length >= 2 && line.length <= 30 && !/^(作品|推荐|喜欢|关注|粉丝|获赞|搜索|登录|直播|商品橱窗|笔记|收藏)$/.test(line)
  );
  const platformId = firstMatch(combined, [
    /抖音号\s*[:：]?\s*([A-Za-z0-9_.-]+)/i,
    /小红书号\s*[:：]?\s*([A-Za-z0-9_.-]+)/i,
    /达人ID\s*[:：]?\s*([A-Za-z0-9_.-]+)/i,
  ]);
  const followerRaw = firstMatch(combined, [
    /(?:粉丝|粉丝数)\s*[:：]?\s*([\d.,，]+\s*[万亿wW]?)/i,
    /([\d.,，]+\s*[万亿wW]?)\s*粉丝/,
  ]);
  const region = firstMatch(combined, [/\b(?:IP属地|属地|地区)\s*[:：]?\s*([^\n]{2,16})/]);
  const name = String(payload.name || cleanTitle(title, platform) || nameFromLine || "待补充达人名称").slice(0, 80);
  const inferredTrack = track === "creator" && GROUP_WORDS.test(combined) ? "leader" : track;
  let bio = String(payload.bio || "").trim();
  if (!bio && /抖音号\s*[:：]/.test(text) && /(?:获赞|粉丝)/.test(text)) {
    bio = text.split(/\r?\n/).map((line) => line.trim()).filter((line) =>
      line && line !== name && line !== "关注"
      && !/^抖音号\s*[:：]/.test(line)
      && !/^[\d.,，]+\s*(?:万|亿)?获赞$/.test(line)
      && !/^[\d.,，]+\s*(?:万|亿)?粉丝$/.test(line)
    ).join(" ").slice(0, 500);
  }

  return {
    name,
    track: inferredTrack,
    platform,
    profile_url: isProfile ? rawUrl : "",
    platform_id: platformId,
    bio,
    avatar_url: normalizeUrl(payload.avatarUrl || ""),
    region,
    follower_count: parseCompactNumber(followerRaw),
    account_type: inferAccountType(combined),
    tags,
    shop_url: isShopPage ? rawUrl : normalizeUrl(firstMatch(combined, [/(https?:\/\/(?:haohuo\.jinritemai\.com|shop\.douyin\.com)\/[^\s]+)/])),
    wechat_id: authorized ? visibleWechat : "",
    contact_authorized: authorized && Boolean(visibleWechat),
    contact_source: authorized && visibleWechat ? rawUrl : "",
    viral_url: track === "scout" ? rawUrl : "",
    source_url: rawUrl,
    source_note: authorized ? "浏览器助手采集（已确认联系信息授权）" : "浏览器助手采集（页面可见信息）",
    raw_excerpt: authorized ? "" : redactWechat(combined).slice(0, 1200),
    _meta: {
      contactDetected: Boolean(visibleWechat),
      contactStored: authorized && Boolean(visibleWechat),
      isProfile,
    },
  };
}

export const FIELD_ALIASES = {
  name: ["昵称", "达人昵称", "博主昵称", "账号名称", "达人名称", "name", "账号昵称", "作者", "达人"],
  platform: ["平台", "platform"],
  track: ["线索类型", "达人类型", "类型", "track"],
  platform_id: ["抖音号", "达人ID", "达人id", "账号ID", "小红书号", "平台ID", "platform_id", "unique_id", "达人抖音号", "用户ID"],
  profile_url: ["主页链接", "达人主页", "主页地址", "账号链接", "profile_url", "主页", "达人主页链接"],
  follower_count: ["粉丝数", "粉丝数量", "粉丝", "follower_count", "fans", "粉丝总数"],
  sales_amount: ["预估销售额", "销售额", "带货销售额", "总销售额", "GMV", "gmv", "sales_amount", "预估GMV", "成交金额"],
  sales_level: ["带货等级", "达人等级", "带货口碑", "销售等级", "level", "sales_level", "达人带货等级"],
  account_type: ["账号类型", "带货方式", "直播/挂车", "account_type"],
  wechat_id: ["微信号", "微信", "VX", "wechat_id"],
  shop_url: ["抖店主页", "小店主页", "橱窗链接", "shop_url"],
  region: ["地区", "属地", "省份", "region"],
  bio: ["简介", "达人简介", "签名", "bio"],
  viral_url: ["爆款视频", "视频链接", "爆款链接", "viral_url"],
  viral_views: ["播放量", "视频播放量", "点赞量", "互动量", "viral_views"],
  viral_likes: ["点赞数", "点赞量", "点赞", "viral_likes"],
  status: ["跟进状态", "状态", "status"],
};

export function canonicalField(header = "") {
  const clean = String(header).replace(/^\uFEFF/, "").trim().toLowerCase().replace(/\s+/g, "");
  const withoutUnit = clean.replace(/[（(](?:元|万元|人民币|rmb)[）)]$/i, "");
  for (const [field, aliases] of Object.entries(FIELD_ALIASES)) {
    if (aliases.some((alias) => {
      const normalized = alias.toLowerCase().replace(/\s+/g, "");
      return normalized === clean || normalized === withoutUnit;
    })) return field;
  }
  return "";
}

export function normalizeImportRow(row, mapping) {
  const result = {};
  for (const [header, value] of Object.entries(row)) {
    const field = mapping[header] || canonicalField(header);
    if (!field || value == null || String(value).trim() === "") continue;
    result[field] = String(value).trim();
  }
  for (const key of ["follower_count", "sales_amount", "viral_views", "viral_likes"]) {
    if (result[key] != null) result[key] = parseCompactNumber(String(result[key]).replace(/[¥￥元+]/g, ""));
  }
  if (result.platform) {
    const p = result.platform.toLowerCase();
    result.platform = /小红|xiaohong|xhs/.test(p) ? "xiaohongshu" : /抖音|douyin/.test(p) ? "douyin" : p;
  }
  if (result.track) {
    const t = result.track.toLowerCase();
    if (/团长|开团|leader/.test(t)) result.track = "leader";
    else if (/素人|生活|爆款|scout/.test(t)) result.track = "scout";
    else if (/博主|达人|creator|creator/.test(t)) result.track = "creator";
  }
  if (result.account_type) {
    const a = result.account_type.toLowerCase();
    if (/直播.*挂车|直播.*带货.*橱窗|live.*affiliate/.test(a)) result.account_type = "live_and_affiliate";
    else if (/直播|live/.test(a)) result.account_type = "live";
    else if (/挂车|橱窗|带货|affiliate/.test(a)) result.account_type = "affiliate";
    else result.account_type = "unknown";
  }
  if (result.profile_url) result.profile_url = normalizeUrl(result.profile_url) || result.profile_url;
  if (result.shop_url) result.shop_url = normalizeUrl(result.shop_url) || result.shop_url;
  if (result.viral_url) result.viral_url = normalizeUrl(result.viral_url) || result.viral_url;
  return result;
}
