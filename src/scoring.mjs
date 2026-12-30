function asArray(value) {
  if (Array.isArray(value)) return value;
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return String(value).split(/[,，]/).map((item) => item.trim()).filter(Boolean);
  }
}

function salesPoints(amount = 0) {
  if (amount >= 1000000) return 22;
  if (amount >= 300000) return 18;
  if (amount >= 100000) return 14;
  if (amount >= 30000) return 9;
  if (amount > 0) return 4;
  return 0;
}

export function scoreCandidate(candidate) {
  const tags = asArray(candidate.tags);
  const text = `${candidate.bio || ""} ${tags.join(" ")} ${candidate.name || ""}`;
  const reasons = [];
  let score = 0;
  const add = (points, reason) => {
    if (points > 0) {
      score += points;
      reasons.push({ points, reason });
    }
  };
  const followers = Number(candidate.follower_count || 0);
  const sales = Number(candidate.sales_amount || 0);

  if (candidate.track === "creator") {
    if (/小型犬|猫咪|宠物/.test(text)) add(28, "宠物内容方向匹配");
    if (/小型犬|狗狗|汪星人|柯基|泰迪|比熊|博美|约克夏|马尔济斯|西高地|猫/.test(text)) add(8, "小型犬或猫咪垂类加分");
    if (candidate.account_type !== "unknown" && candidate.account_type) add(12, "已确认具备带货方式");
    add(salesPoints(sales), sales ? `蝉妈妈销售 ¥${Math.round(sales).toLocaleString("zh-CN")}` : "");
    if (candidate.sales_level) add(10, `带货等级 ${candidate.sales_level}`);
    if (followers >= 1000 && followers <= 500000) add(10, "粉丝量处于中小达人合作区间");
    else if (followers > 500000) add(5, "头部粉丝体量");
    if (candidate.wechat_id && candidate.contact_authorized) add(14, "已有已授权联系方式");
    if (candidate.shop_url) add(5, "已定位抖店达人主页");
  } else if (candidate.track === "leader") {
    if (/开团|团长/.test(text)) add(28, "开团身份明确");
    if (/宠物饰品|项圈|牵引|服饰/.test(text)) add(20, "宠物饰品品类匹配");
    else if (/宠物/.test(text)) add(10, "宠物垂类匹配");
    if (candidate.wechat_id && candidate.contact_authorized) add(26, "已有已授权联系方式");
    if (candidate.profile_url) add(10, "已找到可核验的主页");
    if (["douyin", "xiaohongshu"].includes(candidate.platform)) add(6, "平台在目标范围内");
    if (followers >= 500 && followers <= 200000) add(5, "具备社区开团体量");
  } else {
    if (followers > 0 && followers <= 50000) add(22, "符合素人粉丝量门槛");
    if (/高级生活场景/.test(text)) add(20, "高级生活场景匹配");
    if (/人物出镜|美女|穿搭/.test(text)) add(16, "有人物出镜的爆款潜质");
    if (/宠物饰品|宠物|项圈/.test(text)) add(12, "宠物或饰品内容关联");
    if (candidate.viral_url) add(8, "已保留爆款视频证据");
    const views = Number(candidate.viral_views || 0);
    if (views >= 1000000) add(17, "视频播放表现突出");
    else if (views >= 100000) add(13, "视频达到爆款量级");
    else if (views >= 10000) add(7, "视频互动表现良好");
    if (candidate.wechat_id && candidate.contact_authorized) add(8, "已有已授权联系方式");
  }
  score = Math.min(100, score);
  const grade = score >= 82 ? "S" : score >= 68 ? "A" : score >= 52 ? "B" : "C";
  return { score, grade, reasons: reasons.sort((a, b) => b.points - a.points).slice(0, 4) };
}

export function withScore(candidate) {
  return { ...candidate, fit: scoreCandidate(candidate) };
}
