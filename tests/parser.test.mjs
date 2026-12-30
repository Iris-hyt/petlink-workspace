import test from "node:test";
import assert from "node:assert/strict";
import { inferAccountType, parseCapture, parseCompactNumber } from "../src/parser.mjs";
import { findCaptureTarget, mergeCapturePatch } from "../src/capture-merge.mjs";

test("compact numbers support Chinese units and formatted numbers", () => {
  assert.equal(parseCompactNumber("1.2万"), 12000);
  assert.equal(parseCompactNumber("3.5w"), 35000);
  assert.equal(parseCompactNumber("1,234.5"), 1234.5);
  assert.equal(parseCompactNumber("2亿"), 200000000);
});

test("capture recognises a visible profile but withholds contact until authorised", () => {
  const payload = {
    url: "https://www.douyin.com/user/demo?utm_source=test&xsec_token=secret",
    title: "奶油团子的日常 - 抖音",
    text: "奶油团子的日常\n抖音号：cream_123\n1.2万粉丝\nIP属地：浙江\n商品橱窗\n微信号：wx_cream123",
    track: "creator",
    contactAuthorized: false,
  };
  const parsed = parseCapture(payload);
  assert.equal(parsed.name, "奶油团子的日常");
  assert.equal(parsed.platform, "douyin");
  assert.equal(parsed.platform_id, "cream_123");
  assert.equal(parsed.follower_count, 12000);
  assert.equal(parsed.account_type, "affiliate");
  assert.equal(parsed.wechat_id, "");
  assert.equal(parsed.contact_authorized, false);
  assert.equal(parsed._meta.contactDetected, true);
  assert.equal(parsed._meta.contactStored, false);
  assert.equal(parsed.source_url, "https://www.douyin.com/user/demo");
  assert.doesNotMatch(parsed.source_url, /xsec_token/);
});

test("capture stores only a labelled contact after explicit authorisation", () => {
  const parsed = parseCapture({
    url: "https://www.xiaohongshu.com/user/profile/abc123", title: "小猫生活提案 - 小红书",
    text: "小猫生活提案\n小红书号：xhs_demo_01\n猫咪团长 每周开团\nVX：CatLeader_88",
    track: "leader", contactAuthorized: true,
  });
  assert.equal(parsed.platform, "xiaohongshu");
  assert.equal(parsed.wechat_id, "CatLeader_88");
  assert.equal(parsed.contact_authorized, true);
  assert.ok(parsed.tags.includes("开团"));
  assert.equal(parsed._meta.contactStored, true);
});

test("account type distinguishes live, cart and combined signals", () => {
  assert.equal(inferAccountType("商品橱窗"), "affiliate");
  assert.equal(inferAccountType("直播精选 直播回放"), "live");
  assert.equal(inferAccountType("直播带货 商品橱窗"), "live_and_affiliate");
  assert.equal(inferAccountType("普通主页"), "unknown");
});

test("a Douyin Shop creator page is classified as a Douyin authorisation source", () => {
  const parsed = parseCapture({
    url: "https://haohuo.jinritemai.com/views/author/detail?id=123&utm_source=shop",
    title: "达人主页 - 抖店", text: "达人ID：creator_007\n微信：ShopContact_88",
    track: "creator", platform: "douyin", contactAuthorized: true,
  });
  assert.equal(parsed.platform, "douyin");
  assert.equal(parsed.profile_url, "");
  assert.equal(parsed.shop_url, "https://haohuo.jinritemai.com/views/author/detail?id=123");
  assert.equal(parsed.wechat_id, "ShopContact_88");
  assert.equal(parsed.contact_authorized, true);
});

test("a shop capture enriches the homepage record and empty captures never erase contact data", () => {
  const existing = {
    id: "creator-1", name: "正式主页昵称", platform: "douyin", platform_id: "creator_007",
    profile_url: "https://www.douyin.com/user/home_007", bio: "猫咪日常", account_type: "affiliate",
    follower_count: 23000, tags: ["猫咪"], wechat_id: "first_confirmed_wx", contact_authorized: true,
    shop_url: "",
  };
  const shop = parseCapture({
    url: "https://haohuo.jinritemai.com/views/author/detail?id=777", title: "达人合作主页 - 抖店",
    text: "达人ID：creator_007", track: "creator", platform: "douyin", contactAuthorized: false,
  });
  assert.equal(findCaptureTarget([existing], shop)?.id, "creator-1");
  const patch = mergeCapturePatch(existing, shop, shop._meta);
  assert.equal(patch.shop_url, "https://haohuo.jinritemai.com/views/author/detail?id=777");
  assert.equal("name" in patch, false);
  assert.equal("profile_url" in patch, false);
  assert.equal("wechat_id" in patch, false);
  assert.equal("contact_authorized" in patch, false);
});
