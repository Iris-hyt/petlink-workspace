const $ = (selector) => document.querySelector(selector);
let pageData = null;
let searchMode = false;

function collectVisiblePage(contactAllowed) {
  const text = String(document.body?.innerText || "");
  const labelledContact = /(?:微信号?|薇信|V信|绿泡泡|vx|wx|wechat)\s*[:：\-]?\s*(?:[A-Za-z][A-Za-z0-9_-]{5,19}|1[3-9]\d{9})/i;
  const contactLikely = labelledContact.test(text);
  let safeText = text;
  if (!contactAllowed) {
    safeText = text.replace(/((?:微信号?|薇信|V信|绿泡泡|vx|wx|wechat)\s*[:：\-]?\s*)([A-Za-z][A-Za-z0-9_-]{5,19}|1[3-9]\d{9})/gi, "$1[未确认授权，已隐藏]");
  }
  const meta = (name) => document.querySelector(`meta[property="${name}"], meta[name="${name}"]`)?.content || "";
  const avatar = document.querySelector('meta[property="og:image"]')?.content
    || document.querySelector('[class*="avatar"] img, [class*="Avatar"] img, header img')?.src || "";
  return {
    url: location.href, title: meta("og:title") || document.title || "", text: safeText.slice(0, 120000),
    avatarUrl: avatar, contactLikely,
  };
}

function collectVisibleSearchResults(contactAllowed) {
  const labelledContact = /(?:微信号?|薇信|V信|绿泡泡|vx|wx|wechat)\s*[:：\-]?\s*(?:[A-Za-z][A-Za-z0-9_-]{5,19}|1[3-9]\d{9})/i;
  const seen = new Set();
  const items = [];
  let contactSkipped = 0;
  for (const anchor of document.querySelectorAll('a[href*="/user/"]')) {
    let url;
    try { url = new URL(anchor.href, location.origin); } catch { continue; }
    if (!/\/(?:user)\/[^/]+/.test(url.pathname) || /\/user\/self\/?$/.test(url.pathname)) continue;
    const cleanUrl = `${url.origin}${url.pathname}`;
    if (seen.has(cleanUrl)) continue;
    const paragraphs = [...anchor.querySelectorAll("p")].map((node) => String(node.innerText || "").trim()).filter(Boolean);
    const name = paragraphs[0] || "";
    const bio = paragraphs.slice(1).join(" ");
    const stats = [...anchor.querySelectorAll("span")]
      .map((node) => String(node.innerText || "").trim())
      .filter((text) => /^(?:抖音号\s*[:：]\s*[A-Za-z0-9_.-]+|[\d.,，]+(?:万|亿)?获赞|[\d.,，]+(?:万|亿)?粉丝)$/.test(text));
    const uniqueStats = [...new Set(stats)];
    if (!name || !uniqueStats.some((text) => /^抖音号/.test(text)) || !/抖音号\s*[:：]/.test(anchor.innerText || "")) continue;
    seen.add(cleanUrl);
    if (!contactAllowed && labelledContact.test(bio)) {
      contactSkipped += 1;
      continue;
    }
    let safeBio = bio;
    if (!contactAllowed) {
      safeBio = bio.replace(/((?:微信号?|薇信|V信|绿泡泡|vx|wx|wechat)\s*[:：\-]?\s*)([A-Za-z][A-Za-z0-9_-]{5,19}|1[3-9]\d{9})/gi, "$1[已隐藏]");
    }
    const avatarUrl = anchor.querySelector("img")?.src || "";
    items.push({ url: cleanUrl, name, title: name, avatarUrl, text: [name, ...uniqueStats, safeBio].filter(Boolean).join("\n") });
    if (items.length >= 50) break;
  }
  let keyword = "平台搜索";
  try { keyword = decodeURIComponent(location.pathname.split("/search/")[1]?.split("/")[0] || keyword); } catch {}
  return { isSearchPage: true, url: location.href, keyword, items, contactSkipped };
}

