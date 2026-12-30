import test from "node:test";
import assert from "node:assert/strict";
import {
  addActivity, clearDemo, createCandidate, dashboard, discoveryStats, getCandidate, listActivities,
  addDiscoveryRunResults, confirmDiscoveryResults, getDiscoveryRun, nextDiscoverySearch, openDatabase,
  parseDiscoveryPrompt, startDiscoveryRun, updateCandidate,
} from "../src/db.mjs";
import { buildPreview, commitImport } from "../src/importer.mjs";
import { scoreCandidate } from "../src/scoring.mjs";
import { collectSearchResults, isRelevantDiscovery } from "../src/discovery.mjs";

test("recommendation score rewards complete high-intent creator evidence", () => {
  const fit = scoreCandidate({
    track: "creator", name: "柯基日记", bio: "小型犬柯基", tags: ["宠物", "小型犬", "宠物饰品"],
    follower_count: 18000, account_type: "affiliate", sales_amount: 380000, sales_level: "Lv.4",
    wechat_id: "confirmed_demo", contact_authorized: true,
  });
  assert.ok(fit.score >= 82);
  assert.equal(fit.grade, "S");
  assert.ok(fit.reasons.length >= 3);
});

test("Chanmama-style import merges by platform id and preserves relationship fields", () => {
  const db = openDatabase(":memory:", { seed: false });
  const original = createCandidate(db, {
    name: "饼干与猫", track: "creator", platform: "douyin", platform_id: "cookie_cat",
    profile_url: "https://www.douyin.com/user/cookie", wechat_id: "confirmed_cookie", contact_authorized: true,
    status: "contacted", notes: "已寄样", tags: ["猫咪"],
  });
  const preview = buildPreview([
    { 达人昵称: "饼干与猫", 抖音号: "cookie_cat", 粉丝数: "3.6万", 预估销售额: "￥286,000", 带货等级: "Lv.5" },
    { 达人昵称: "新博主", 抖音号: "new_creator", 主页链接: "https://www.douyin.com/user/new", 粉丝数: "6800", 预估销售额: "4.2万", 带货等级: "Lv.2" },
  ], { track: "creator", platform: "douyin" });
  assert.equal(preview.validRows, 2);
  assert.equal(preview.recognizedCount, 6);
  const result = commitImport(db, { ...preview, format: "xlsx" }, "蝉妈妈12月.xlsx", false);
  assert.deepEqual({ added: result.added, updated: result.updated }, { added: 1, updated: 1 });
  const merged = getCandidate(db, original.id);
  assert.equal(merged.sales_amount, 286000);
  assert.equal(merged.sales_level, "Lv.5");
  assert.equal(merged.sales_source, "蝉妈妈12月.xlsx");
  assert.equal(merged.wechat_id, "confirmed_cookie");
  assert.equal(merged.status, "contacted");
  assert.equal(merged.notes, "已寄样");
  assert.equal(listActivities(db).length, 0);
  db.close();
});

test("activities update status, dashboard totals update, and demo clearing is scoped", () => {
  const db = openDatabase(":memory:", { seed: true });
  assert.equal(dashboard(db).demo, 12);
  const row = listActivities(db).length ? null : db.prepare("SELECT id FROM candidates ORDER BY created_at LIMIT 1").get();
  addActivity(db, row.id, { type: "wechat", content: "首次沟通", status: "replied" });
  assert.equal(getCandidate(db, row.id).status, "replied");
  assert.equal(listActivities(db, row.id).length, 1);
  createCandidate(db, { name: "真实线索", is_demo: 0 });
  const removed = clearDemo(db);
  assert.equal(removed, 12);
  assert.equal(dashboard(db).total, 1);
  db.close();
});

test("updating an authorised contact can explicitly revoke authorisation", () => {
  const db = openDatabase(":memory:", { seed: false });
  const row = createCandidate(db, { name: "团长", track: "leader", wechat_id: "leader_demo", contact_authorized: true });
  assert.equal(row.contact_authorized, true);
  const updated = updateCandidate(db, row.id, { contact_authorized: false });
  assert.equal(updated.contact_authorized, false);
  assert.equal(updated.wechat_id, "leader_demo");
  db.close();
});

test("generic enrichment never replaces an existing authorised contact", () => {
  const db = openDatabase(":memory:", { seed: false });
  const original = createCandidate(db, {
    name: "团长小橘", track: "leader", platform: "douyin", platform_id: "orange_leader",
    wechat_id: "confirmed_orange", contact_authorized: true, source_note: "人工确认",
  });
  const preview = buildPreview([{ 昵称: "团长小橘", 抖音号: "orange_leader", 微信号: "unconfirmed_file_contact" }], { track: "leader", platform: "douyin" });
  commitImport(db, preview, "外部名单.csv", false);
  const merged = getCandidate(db, original.id);
  assert.equal(merged.wechat_id, "confirmed_orange");
  assert.equal(merged.contact_authorized, true);
  db.close();
});

test("each category issues unused discovery keywords until its presets are exhausted", () => {
  const db = openDatabase(":memory:", { seed: false });
  const first = nextDiscoverySearch(db, "creator");
  const second = nextDiscoverySearch(db, "creator");
  assert.notEqual(first.query, second.query);
  assert.equal(first.sequence, 1);
  assert.equal(second.sequence, 2);
  assert.match(first.searchUrl, /pl_track=creator/);
  assert.equal(discoveryStats(db, "creator").used, 2);
  for (let i = 2; i < 24; i += 1) assert.ok(nextDiscoverySearch(db, "creator"));
  assert.equal(nextDiscoverySearch(db, "creator"), null);
  db.close();
});

