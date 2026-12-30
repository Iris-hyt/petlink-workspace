if (!globalThis.__petlinkRunnerStarted) {
  globalThis.__petlinkRunnerStarted = true;
  runPetlinkFinder();
}

async function runPetlinkFinder() {
  const params = new URL(location.href).searchParams;
  const runId = params.get("pl_run");
  if (!runId) return;

  const badge = document.createElement("div");
  badge.id = "petlink-runner-status";
  Object.assign(badge.style, {
    position: "fixed", right: "22px", bottom: "22px", zIndex: "2147483647", maxWidth: "330px",
    padding: "13px 16px", borderRadius: "12px", color: "#fff", background: "#173f32",
    boxShadow: "0 10px 30px rgba(0,0,0,.25)", font: "13px/1.6 'Microsoft YaHei',sans-serif",
  });
  badge.textContent = "宠链正在读取本页公开搜索结果…";
  document.documentElement.append(badge);

  const items = await waitForResults();
  if (!items.length) {
    badge.textContent = "宠链没有读到公开结果。请确认当前页面已加载出达人卡片，或稍后重新点击查找。";
    badge.style.background = "#9a6324";
    return;
  }

  let keyword = "平台搜索";
  try { keyword = decodeURIComponent(location.pathname.split("/search/")[1]?.split("/")[0] || keyword); } catch {}
  const response = await chrome.runtime.sendMessage({
    type: "PETLINK_RUN_RESULTS",
    payload: { runId, keyword, items },
  });
  if (!response?.ok) {
    badge.textContent = `宠链查找暂停：${response?.error || "无法连接本地工作台"}。请确认工作台仍在运行。`;
    badge.style.background = "#9a3f35";
    return;
  }
  const data = response.data;
  badge.textContent = `宠链已查找 ${data.run.foundCount} / ${data.run.targetCount} 位；本页新增 ${data.added} 位，跳过重复 ${data.duplicate} 位、不符合 ${data.irrelevant} 位。`;
  if (data.completed) {
    badge.style.background = "#236b4b";
    return;
  }
  if (data.nextSearchUrl) {
    badge.textContent += " 正在按新关键词继续查找…";
    setTimeout(() => location.assign(data.nextSearchUrl), 900);
  } else {
    badge.textContent += " 预设关键词已用完，本次查找暂停。";
    badge.style.background = "#9a6324";
  }
}

async function waitForResults() {
  for (let attempt = 0; attempt < 15; attempt += 1) {
    const items = collectCards(false);
    if (items.length) return items;
    await wait(650);
  }
  return [];
}

function collectCards(contactAllowed) {
  const labelledContact = /(?:微信号?|薇信|V信|绿泡泡|vx|wx|wechat)\s*[:：\-]?\s*(?:[A-Za-z][A-Za-z0-9_-]{5,19}|1[3-9]\d{9})/i;
  const seen = new Set();
  const items = [];
  for (const anchor of document.querySelectorAll('a[href*="/user/"]')) {
    let url;
    try { url = new URL(anchor.href, location.origin); } catch { continue; }
    if (!/\/user\/[^/]+/.test(url.pathname) || /\/user\/self\/?$/.test(url.pathname)) continue;
    const cleanUrl = `${url.origin}${url.pathname}`;
    if (seen.has(cleanUrl)) continue;
    const paragraphs = [...anchor.querySelectorAll("p")].map((node) => String(node.innerText || "").trim()).filter(Boolean);
    const name = paragraphs[0] || "";
    const bio = paragraphs.slice(1).join(" ");
    const stats = [...anchor.querySelectorAll("span")]
      .map((node) => String(node.innerText || "").trim())
      .filter((text) => /^(?:抖音号\s*[:：]\s*[A-Za-z0-9_.-]+|[\d.,，]+(?:万|亿)?获赞|[\d.,，]+(?:万|亿)?粉丝)$/.test(text));
    const uniqueStats = [...new Set(stats)];
    if (!name || !uniqueStats.some((text) => /^抖音号/.test(text))) continue;
    seen.add(cleanUrl);
    if (!contactAllowed && labelledContact.test(bio)) continue;
    const avatarUrl = anchor.querySelector("img")?.src || "";
    items.push({ url: cleanUrl, name, title: name, avatarUrl, text: [name, ...uniqueStats, bio].filter(Boolean).join("\n") });
    if (items.length >= 50) break;
  }
  return items;
}

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