async function getActiveTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0];
}
async function inspectPage() {
  try {
    const tab = await getActiveTab();
    if (!tab?.id || !/^https?:/i.test(tab.url || "")) throw new Error("请在抖音或小红书页面使用");
    pageData = (await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: collectVisiblePage, args: [false] }))[0]?.result;
    if (!pageData?.url) throw new Error("无法读取当前页面");
    const isDouyin = /douyin\.com|jinritemai\.com/i.test(pageData.url);
    const isXhs = /xiaohongshu\.com|xhslink\.com/i.test(pageData.url);
    searchMode = /douyin\.com\/search\//i.test(pageData.url);
    if (searchMode) {
      $("#capture").textContent = "收录本页搜索结果";
      show("已识别抖音搜索结果页。点击上方按钮后，只收录结果中公开显示的达人，并自动跳过库里已有的账号。", "");
    }
    $("#state-dot").className = isDouyin || isXhs ? "ok" : "";
    $("#page-label").textContent = pageData.title || pageData.url;
    if (isDouyin) $("#platform").value = "douyin";
    if (isXhs) $("#platform").value = "xiaohongshu";
    if (!isDouyin && !isXhs) show("当前不是抖音或小红书页面，仍可手动采集，但请先核对来源链接。", "warn");
    let suggestedTrack = "";
    try { suggestedTrack = new URL(pageData.url).searchParams.get("pl_track") || ""; } catch {}
    if (["creator", "leader", "scout"].includes(suggestedTrack)) $("#track").value = suggestedTrack;
    chrome.storage.local.get(["track", "platform"]).then((saved) => {
      if (!suggestedTrack && saved.track) $("#track").value = saved.track;
      if (saved.platform && saved.platform !== "auto") $("#platform").value = saved.platform;
    });
  } catch (error) {
    $("#state-dot").className = "bad";
    $("#page-label").textContent = error.message || "无法读取当前页面";
    show("请在普通的抖音 / 小红书标签页打开此助手。浏览器内置页和扩展商店不能采集。", "error");
  }
}
function show(message, type = "") {
  const node = $("#message"); node.hidden = false; node.className = type; node.textContent = message;
}
async function capture() {
  const button = $("#capture");
  const authorized = $("#authorized").checked;
  const track = $("#track").value;
  const selectedPlatform = $("#platform").value;
  button.disabled = true; button.textContent = searchMode ? "正在收录搜索结果…" : "正在采集…";
  try {
    const tab = await getActiveTab();
    const result = searchMode
      ? (await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: collectVisibleSearchResults, args: [authorized] }))[0]?.result
      : (await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: collectVisiblePage, args: [authorized] }))[0]?.result;
    if (!result?.url) throw new Error("没有读取到页面内容");
    if (result.isSearchPage) {
      if (!result.items?.length) {
        show(`${result.contactSkipped ? `结果中有 ${result.contactSkipped} 个账号包含未确认的联系方式，已全部略过。` : "当前结果页没有读到公开账号卡片。"}可以稍等页面加载后重试。`, "warn");
        return;
      }
      chrome.storage.local.set({ track, platform: selectedPlatform });
      const response = await fetch("http://127.0.0.1:4318/api/discover/capture-results", {
        method: "POST", headers: { "Content-Type": "application/json", "X-PetLink-Client": "extension" },
        body: JSON.stringify({ items: result.items, track, keyword: result.keyword, contactAuthorized: authorized }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "工作台没有接受这批搜索结果");
      const skipped = data.duplicate + data.irrelevant + data.invalid;
      show(`本页发现 ${result.items.length} 个候选：新增 ${data.added} 位；跳过 ${skipped} 位（其中 ${data.duplicate} 位已存在或本页重复，${data.irrelevant} 位不符合当前分类）${result.contactSkipped ? `；另有 ${result.contactSkipped} 位含未确认联系方式未提交` : ""}。`, "");
      return;
    }
    if (result.contactLikely && !authorized) {
      show("页面中疑似出现联系方式。为避免误提交，本次尚未采集。请先确认你已在授权范围内正常查看并有权使用，再勾选上方确认框重新采集。", "warn");
      return;
    }
    chrome.storage.local.set({ track, platform: selectedPlatform });
    const response = await fetch("http://127.0.0.1:4318/api/capture", {
      method: "POST", headers: { "Content-Type": "application/json", "X-PetLink-Client": "extension" },
      body: JSON.stringify({ ...result, track, platform: selectedPlatform === "auto" ? "" : selectedPlatform, contactAuthorized: authorized }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "工作台没有接受这条记录");
    show(`${data.merged ? "已合并到现有线索" : "已加入线索库"}：${data.candidate.name}${data.meta.contactStored ? " · 微信号已按授权确认保存" : ""}。请回到工作台补充蝉妈妈数据与跟进信息。`, "");
  } catch (error) {
    show(`${error.message || "采集失败"}。请确认已双击启动“宠链工作台”，且启动窗口没有关闭。`, "error");
  } finally { button.disabled = false; button.textContent = searchMode ? "收录本页搜索结果" : "采集当前页面"; }
}
$("#capture").addEventListener("click", capture);
inspectPage();