test("search-page collection filters wrong categories and never inserts an existing profile twice", () => {
  const db = openDatabase(":memory:", { seed: false });
  const card = {
    url: "https://www.douyin.com/user/MS4wLjABAAAA_real_demo_creator",
    name: "小乐乐的一天", title: "小乐乐的一天",
    text: "小乐乐的一天\n关注\n抖音号: 920935948\n3.3万获赞\n4265粉丝\n小型犬博主，分享它们快乐的一天，宠物的推荐官",
  };
  const first = collectSearchResults(db, { track: "creator", keyword: "小型犬 博主", items: [card, card] });
  assert.deepEqual({ added: first.added, duplicate: first.duplicate, irrelevant: first.irrelevant }, { added: 1, duplicate: 1, irrelevant: 0 });
  const saved = db.prepare("SELECT * FROM candidates WHERE profile_url = ?").get(card.url);
  assert.equal(saved.platform_id, "920935948");
  assert.equal(saved.follower_count, 4265);
  assert.equal(saved.is_demo, 0);
  const second = collectSearchResults(db, { track: "creator", keyword: "另一个词", items: [card] });
  assert.equal(second.added, 0);
  assert.equal(second.duplicate, 1);
  assert.equal(isRelevantDiscovery("leader", "永城龙腾舞狮团 团长 承接开业庆典"), false);
  assert.equal(isRelevantDiscovery("leader", "哆啦涂鸦 宠物团长 七猫家庭 开团", "哆啦涂鸦", "七猫家庭 宠物团长 每周开团 宠物用品"), true);
  assert.equal(isRelevantDiscovery("leader", "宠友团-小宇", "宠友团-小宇", "组建一个宠友圈子 对接宠粮品牌 给宠友专属价格入圈"), true);
  assert.equal(isRelevantDiscovery("leader", "猫妈狗爸", "猫妈狗爸", "宠物全品类用品团长 只选划算好货"), true);
  assert.equal(isRelevantDiscovery("leader", "猫咪团长", "猫咪团长", "每天分享猫猫的搞笑日常"), false);
  assert.equal(isRelevantDiscovery("leader", "名字像团长 宠物", "某某团长", "宠物品牌 招募团长合作"), false);
  assert.equal(isRelevantDiscovery("leader", "名字像团长", "某某团长", "分享日常生活"), false);
  db.close();
});

test("a natural-language find request extracts direction and quantity and stops at the requested count", () => {
  const intent = parseDiscoveryPrompt("今天要找团长20人，风格类似这张图", "creator");
  assert.deepEqual({ track: intent.track, targetCount: intent.targetCount }, { track: "leader", targetCount: 20 });
  const db = openDatabase(":memory:", { seed: false });
  const run = startDiscoveryRun(db, intent.track, intent.targetCount, intent.prompt, "团长样例图.png");
  assert.equal(run.targetCount, 20);
  assert.match(run.searchUrl, /pl_run=/);
  assert.equal(new URL(run.searchUrl).searchParams.get("pl_target"), "20");
  const remaining = collectSearchResults(db, { track: "leader", keyword: "宠物团长", limit: 1, items: [
    { url: "https://www.douyin.com/user/MS4wLjABAAAA_cat_leader_one", name: "多猫家庭团长", text: "多猫家庭团长\n抖音号: catleader01\n1万粉丝\n宠物团长 每周开团 宠物饰品" },
    { url: "https://www.douyin.com/user/MS4wLjABAAAA_cat_leader_two", name: "狗狗用品团长", text: "狗狗用品团长\n抖音号: dogleader02\n8000粉丝\n宠物团长 狗狗用品开团" },
  ] });
  assert.equal(remaining.added, 1);
  addDiscoveryRunResults(db, run.id, remaining.added);
  assert.equal(getDiscoveryRun(db, run.id).found_count, 1);
  db.close();
});

test("contacted checkbox and notes are independent editable fields", () => {
  const db = openDatabase(":memory:", { seed: false });
  const row = createCandidate(db, { name: "待确认达人", track: "creator", notes: "原备注" });
  assert.equal(row.contacted, false);
  const updated = updateCandidate(db, row.id, { contacted: true, notes: "已经通过微信建联" });
  assert.equal(updated.contacted, true);
  assert.equal(updated.notes, "已经通过微信建联");
  const unchecked = updateCandidate(db, row.id, { contacted: false });
  assert.equal(unchecked.contacted, false);
  assert.equal(unchecked.notes, "已经通过微信建联");
  db.close();
});

test("search results remain staged until the user confirms adding them to the main list", () => {
  const db = openDatabase(":memory:", { seed: false });
  const run = startDiscoveryRun(db, "leader", 10, "找宠物团长", "样例.png");
  const collected = collectSearchResults(db, {
    runId: run.id, stage: true, track: "leader", keyword: "宠物拼团", items: [{
      url: "https://www.douyin.com/user/MS4wLjABAAAA_staged_leader", name: "拼团猫妈",
      text: "拼团猫妈\n抖音号: staged_leader\n8000粉丝\n多猫家庭 宠物用品福利群拼团",
    }],
  });
  assert.equal(collected.added, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM candidates").get().count, 0);
  assert.equal(discoveryStats(db, "leader").results[0].status, "pending");
  const confirmed = confirmDiscoveryResults(db, run.id);
  assert.equal(confirmed.created, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM candidates").get().count, 1);
  assert.equal(db.prepare("SELECT added_from_discovery FROM candidates").get().added_from_discovery, 1);
  assert.equal(discoveryStats(db, "leader").results[0].status, "added");
  db.close();
});
