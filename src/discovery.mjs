import { createCandidate, hasStagedDiscoveryDuplicate, listCandidates, stageDiscoveryCandidate } from "./db.mjs";
import { parseCapture } from "./parser.mjs";
import { findCaptureTarget } from "./capture-merge.mjs";

const PET = /宠物|宠友|宠粮|养宠|毛孩子|猫咪|猫猫|小猫|萌猫|养猫|小型犬|狗狗|小狗|萌犬|萌宠|汪星人|柯基|泰迪|比熊|博美|约克夏|马尔济斯|西高地|腊肠|雪纳瑞|吉娃娃|布偶|英短/;
const GROUP_BUY_SIGNAL = /开团|跟团|团购|拼团|好物团|宠友团|选品团|快团团|返团|福利群|专属价|团购价|入圈/;
const GROUP_ORGANIZING = /组建.{0,20}宠友(?:圈|社区)|对接.{0,30}品牌|品牌.{0,30}专属价|粉丝群.{0,20}(?:拼团|团购)/;
const RECRUITMENT_ONLY = /找团长|招募团长|团长招募|团长合作|团长入驻|寻求团长合作|对接团长/;
const LEADER_EXCLUDE = /供应|批发|源头工厂|源头厂家|厂家|工厂|官方|旗舰|有限公司|公司|医院|会所|服务商|招商|加盟|配送仓|仓储|同城配送|快递|连锁|百货|用品店|便利店|超市|宠物店|门店|美容|培训|医疗|殡葬|救助|领养|寻宠|旅行团|本地团购|全国宠物服务|活体报/;
const PET_PRODUCT_LEADER = /宠物[^。；\n]{0,18}(?:用品|好物|全品类)[^。；\n]{0,8}团长|宠物用品[^。；\n]{0,12}(?:头部|专属)?团长|(?:头部|专属)团长/;
const CREATOR_EXCLUDE = /AI比熊|AI宠物|虚拟宠物|数字人|只卖|专卖|官方号|旗舰店|源头工厂|批发|一件代发|宠物用品店|穿搭小铺|直播带货/;

export function isRelevantDiscovery(track, text = "", accountName = "", accountBio = "") {
  const bio = String(accountBio || "").trim();
  if (!PET.test(`${text} ${bio}`)) return false;
  if (track === "leader") {
    if (LEADER_EXCLUDE.test(text)) return false;
    if (/^(?:团长|宠物团长|团长宠物|宠物用品团购|宠物用品好价拼团)$/.test(String(accountName).trim())) return false;
    // The display name is never evidence. The public bio itself must show a
    // pet focus and a real group-buy/organizing behaviour.
    return PET.test(bio) && (GROUP_BUY_SIGNAL.test(bio) || GROUP_ORGANIZING.test(bio) || PET_PRODUCT_LEADER.test(bio)) && !RECRUITMENT_ONLY.test(`${text} ${bio}`);
  }
  if (track === "creator") {
    if (CREATOR_EXCLUDE.test(`${accountName} ${bio}`)) return false;
    if (/40斤|大骨架|巨型贵宾|大型犬/.test(bio)) return false;
    return PET.test(bio);
  }
  if (track === "scout" && !PET.test(bio)) return false;
  return true;
}

export function collectSearchResults(db, payload = {}) {
  const track = ["creator", "leader", "scout"].includes(payload.track) ? payload.track : "creator";
  const items = Array.isArray(payload.items) ? payload.items.slice(0, 50) : [];
  const keyword = String(payload.keyword || "平台搜索结果").slice(0, 100);
  const limit = Math.min(50, Math.max(1, Number(payload.limit) || 50));
  const rows = listCandidates(db);
  const staged = payload.stage === true;
  const runId = String(payload.runId || "");
  const result = { added: 0, duplicate: 0, irrelevant: 0, invalid: 0, candidates: [] };

  for (const item of items) {
    const text = String(item?.text || "").slice(0, 5000);
    const parsed = parseCapture({
      url: item?.url, title: item?.title || text.split(/\r?\n/)[0] || "", text,
      name: item?.name || "", track, platform: item?.platform || "", contactAuthorized: payload.contactAuthorized === true,
    });
    delete parsed._meta;
    if (!parsed.profile_url || !/\/(?:user|profile)\//i.test(parsed.profile_url)) {
      result.invalid += 1;
      continue;
    }
    const relevanceText = `${parsed.name} ${parsed.bio} ${parsed.tags.join(" ")}`;
    if (!isRelevantDiscovery(track, relevanceText, parsed.name, parsed.bio)) {
      result.irrelevant += 1;
      continue;
    }
    if (findCaptureTarget(rows, parsed)) {
      result.duplicate += 1;
      continue;
    }
    if (staged && runId && hasStagedDiscoveryDuplicate(db, runId, parsed)) {
      result.duplicate += 1;
      continue;
    }
    const record = {
      ...parsed,
      status: "new",
      source_note: `平台搜索结果批量收录 · 关键词「${keyword}」· 仅使用结果页公开信息`,
    };
    const created = staged && runId
      ? stageDiscoveryCandidate(db, { runId, track, keyword, record })
      : createCandidate(db, record);
    if (!(staged && runId)) rows.push(created);
    result.added += 1;
    result.candidates.push({ id: created.id, name: created.name, profile_url: created.profile_url });
    if (result.added >= limit) break;
  }
  return result;
}
