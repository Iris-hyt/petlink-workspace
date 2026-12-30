const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const state = {
  candidates: [], dashboard: null, discovery: {}, meta: {}, currentView: "creators", editingId: null, detailId: null,
  filters: { status: "", platform: "", sort: "priority", q: "" }, importPreview: null, importResult: null,
  discoveryPrompt: {
    creator: "今天要找 10 位小型犬或猫咪博主，抖音有主页，有直播或挂车、蝉妈妈销售额和带货等级的优先",
    leader: "今天要找 20 位宠物饰品开团团长，风格类似这张团长样例图",
    scout: "今天要找 10 位高质感素人，高级生活场景、美女出镜，并且有爆款视频",
  },
  referenceImages: { leader: { url: "/assets/sample-leader.png", name: "团长样例图.png" } },
};

const TRACK = { creator: "宠物博主", leader: "开团团长", scout: "高质感素人" };
const STATUS = { new: "待筛选", to_contact: "待联系", contacted: "已联系", replied: "已回复", cooperating: "合作中", rejected: "暂不匹配", archived: "已归档" };
const ACCOUNT = { live: "直播", affiliate: "挂车", live_and_affiliate: "直播 + 挂车", unknown: "未确认" };
const PLATFORM = { douyin: "抖音", xiaohongshu: "小红书", other: "其他" };
const VIEWS = {
  creators: ["PET DOG CAT CREATORS", "宠物博主"], leaders: ["GROUP BUY LEADERS", "开团团长"],
  scouts: ["LIFESTYLE SCOUTS", "高质感素人"], import: ["DATA INBOX", "导入数据"], reports: ["EXPORT & REPORT", "导出报表"],
};

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}
function attr(value) { return esc(value).replace(/\n/g, " "); }
function compact(value) {
  const n = Number(value || 0);
  if (n >= 100000000) return `${(n / 100000000).toFixed(n >= 1000000000 ? 0 : 1)}亿`;
  if (n >= 10000) return `${(n / 10000).toFixed(n >= 100000 ? 0 : 1)}万`;
  return Math.round(n).toLocaleString("zh-CN");
}
function money(value) {
  const n = Number(value || 0);
  return n ? `¥${compact(n)}` : "—";
}
function dateTime(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
}
function avatar(row, cls = "") {
  const text = String(row.name || "宠").replace(/（演示）|\(演示\)/g, "").trim().slice(0, 1);
  const tone = `c${(Array.from(String(row.name || "")).reduce((sum, char) => sum + char.codePointAt(0), 0) % 4) + 1}`;
  return `<div class="avatar ${tone} ${cls}">${esc(text)}</div>`;
}
function safeLink(url, label) {
  if (!url || !/^https?:\/\//i.test(url)) return esc(label || "未填写");
  return `<a href="${attr(url)}" target="_blank" rel="noopener noreferrer">${esc(label || url)}</a>`;
}
function toast(message, type = "") {
  const node = document.createElement("div");
  node.className = `toast ${type}`;
  node.textContent = message;
  $("#toast-region").append(node);
  setTimeout(() => node.remove(), 3200);
}
async function api(path, options = {}) {
  const response = await fetch(path, { headers: { "Content-Type": "application/json", ...(options.headers || {}) }, ...options });
  let data;
  try { data = await response.json(); } catch { data = {}; }
  if (!response.ok) throw new Error(data.error || `请求失败（${response.status}）`);
  return data;
}
async function refresh() {
  const [library, dashboard, discovery] = await Promise.all([api("/api/candidates"), api("/api/dashboard"), api("/api/discover/stats")]);
  state.candidates = library.items;
  state.dashboard = dashboard;
  state.discovery = discovery;
  updateNav();
}
function updateNav() {
  if (!state.dashboard) return;
  $("#nav-creators").textContent = state.dashboard.creators || "";
  $("#nav-leaders").textContent = state.dashboard.leaders || "";
  $("#nav-scouts").textContent = state.dashboard.scouts || "";
  const banner = $("#demo-banner");
  if (state.dashboard.demo > 0) {
    banner.hidden = false;
    banner.innerHTML = `<span>当前有 ${state.dashboard.demo} 条虚构演示数据，用来展示字段与流程；它们不是真实达人。</span><button data-action="clear-demo">清空演示数据</button>`;
  } else banner.hidden = true;
}
function navigate(view) {
  if (!VIEWS[view]) return;
  state.currentView = view;
  $$(".nav-item").forEach((button) => button.classList.toggle("active", button.dataset.view === view));
  $("#page-eyebrow").textContent = VIEWS[view][0];
  $("#page-title").textContent = VIEWS[view][1];
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
}
function render() {
  const renderers = { creators: renderLibrary, leaders: renderLibrary, scouts: renderLibrary, import: renderImport, reports: renderReports };
  $("#app-view").innerHTML = renderers[state.currentView]();
  if (state.currentView === "import") bindImport();
  updateNav();
}

function topRecommended() {
  return [...state.candidates].filter((row) => !["rejected", "archived", "cooperating"].includes(row.status)).sort((a, b) => b.priority - a.priority || b.fit.score - a.fit.score).slice(0, 4);
}
function renderOverview() {
  const d = state.dashboard;
  const sales = d.creatorSales >= 10000 ? `¥${(d.creatorSales / 10000).toFixed(1)}万` : `¥${Math.round(d.creatorSales || 0).toLocaleString("zh-CN")}`;
  const replyRate = d.contacted ? Math.round(d.replied / d.contacted * 100) : 0;
  const recs = topRecommended();
  const pipeline = d.pipeline;
  const pipelineTotal = Object.values(pipeline).reduce((sum, count) => sum + count, 0) || 1;
  const colors = { new: "#aab5ae", to_contact: "#f3a068", contacted: "#5f91cc", replied: "#8b6eb0", cooperating: "#4ea879" };
  return `
    <section class="hero-card">
      <div class="hero-copy">
        <p class="eyebrow">FROM DISCOVERY TO FIRST MESSAGE</p>
        <h2>${d.highFit ? `今天有 ${d.highFit} 位值得优先建联的达人` : "把下一位合适的达人放进宠链"}</h2>
        <p>先看匹配方向与可联系程度，再决定谁值得你花时间。每条线索都保留来源、销售数据和跟进节奏。</p>
        <div class="hero-actions">
          <button class="btn btn-soft" data-action="go-import">导入蝉妈妈数据</button>
          <button class="btn btn-ghost" data-action="open-install">了解浏览器采集</button>
        </div>
      </div>
      <div class="hero-stat"><strong>${d.highFit}</strong><span>当前高匹配线索</span></div>
    </section>
    <section class="metric-grid">
      ${metric("全部线索", d.total, "三类方向合计", "全")}
      ${metric("高匹配", d.highFit, "推荐分 68 以上", "荐")}
      ${metric("可联系", d.contactable, "已授权联系方式", "联")}
      ${metric("回复率", `${replyRate}%`, `已回复 / 已触达`, "回")}
      ${metric("博主销售额", sales, "仅统计蝉妈妈已导入", "销")}
    </section>
    <div class="section-head"><div><h2>优先建联队列</h2><p>综合方向契合、数据完整度与合作信号排序</p></div><button class="link-btn" data-action="go-creators">查看全部线索 →</button></div>
    <div class="overview-grid">
      <div class="panel panel-pad">
        <div class="panel-title"><h3>值得先看</h3><span>最多展示 4 位</span></div>
        <div class="rank-list">${recs.length ? recs.map((row, index) => `
          <div class="rank-item">
            <span class="rank-no">0${index + 1}</span>${avatar(row)}
            <div><h4>${esc(row.name)} ${row.is_demo ? '<i class="mini-tag demo">演示</i>' : ""}</h4><p>${esc(TRACK[row.track])} · ${esc(PLATFORM[row.platform])} · ${esc(row.fit.reasons[0]?.reason || "待补充匹配信息")}</p></div>
            <button class="score-badge ${esc(row.fit.grade)}" data-action="detail" data-id="${attr(row.id)}" title="查看推荐依据">${row.fit.score}</button>
          </div>`).join("") : `<div class="empty-mini">还没有线索。先新建一条，或者从蝉妈妈表格导入。</div>`}</div>
      </div>
      <div class="panel panel-pad">
        <div class="panel-title"><h3>三条获客线</h3><span>当前线索分布</span></div>
        <div class="direction-list">
          ${direction("宠", "宠物博主", "小型犬 / 猫咪 · 直播或挂车", d.creators, "creators")}
          ${direction("团", "开团团长", "宠物饰品 · 私域开团", d.leaders, "leaders")}
          ${direction("镜", "高质感素人", "高级场景 · 人物爆款视频", d.scouts, "scouts")}
        </div>
        <div class="pipeline-mini">
          <div class="panel-title"><h3>建联推进</h3><span>${d.contacted} 位已触达</span></div>
          <div class="pipeline-bar">${Object.entries(pipeline).map(([key, count]) => `<i style="width:${(count / pipelineTotal) * 100}%;background:${colors[key]}" title="${STATUS[key]} ${count}"></i>`).join("")}</div>
          <div class="pipeline-legend">${Object.keys(colors).map((key) => `<span style="--dot:${colors[key]}">${STATUS[key]} ${pipeline[key] || 0}</span>`).join("")}</div>
        </div>
      </div>
    </div>`;
}
function metric(label, value, note, icon) {
  return `<div class="metric-card"><div class="metric-top"><span>${label}</span><i class="metric-icon">${icon}</i></div><strong>${esc(value)}</strong><small>${esc(note)}</small></div>`;
}
function direction(icon, title, note, count, view) {
  return `<button class="direction-row" data-action="navigate" data-view="${view}" style="text-align:left;background:#fbfcfa"><div class="avatar">${icon}</div><div><h4>${title}</h4><p>${note}</p></div><b>${count}</b></button>`;
}

function filteredRows() {
  const track = { creators: "creator", leaders: "leader", scouts: "scout" }[state.currentView];
  const q = state.filters.q.trim().toLowerCase();
  let rows = state.candidates.filter((row) => (!track || row.track === track)
    && (!state.filters.platform || row.platform === state.filters.platform)
    && (!q || `${row.name} ${row.platform_id} ${row.bio} ${row.tags.join(" ")} ${row.wechat_id || ""} ${row.notes || ""}`.toLowerCase().includes(q)));
  return rows.sort((a, b) => {
    const contactedOrder = Number(Boolean(b.contacted)) - Number(Boolean(a.contacted));
    if (contactedOrder) return contactedOrder;
    const discoveryOrder = Number(Boolean(a.added_from_discovery)) - Number(Boolean(b.added_from_discovery));
    if (discoveryOrder) return discoveryOrder;
    if (a.added_from_discovery && b.added_from_discovery) return String(a.added_order || "").localeCompare(String(b.added_order || ""));
    return b.updated_at.localeCompare(a.updated_at);
  });
}
function selectFilter(name, label, entries) {
  return `<select class="filter-select" data-filter="${name}" aria-label="${label}"><option value="">${label}：全部</option>${entries.map(([value, text]) => `<option value="${value}" ${state.filters[name] === value ? "selected" : ""}>${text}</option>`).join("")}</select>`;
}
function renderLibraryLegacy() {
  const rows = filteredRows();
  const isCreator = state.currentView === "creators";
  const isScout = state.currentView === "scouts";
  return `
    ${discoveryRow(state.currentView)}
    <div class="library-head">
      <div class="filter-row">
        ${selectFilter("status", "状态", Object.entries(STATUS))}
        ${selectFilter("platform", "平台", [["douyin", "抖音"], ["xiaohongshu", "小红书"]])}
        ${selectFilter("sort", "排序", [["priority", "优先级"], ["fit", "推荐分"], ["sales", "销售额"], ["followers", "粉丝数"], ["updated", "最近更新"]])}
      </div>
      <div class="view-switch"><button class="active">表格</button><button data-action="to-pipeline">看板</button></div>
    </div>
    <div class="panel table-panel">
      <div class="table-scroll"><table>
        <thead><tr><th>达人 / 账号</th><th>${isScout ? "内容与场景" : isCreator ? "账号与带货" : "开团方向"}</th><th>${isCreator ? "蝉妈妈数据" : isScout ? "爆款证据" : "联系方式"}</th><th>${isCreator ? "账号类型" : "粉丝量"}</th><th>跟进状态</th><th>推荐</th><th></th></tr></thead>
        <tbody>${rows.map((row) => candidateRow(row)).join("")}</tbody>
      </table></div>
      ${rows.length ? "" : `<div class="empty-state"><div class="empty-art">${isScout ? "◎" : isCreator ? "宠" : "团"}</div><h3>${state.candidates.length ? "没有符合当前筛选的线索" : "这里还没有线索"}</h3><p>${state.candidates.length ? "换一个状态或平台筛选，或者清空顶部搜索词。" : "可以手动新建，也可以在“导入与采集”上传表格或粘贴主页信息。"}</p><button class="btn btn-primary" data-action="new">＋ 新建第一条线索</button></div>`}
    </div>`;
}
function discoveryRow(view) {
  const track = { creators: "creator", leaders: "leader", scouts: "scout" }[view];
  const stats = state.discovery[track] || { used: 0, total: 24 };
  const criteria = {
    creator: ["小型犬 / 猫咪", "抖音主页", "微信号", "直播 / 挂车", "蝉妈妈销售额", "带货等级"],
    leader: ["宠物饰品开团团长", "联系方式", "风格类似样例图"],
    scout: ["高级生活场景", "美女 / 人物出镜", "爆款视频"],
  }[track];
  const active = stats.activeRun;
  const last = stats.lastRun;
  const runForProgress = active?.status === "processing" ? active : last;
  const progressFound = Number(runForProgress?.found_count || 0);
  const progressTarget = Math.max(1, Number(runForProgress?.target_count || 0));
  const progressPercent = runForProgress ? Math.min(100, Math.round(progressFound / progressTarget * 100)) : 0;
  const progressState = runForProgress?.status === "completed" ? "completed" : runForProgress?.status === "exhausted" ? "partial" : "processing";
  const progressBar = runForProgress ? `<div class="search-progress ${progressState}">
    <div class="search-progress-label"><span>查找进度</span><b>${progressFound} / ${progressTarget} · ${progressPercent}%</b></div>
    <div class="search-progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="${progressTarget}" aria-valuenow="${progressFound}" aria-label="查找进度"><i style="width:${progressPercent}%"></i></div>
  </div>` : "";
  const reference = state.referenceImages[track];
  const results = stats.results || [];
  const pendingCount = results.filter((row) => row.status === "pending").length;
  const progress = active?.status === "processing"
    ? `<div class="run-progress"><b>正在查找 ${active.found_count} / ${active.target_count}</b><span>重复账号不计入数量</span></div>`
    : last && ["completed", "exhausted"].includes(last.status)
      ? `<div class="run-progress done"><b>${last.status === "completed" ? "上次已找到" : "已找到"} ${last.found_count} / ${last.target_count}</b><span>${last.status === "completed" ? "已达到数量并自动停止" : "不重复关键词已用完，未用不合格账号凑数"}</span></div>`
      : "";
  const resultsPanel = results.length ? `<section class="finder-results">
    <div class="finder-results-head"><div><p class="eyebrow">NEW ACCOUNTS</p><h3>本次新找到的账号</h3></div><div class="finder-result-actions"><span>共 ${results.length} 位 · 待确认 ${pendingCount} 位</span>${pendingCount ? `<button class="btn btn-primary btn-sm" data-action="confirm-results" data-run-id="${attr(last.id)}">确定添加 ${pendingCount} 位到达人名单</button>` : `<span class="result-added-all">已确认添加到名单</span>`}</div></div>
    <div class="finder-results-grid">${results.map((row, index) => `<article class="finder-result-item">
      <span class="result-number">${String(index + 1).padStart(2, "0")}</span>
      <div><b>${esc(row.name)}</b><a href="${attr(row.profile_url)}" target="_blank" rel="noopener noreferrer" title="${attr(row.profile_url)}">${esc(row.profile_url)} ↗</a></div>
      ${row.status === "added" ? '<span class="result-confirmed">已添加</span>' : '<span class="result-pending">待确认</span>'}
    </article>`).join("")}</div>
  </section>` : "";
  return `<section class="finder-panel">
    <div class="finder-head">
      <div><p class="eyebrow">ONE-CLICK FIND</p><h2>一句话描述今天要找谁</h2></div>
      <div class="criteria-chips">${criteria.map((item) => `<span>${esc(item)}</span>`).join("")}</div>
    </div>
    <div class="finder-body">
      <div class="finder-input">
        <textarea data-prompt="${track}" rows="3" maxlength="500" placeholder="例如：今天要找团长 20 人，风格类似这张图">${esc(state.discoveryPrompt[track])}</textarea>
        <div class="finder-tools">
          <label class="reference-upload">＋ 上传风格参考图<input type="file" accept="image/png,image/jpeg,image/webp" data-reference-input="${track}"></label>
          <span>系统会识别方向与人数；重复和不符合要求的账号不计入数量</span>
        </div>
      </div>
      <div class="reference-box ${reference ? "has-image" : ""}">
        ${reference ? `<img src="${attr(reference.url)}" alt="风格参考图"><div><b>风格参考图</b><span>${esc(reference.name)}</span></div>` : `<div class="reference-empty"><b>＋</b><span>添加一张参考账号图</span></div>`}
      </div>
    </div>
    ${progressBar}
    <div class="finder-footer">
      ${progress}
      <div class="finder-actions"><span>已查找 ${stats.used} / ${stats.total} 组关键词</span><button class="btn btn-primary" data-action="discover" data-track="${track}">一键查找</button></div>
    </div>
  </section>${resultsPanel}`;
}
function candidateRowLegacy(row) {
  const isCreator = row.track === "creator";
  const isScout = row.track === "scout";
  let second = "";
  if (isCreator) {
    second = `<div class="stack"><b>${money(row.sales_amount)}</b><small>${esc(row.sales_level || "未导入带货等级")}</small></div>`;
  } else if (isScout) {
    second = `<div class="stack"><b>${row.viral_views ? `${compact(row.viral_views)} 次` : "待补充"}</b><small>${row.viral_likes ? `点赞 ${compact(row.viral_likes)}` : esc(row.tags.slice(0, 2).join(" · ") || "尚无视频数据")}</small></div>`;
  } else {
    second = `<div class="stack"><b>${esc(row.tags.slice(0, 2).join(" · ") || "待补充方向")}</b><small>${row.profile_url ? "已保留来源主页" : "缺少主页链接"}</small></div>`;
  }
  let third = "";
  if (isCreator) {
    third = `<div class="stack"><b>${money(row.sales_amount)}</b><small>${esc(row.sales_level || "尚未同步等级")}</small></div>`;
    second = `<div class="stack"><b>${compact(row.follower_count)} 粉丝</b><small>${esc(row.platform_id ? `ID ${row.platform_id}` : row.bio || "暂无简介")}</small></div>`;
  } else if (isScout) {
    third = `<div class="stack"><b>${row.viral_url ? safeLink(row.viral_url, "查看爆款视频 ↗") : "待补充视频"}</b><small>${row.viral_views ? `${compact(row.viral_views)} 播放 / 互动` : "推荐时先核验内容"}</small></div>`;
    second = `<div class="stack"><b>${esc(row.tags.slice(0, 3).join(" · ") || "待标注场景")}</b><small>${esc(row.bio || "暂无内容说明")}</small></div>`;
  } else {
    third = contactCell(row);
  }
  return `<tr>
    <td><div class="who">${avatar(row)}<div><h4>${esc(row.name)} ${row.is_demo ? '<i class="mini-tag demo">演示</i>' : ""}</h4><p>${esc(PLATFORM[row.platform])}${row.region ? ` · ${esc(row.region)}` : ""}${row.profile_url ? ` · ${safeLink(row.profile_url, "主页 ↗")}` : ""}</p></div></div></td>
    <td>${second}</td><td>${third}</td>
    <td>${row.track === "leader" ? `<div class="stack"><b>${compact(row.follower_count)} 粉丝</b><small>${esc(row.platform_id || "暂无账号 ID")}</small></div>` : `<span class="mini-tag ${row.account_type === "unknown" ? "" : "blue"}">${esc(ACCOUNT[row.account_type])}</span>`}</td>
    <td><span class="status-pill ${esc(row.status)}">${esc(STATUS[row.status] || row.status)}</span></td>
    <td><button class="score-badge ${esc(row.fit.grade)}" data-action="detail" data-id="${attr(row.id)}">${row.fit.score}</button></td>
    <td><div class="row-actions"><button class="icon-btn" data-action="detail" data-id="${attr(row.id)}" title="查看与跟进">›</button><button class="icon-btn" data-action="edit" data-id="${attr(row.id)}" title="编辑">✎</button></div></td>
  </tr>`;
}
function contactCell(row) {
  if (row.wechat_id && row.contact_authorized) return `<div class="contact-state ok">● 微信 ${esc(row.wechat_id)} <button class="link-btn" data-action="copy" data-copy="${attr(row.wechat_id)}">复制</button></div>`;
  if (row.wechat_id) return `<div class="contact-state wait">◐ 号码待确认授权</div>`;
  return `<div class="contact-state none">○ 尚未录入联系方式</div>`;
}

function renderLibrary() {
  const rows = filteredRows();
  const track = { creators: "creator", leaders: "leader", scouts: "scout" }[state.currentView];
  const columns = track === "creator"
    ? ["宠物博主", "已建联", "备注", "宠物方向", "微信号", "账号类型", "蝉妈妈销售额", "带货等级"]
    : track === "leader" ? ["开团团长", "已建联", "备注", "开团 / 饰品方向", "联系方式"] : ["素人账号 / 爆款视频", "已建联", "备注", "场景与人物", "爆款数据", "联系方式"];
  return `${discoveryRow(state.currentView)}
    <div class="panel table-panel">
      <div class="library-caption"><b>${TRACK[track]}线索</b><span>共 ${rows.length} 位 · 已确认建联的达人自动置顶</span></div>
      <div class="table-scroll"><table>
        <thead><tr>${columns.map((label) => `<th>${label}</th>`).join("")}<th></th></tr></thead>
        <tbody>${rows.map((row) => candidateRow(row)).join("")}</tbody>
      </table></div>
      ${rows.length ? "" : `<div class="empty-state"><div class="empty-art">${track === "scout" ? "◎" : track === "creator" ? "宠" : "团"}</div><h3>还没有找到符合条件的线索</h3><p>在上方输入“今天要找多少人、什么方向、参考什么风格”，再点一键查找。</p><button class="btn btn-primary" data-action="new">＋ 手动添加一位</button></div>`}
    </div>`;
}
function directionText(row, preferred) {
  const tags = row.tags.filter((tag) => preferred.includes(tag));
  return tags.length ? tags.join(" · ") : "待确认";
}
function candidateRow(row) {
  const who = `<div class="who">${avatar(row)}<div><h4><button class="who-link" data-action="detail" data-id="${attr(row.id)}">${esc(row.name)}</button></h4><p>${esc(PLATFORM[row.platform])}${row.profile_url ? ` · ${safeLink(row.profile_url, "打开主页 ↗")}` : ""}</p></div></div>`;
  const contactedCell = `<td><label class="contacted-check" title="由你确认是否已经建联"><input type="checkbox" data-contacted-id="${attr(row.id)}" ${row.contacted ? "checked" : ""}><span>${row.contacted ? "已建联" : "未确认"}</span></label></td>`;
  const noteCell = `<td><textarea class="note-input" rows="2" data-note-id="${attr(row.id)}" placeholder="填写备注…">${esc(row.notes || "")}</textarea></td>`;
  const trashIcon = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5"/></svg>`;
  const editCell = `<td><div class="row-actions"><button class="icon-btn" data-action="edit" data-id="${attr(row.id)}" title="编辑" aria-label="编辑">✎</button><button class="icon-btn danger" data-action="delete" data-id="${attr(row.id)}" title="删除" aria-label="删除">${trashIcon}</button></div></td>`;
  if (row.track === "creator") {
    return `<tr><td>${who}</td>${contactedCell}${noteCell}<td>${esc(directionText(row, ["小型犬", "猫咪", "宠物犬"]))}</td><td>${contactCell(row)}</td><td><span class="mini-tag ${row.account_type === "unknown" ? "" : "blue"}">${esc(ACCOUNT[row.account_type])}</span></td><td><b>${money(row.sales_amount)}</b></td><td><b>${esc(row.sales_level || "待导入")}</b></td>${editCell}</tr>`;
  }
  if (row.track === "leader") {
    return `<tr><td>${who}</td>${contactedCell}${noteCell}<td>${esc(directionText(row, ["开团", "宠物饰品", "宠物项圈", "宠物用品"]))}</td><td>${contactCell(row)}</td>${editCell}</tr>`;
  }
  const video = row.viral_url ? safeLink(row.viral_url, "查看爆款视频 ↗") : "待补充爆款视频";
  const metrics = row.viral_views || row.viral_likes ? `${row.viral_views ? `${compact(row.viral_views)} 播放` : ""}${row.viral_views && row.viral_likes ? " · " : ""}${row.viral_likes ? `${compact(row.viral_likes)} 赞` : ""}` : "待采集数据";
  return `<tr><td>${who}<p class="video-link">${video}</p></td>${contactedCell}${noteCell}<td>${esc(directionText(row, ["高级生活场景", "人物出镜", "美女", "宠物饰品"]))}</td><td><div class="stack"><b>${esc(metrics)}</b></div></td><td>${contactCell(row)}</td>${editCell}</tr>`;
}

function renderPipeline() {
  const columns = ["new", "to_contact", "contacted", "replied", "cooperating"];
  return `<div class="section-head"><div><h2>从筛选到合作</h2><p>点击卡片查看来源与推荐依据；在详情中记录微信沟通和下一步时间</p></div></div>
    <div class="kanban">${columns.map((status) => {
      const rows = state.candidates.filter((row) => row.status === status).sort((a, b) => b.priority - a.priority || b.fit.score - a.fit.score);
      return `<section class="kanban-col"><div class="kanban-head">${STATUS[status]}<span>${rows.length}</span></div>${rows.map((row) => `
        <article class="kanban-card" data-action="detail" data-id="${attr(row.id)}" tabindex="0">
          <h4>${esc(row.name)}</h4><p>${esc(TRACK[row.track])} · ${esc(PLATFORM[row.platform])}</p>
          <div class="kanban-foot"><span>${row.wechat_id && row.contact_authorized ? "微信已确认" : ACCOUNT[row.account_type]}</span><b>${row.fit.score} 分</b></div>
        </article>`).join("") || `<div class="empty-mini">拖不拖都可以，<br>在详情里更新状态。</div>`}</section>`;
    }).join("")}</div>`;
}

function renderImport() {
  const preview = state.importPreview;
  const optionsFor = (name, selected) => Object.entries({ creator: "宠物博主（小型犬 / 猫咪）", leader: "宠物饰品开团团长", scout: "高质感生活素人" }).map(([value, text]) => `<option value="${value}" ${selected === value ? "selected" : ""}>${text}</option>`).join("");
  return `<div class="import-layout">
    <div>
      <div class="panel panel-pad">
        <div class="panel-title"><h3>导入达人数据</h3><span>CSV / TSV / XLSX · 最大 15MB</span></div>
        <div class="dropzone" id="dropzone"><input id="file-input" type="file" accept=".xlsx,.csv,.tsv,.txt"><div class="upload-icon">⇧</div><h3>把表格拖到这里，或点击选择文件</h3><p>支持蝉妈妈导出的达人列表；自动识别中文表头，按账号 ID 或主页链接去重合并</p></div>
        <div class="import-options">
          <label class="field"><span>新记录默认线索类型</span><select id="import-track">${optionsFor("track", "creator")}</select></label>
          <label class="field"><span>新记录默认平台</span><select id="import-platform"><option value="douyin">抖音</option><option value="xiaohongshu">小红书</option></select></label>
        </div>
        <p class="format-note"><b>蝉妈妈字段：</b>达人昵称、抖音号 / 达人ID、主页链接、粉丝数、预估销售额 / 销售额、带货等级。已存在的线索只补充这些数据，不改你的微信授权、标签与跟进状态。<br><b>通用字段：</b>联系方式、账号类型、地区、简介、爆款视频链接、播放量等也会自动识别。</p>
      </div>
      ${preview ? renderImportPreview(preview) : ""}
      ${state.importResult ? `<div class="result-box"><b>导入完成</b><span>新增 ${state.importResult.added} 条，合并更新 ${state.importResult.updated} 条，跳过空行 ${state.importResult.skipped} 条${state.importResult.errors?.length ? `，失败 ${state.importResult.errors.length} 条` : ""}。</span><div style="margin-top:11px"><button class="btn btn-primary btn-sm" data-action="import-library">去线索库查看</button></div></div>` : ""}
      <details class="panel panel-pad manual-box"><summary>无法安装浏览器助手？粘贴页面文字快速建档</summary>
        <p class="format-note">先正常打开主页并按平台允许的方式展开你需要的联系信息，再复制页面上可见的文字。不要粘贴账号密码、验证码或无权使用的他人隐私。</p>
        <form id="manual-capture">
          <div class="inline"><label class="field"><span>当前页面链接 *</span><input name="url" type="url" required placeholder="https://www.douyin.com/user/..."></label><label class="field"><span>线索类型</span><select name="track">${optionsFor("track", "creator")}</select></label></div>
          <label class="field"><span>页面中可见的文字 *</span><textarea name="text" rows="6" required placeholder="粘贴主页、视频或团长页面中正常可见的文字"></textarea></label>
          <label class="field checkbox-field"><input name="authorized" type="checkbox"><span><b>我确认有权使用其中出现的联系方式</b><small>不勾选时，服务端会拒绝保存识别到的微信内容。</small></span></label>
          <button class="btn btn-primary" type="submit">解析并加入线索库</button>
        </form>
      </details>
    </div>
    <aside>
      <div class="panel panel-pad">
        <div class="panel-title"><h3>推荐工作流</h3><span>3 步完成</span></div>
        <div class="direction-list">
          <div class="direction-row"><div class="avatar">1</div><div><h4>先确定目标线索</h4><p>在抖音正常搜索小型犬、猫咪、开团或高质感生活内容</p></div></div>
          <div class="direction-row"><div class="avatar">2</div><div><h4>用助手记录主页</h4><p>只采集当前页面可见信息，销售数据留给蝉妈妈表格</p></div></div>
          <div class="direction-row"><div class="avatar">3</div><div><h4>合并数据并导出跟进</h4><p>按 ID 去重，在报表里选择是否包含已授权联系方式</p></div></div>
        </div>
        <div class="guide-tip" style="margin-top:14px"><b>平台边界</b><span>程序不会代你搜索、登录、自动点击“小眼睛”或绕过验证码。它解决的是“收集之后的清洗、评分、保存和跟进”。</span></div>
        <button class="btn btn-soft" style="width:100%;margin-top:12px" data-action="download-template">下载通用导入模板</button>
      </div>
    </aside>
  </div>`;
}
function renderImportPreview(preview) {
  const colMap = preview.mapping;
  const shown = Object.keys(colMap).slice(0, 12);
  return `<div class="panel panel-pad import-preview"><div class="panel-title"><h3>导入预览 · ${esc(preview.filename || "")}</h3><button class="link-btn" data-action="cancel-import">取消</button></div>
    <div class="preview-summary"><span class="mini-tag">共 ${preview.totalRows} 行</span><span class="mini-tag blue">可导入 ${preview.validRows} 行</span><span class="mini-tag ${preview.skipped ? "coral" : ""}">跳过 ${preview.skipped} 行</span><span class="mini-tag">识别 ${preview.recognizedCount} 个字段</span></div>
    <div class="mapping">${shown.map((header) => `<span>${esc(header)} → ${esc(preview.fieldLabels[colMap[header]] || colMap[header])}</span>`).join("")}${Object.keys(colMap).length > shown.length ? `<span>另有 ${Object.keys(colMap).length - shown.length} 列</span>` : ""}</div>
    <div class="preview-table-wrap"><table><thead><tr><th>昵称</th><th>类型</th><th>平台</th><th>粉丝</th><th>销售额</th><th>等级</th></tr></thead><tbody>${preview.sample.map((row) => `<tr><td>${esc(row.name)}</td><td>${esc(TRACK[row.track] || row.track)}</td><td>${esc(PLATFORM[row.platform] || row.platform)}</td><td>${esc(row.follower_count ?? "")}</td><td>${esc(row.sales_amount ?? "")}</td><td>${esc(row.sales_level || "")}</td></tr>`).join("")}</tbody></table></div>
    ${preview.sample.some((row) => row.wechat_id) ? `<label class="field checkbox-field" style="margin-top:13px"><input id="import-contact-auth" type="checkbox"><span><b>文件中的联系方式已获授权用于业务联系</b><small>不勾选时会导入号码，但标记为“待确认授权”，报表默认不会导出。</small></span></label>` : ""}
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:15px"><button class="btn btn-ghost" data-action="cancel-import">重新选择</button><button class="btn btn-primary" data-action="commit-import">确认导入 ${preview.validRows} 条</button></div>
  </div>`;
}
function fileBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("读取文件失败"));
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.readAsDataURL(file);
  });
}
function bindImport() {
  const input = $("#file-input");
  const zone = $("#dropzone");
  if (!input) return;
  input.addEventListener("change", () => input.files[0] && previewFile(input.files[0]));
  ["dragenter", "dragover"].forEach((event) => zone.addEventListener(event, (e) => { e.preventDefault(); zone.classList.add("drag"); }));
  ["dragleave", "drop"].forEach((event) => zone.addEventListener(event, (e) => { e.preventDefault(); zone.classList.remove("drag"); }));
  zone.addEventListener("drop", (e) => e.dataTransfer.files[0] && previewFile(e.dataTransfer.files[0]));
  $("#manual-capture")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.target);
    try {
      const result = await api("/api/capture", { method: "POST", body: JSON.stringify({ url: form.get("url"), title: "", text: form.get("text"), track: form.get("track"), contactAuthorized: form.get("authorized") === "on" }) });
      await refresh();
      state.importResult = null;
      render();
      toast(result.meta?.contactDetected && !result.meta?.contactStored ? "已建档；微信号因未确认授权而未保存" : result.merged ? "已合并到现有线索" : "已加入线索库");
    } catch (error) { toast(error.message, "error"); }
  });
}
async function previewFile(file) {
  if (file.size > 15 * 1024 * 1024) return toast("文件超过 15MB，请拆分后再导入", "error");
  try {
    toast("正在读取表格…");
    const base64 = await fileBase64(file);
    state.importPreview = await api("/api/import/preview", { method: "POST", body: JSON.stringify({ filename: file.name, base64, track: $("#import-track")?.value || "creator", platform: $("#import-platform")?.value || "douyin" }) });
    state.importPreview.filename = file.name;
    state.importResult = null;
    render();
  } catch (error) { toast(error.message, "error"); }
}
async function commitImport() {
  if (!state.importPreview) return;
  const button = $('[data-action="commit-import"]');
  if (button) { button.disabled = true; button.textContent = "正在合并…"; }
  try {
    state.importResult = await api("/api/import/commit", { method: "POST", body: JSON.stringify({ token: state.importPreview.token, contactAuthorized: $("#import-contact-auth")?.checked === true }) });
    state.importPreview = null;
    await refresh();
    render();
    toast("导入完成，线索库已更新");
  } catch (error) { toast(error.message, "error"); if (button) { button.disabled = false; button.textContent = "重试导入"; } }
}
function downloadTemplate() {
  const headers = ["昵称", "平台", "线索类型", "主页链接", "账号类型", "蝉妈妈销售额", "蝉妈妈带货等级", "微信号", "爆款视频", "播放量", "点赞数"];
  const sample = ["示例账号（请删除）", "抖音", "宠物博主", "https://www.douyin.com/user/example", "挂车", "58000", "Lv.3", "", "", "", ""];
  const csv = `\uFEFF${[headers, sample].map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(",")).join("\r\n")}`;
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a"); link.href = url; link.download = "宠链通用导入模板.csv"; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function renderReports() {
  const rows = state.candidates;
  const authorized = rows.filter((row) => row.wechat_id && row.contact_authorized).length;
  const sales = rows.reduce((sum, row) => sum + Number(row.sales_amount || 0), 0);
  return `<div class="report-grid">
    ${reportCard("全", "全量建联报表", "只导出三类线索各自最重要的字段：宠物方向、开团方向或高质感内容特征。", "export-all", "不含联系方式")}
    ${reportCard("博", "宠物博主数据表", `包含 ${rows.filter((row) => row.track === "creator").length} 位小型犬 / 猫咪博主，适合和蝉妈妈数据交叉复盘。`, "export-creators", "抖音 / 小红书字段齐全")}
    ${reportCard("联", "含联系方式跟进表", `当前有 ${authorized} 条已确认授权的微信。导出前会再次确认，适合你在本机整理后逐个建联。`, "export-contact", "需再次确认")}
  </div>
  <div class="section-head"><div><h2>当前数据概况</h2><p>报表只保留你明确提出的核心要求</p></div><button class="btn btn-soft btn-sm" data-action="open-install">查看采集助手安装说明</button></div>
  <div class="summary-strip">
    <div class="summary-item"><span>线索总数</span><strong>${rows.length}</strong><small>其中演示数据 ${state.dashboard.demo} 条</small></div>
    <div class="summary-item"><span>累计已导入销售额</span><strong>${money(sales)}</strong><small>仅统计带销售金额的达人</small></div>
    <div class="summary-item"><span>已确认授权联系方式</span><strong>${authorized}</strong><small>有号码但未确认的 ${rows.filter((row) => row.wechat_id && !row.contact_authorized).length} 条</small></div>
  </div>
  <div class="panel panel-pad" style="margin-top:16px"><div class="panel-title"><h3>报表字段说明</h3><span>CSV 可直接用 Excel / WPS 打开</span></div>
    <div class="mapping"><span>线索类型</span><span>名称</span><span>平台</span><span>主页链接</span><span>宠物方向</span><span>微信号</span><span>直播 / 挂车</span><span>蝉妈妈销售额</span><span>蝉妈妈带货等级</span><span>开团 / 饰品方向</span><span>高级场景 / 美女出镜</span><span>爆款视频</span><span>播放与点赞</span></div>
    <p class="format-note">普通报表会留空“微信”列；选择“含联系方式”后，仅导出已勾选授权确认的微信号。所有导出都在本机即时生成，不经过第三方服务器。</p>
  </div>`;
}
function reportCard(mark, title, description, action, note) {
  return `<article class="report-card" data-mark="${mark}"><div class="report-icon">${mark}</div><h3>${title}</h3><p>${description}</p><button class="btn ${action === "export-contact" ? "btn-coral" : "btn-primary"} btn-sm" data-action="${action}">导出 CSV · ${note}</button></article>`;
}
function exportReport(track = "", contacts = false) {
  if (contacts && !window.confirm("将导出已确认授权的微信号到本机 CSV 文件。请妥善保管，确认继续？")) return;
  const params = new URLSearchParams();
  if (track) params.set("track", track);
  if (contacts) params.set("contacts", "1");
  params.set("sort", "priority");
  window.location.href = `/api/export.csv?${params}`;
  toast(contacts ? "正在生成含授权联系方式的报表" : "正在生成报表");
}
async function discoverNew(track) {
  try {
    const promptNode = $(`[data-prompt="${track}"]`);
    if (promptNode) state.discoveryPrompt[track] = promptNode.value.trim();
    const reference = state.referenceImages[track];
    const run = await api("/api/discover/start", {
      method: "POST",
      body: JSON.stringify({ prompt: state.discoveryPrompt[track], fallbackTrack: track, referenceImage: reference?.name || "", openExternal: true }),
    });
    state.discovery[run.track] = await api(`/api/discover/stats?track=${run.track}`);
    const view = { creator: "creators", leader: "leaders", scout: "scouts" }[run.track];
    if (view !== state.currentView) navigate(view); else render();
    toast(`已识别为“找 ${run.targetCount} 位${TRACK[run.track]}”，正在 Edge 中自动查找并回填；重复和不符合要求的账号不计入数量`);
  } catch (error) {
    toast(error.message, "error");
  }
}
async function confirmDiscoveryResults(runId, button) {
  if (!runId) return;
  if (button) { button.disabled = true; button.textContent = "正在添加…"; }
  try {
    const result = await api("/api/discover/confirm-results", { method: "POST", body: JSON.stringify({ runId }) });
    await refresh();
    render();
    toast(`已确认添加 ${result.confirmed} 位到达人名单${result.created ? `，其中新建 ${result.created} 位` : ""}`);
  } catch (error) {
    if (button) { button.disabled = false; button.textContent = "重试添加"; }
    toast(error.message, "error");
  }
}

function openEditor(id = "") {
  state.editingId = id || null;
  const form = $("#editor-form");
  form.reset();
  const row = id ? state.candidates.find((item) => item.id === id) : null;
  $("#editor-title").textContent = row ? "编辑线索" : "添加线索";
  if (row) {
    for (const key of ["name", "track", "platform", "profile_url", "account_type", "sales_amount", "sales_level", "wechat_id", "viral_url", "viral_views", "viral_likes", "notes"]) {
      if (form.elements[key]) form.elements[key].value = row[key] ?? "";
    }
    form.elements.contact_authorized.checked = row.contact_authorized;
    form.elements.contacted.checked = row.contacted;
    $$('input[name="pet_direction"]', form).forEach((input) => { input.checked = row.tags.includes(input.value); });
    $$('input[name="leader_direction"]', form).forEach((input) => { input.checked = row.tags.includes(input.value); });
    $$('input[name="scout_feature"]', form).forEach((input) => { input.checked = row.tags.includes(input.value) || (input.value === "人物出镜" && row.tags.includes("美女")); });
  } else {
    form.elements.track.value = ({ creators: "creator", leaders: "leader", scouts: "scout" })[state.currentView] || "creator";
    form.elements.platform.value = "douyin";
  }
  toggleScoutFields();
  if (!row) $(`input[name="${form.elements.track.value === "creator" ? "pet_direction" : form.elements.track.value === "leader" ? "leader_direction" : "scout_feature"}"]`, form)?.click();
  $("#editor-dialog").showModal();
}
function toggleScoutFields() {
  const track = $("#editor-form").elements.track.value;
  $$("[data-editor-track]").forEach((node) => { node.hidden = node.dataset.editorTrack !== track; });
  const label = $("[data-profile-label]");
  if (label) label.textContent = track === "leader" ? "抖音 / 小红书主页链接 *" : "抖音主页链接 *";
}
async function saveEditor(event) {
  event.preventDefault();
  const form = event.target;
  const data = {
    name: form.elements.name.value.trim(), track: form.elements.track.value, platform: form.elements.platform.value,
    profile_url: form.elements.profile_url.value.trim(), wechat_id: form.elements.wechat_id.value.trim(),
    contact_authorized: form.elements.contact_authorized.checked && Boolean(form.elements.wechat_id.value.trim()),
    notes: form.elements.notes.value.trim(), contacted: form.elements.contacted.checked,
  };
  if (data.track === "creator") {
    data.tags = $$('input[name="pet_direction"]:checked', form).map((input) => input.value);
    data.account_type = form.elements.account_type.value;
    data.sales_amount = Number(form.elements.sales_amount.value || 0);
    data.sales_level = form.elements.sales_level.value.trim();
    if (data.sales_amount || data.sales_level) data.sales_source = "手动录入";
  } else if (data.track === "leader") {
    data.tags = $$('input[name="leader_direction"]:checked', form).map((input) => input.value);
  } else {
    data.tags = $$('input[name="scout_feature"]:checked', form).map((input) => input.value);
    data.viral_url = form.elements.viral_url.value.trim();
    data.viral_views = Number(form.elements.viral_views.value || 0);
    data.viral_likes = Number(form.elements.viral_likes.value || 0);
  }
  const button = $("#save-candidate");
  button.disabled = true; button.textContent = "保存中…";
  try {
    await api(state.editingId ? `/api/candidates/${state.editingId}` : "/api/candidates", { method: state.editingId ? "PUT" : "POST", body: JSON.stringify(data) });
    $("#editor-dialog").close();
    await refresh();
    render();
    toast(state.editingId ? "线索已更新" : "线索已添加");
  } catch (error) { toast(error.message, "error"); }
  finally { button.disabled = false; button.textContent = "保存线索"; }
}

async function openDetailLegacy(id) {
  const row = state.candidates.find((item) => item.id === id);
  if (!row) return;
  state.detailId = id;
  let activities = [];
  try { activities = (await api(`/api/candidates/${id}/activities`)).items; } catch {}
  const contact = row.wechat_id && row.contact_authorized
    ? `<div class="contact-card"><div><small>已确认授权的微信号</small><b>${esc(row.wechat_id)}</b></div><button class="btn btn-soft btn-sm" data-action="copy" data-copy="${attr(row.wechat_id)}">复制</button></div>`
    : row.wechat_id ? `<div class="contact-card wait"><div><small>号码已保存，但尚未确认有权用于业务联系</small><b>${esc(row.wechat_id)}</b></div><button class="btn btn-ghost btn-sm" data-action="edit" data-id="${attr(row.id)}">去确认</button></div>`
      : `<div class="contact-card none"><div><small>联系方式</small><b>尚未录入，继续在授权范围内查找</b></div></div>`;
  $("#detail-content").innerHTML = `
    <div class="detail-hero"><div class="detail-top">${avatar(row)}<div class="detail-title"><h2>${esc(row.name)} ${row.is_demo ? '<i class="mini-tag demo">演示</i>' : ""}</h2><p>${esc(TRACK[row.track])} · ${esc(PLATFORM[row.platform])}${row.platform_id ? ` · ${esc(row.platform_id)}` : ""}</p></div><button class="icon-btn" data-action="close-detail">×</button></div>
      <div class="detail-tags">${row.tags.map((tag, i) => `<span class="mini-tag ${i === 1 ? "coral" : i === 2 ? "blue" : ""}">${esc(tag)}</span>`).join("")}<span class="status-pill ${esc(row.status)}">${esc(STATUS[row.status])}</span><span class="score-badge ${esc(row.fit.grade)}">${row.fit.score}</span></div></div>
    <div class="detail-body">
      <section class="detail-section"><h3>联系方式</h3>${contact}${row.contact_source ? `<p class="format-note">授权来源：${safeLink(row.contact_source, "打开原始页面")} · 仅保存在本机</p>` : ""}</section>
      <section class="detail-section"><h3>为什么推荐 · ${row.fit.score} 分 / ${esc(row.fit.grade)} 级</h3><div class="score-reasons">${row.fit.reasons.map((reason) => `<div class="reason">${esc(reason.reason)}<b>+${reason.points}</b></div>`).join("") || `<div class="reason">补充垂类、数据或联系方式后会自动计算推荐依据。</div>`}</div></section>
      <section class="detail-section"><h3>账号与数据</h3><div class="detail-grid">
        <div class="detail-data"><span>粉丝数</span><b>${compact(row.follower_count)}</b></div><div class="detail-data"><span>账号类型</span><b>${esc(ACCOUNT[row.account_type])}</b></div>
        <div class="detail-data"><span>销售额</span><b>${money(row.sales_amount)}</b></div><div class="detail-data"><span>带货等级</span><b>${esc(row.sales_level || "未导入")}</b></div>
        <div class="detail-data"><span>地区 / 属地</span><b>${esc(row.region || "未填写")}</b></div><div class="detail-data"><span>销售额来源</span><b>${esc(row.sales_source || "未填写")}</b></div>
        ${row.shop_url ? `<div class="detail-data"><span>抖店 / 证据链接</span><b>${safeLink(row.shop_url, "打开主页 ↗")}</b></div>` : ""}
        ${row.viral_url ? `<div class="detail-data"><span>爆款视频</span><b>${safeLink(row.viral_url, "查看视频 ↗")}</b></div>` : ""}
        ${row.viral_views ? `<div class="detail-data"><span>视频播放 / 互动</span><b>${compact(row.viral_views)}</b></div>` : ""}
        ${row.viral_likes ? `<div class="detail-data"><span>视频点赞</span><b>${compact(row.viral_likes)}</b></div>` : ""}
      </div>${row.bio ? `<p class="format-note">${esc(row.bio)}</p>` : ""}${row.notes ? `<p class="format-note"><b>内部备注：</b>${esc(row.notes)}</p>` : ""}</section>
      <section class="detail-section"><h3>来源记录</h3><div class="detail-grid"><div class="detail-data"><span>原始页面</span><b>${safeLink(row.profile_url || row.viral_url || row.source_url, "打开来源 ↗")}</b></div><div class="detail-data"><span>采集 / 导入说明</span><b>${esc(row.source_note || "手动创建")}</b></div></div></section>
      <section class="detail-section"><h3>跟进记录</h3>
        <form id="activity-form" class="activity-compose">
          <select name="type"><option value="wechat">微信沟通</option><option value="follow_up">跟进</option><option value="note">备注</option></select>
          <select name="status"><option value="">状态不变</option>${Object.entries(STATUS).filter(([key]) => !["archived"].includes(key)).map(([key, text]) => `<option value="${key}">改为：${text}</option>`).join("")}</select>
          <textarea name="content" rows="2" required placeholder="记录沟通要点、报价、寄样信息…"></textarea>
          <label class="field"><span>下次跟进（可选）</span><input name="next_followup_at" type="datetime-local"></label>
          <button class="btn btn-primary btn-sm" type="submit">保存跟进</button>
        </form>
        <div class="activity-list">${activities.length ? activities.map((item) => `<div class="activity"><b>${esc({ wechat: "微信沟通", follow_up: "跟进", note: "备注", status: "状态" }[item.type] || item.type)}</b><time>${dateTime(item.created_at)}</time><p>${esc(item.content)}${item.next_followup_at ? `\n下次跟进：${dateTime(item.next_followup_at)}` : ""}</p></div>`).join("") : `<div class="empty-mini">还没有跟进记录。第一次沟通后记下时间与要点，下次打开就知道该说什么。</div>`}</div>
      </section>
      <div class="dialog-actions" style="padding:14px 0 0"><button class="btn btn-danger btn-sm" data-action="delete" data-id="${attr(row.id)}">删除线索</button><button class="btn btn-ghost btn-sm" data-action="edit" data-id="${attr(row.id)}">编辑完整资料</button></div>
    </div>`;
  $("#activity-form").addEventListener("submit", saveActivity);
  $("#detail-dialog").showModal();
}
async function openDetail(id) {
  const row = state.candidates.find((item) => item.id === id);
  if (!row) return;
  state.detailId = id;
  const contact = row.wechat_id
    ? `<div class="contact-card ${row.contact_authorized ? "" : "wait"}"><div><small>${row.contact_authorized ? "已确认授权" : "待确认授权"}</small><b>${esc(row.wechat_id)}</b></div><button class="btn btn-soft btn-sm" data-action="copy" data-copy="${attr(row.wechat_id)}">复制</button></div>`
    : `<div class="contact-card none"><div><small>微信号</small><b>尚未录入</b></div></div>`;
  let keyData = "";
  if (row.track === "creator") {
    keyData = `<div class="detail-grid"><div class="detail-data"><span>宠物方向</span><b>${esc(directionText(row, ["小型犬", "猫咪"]))}</b></div><div class="detail-data"><span>账号类型</span><b>${esc(ACCOUNT[row.account_type])}</b></div><div class="detail-data"><span>蝉妈妈销售额</span><b>${money(row.sales_amount)}</b></div><div class="detail-data"><span>蝉妈妈带货等级</span><b>${esc(row.sales_level || "待导入")}</b></div></div>`;
  } else if (row.track === "leader") {
    keyData = `<div class="detail-grid"><div class="detail-data"><span>开团 / 饰品方向</span><b>${esc(directionText(row, ["开团", "宠物饰品", "宠物项圈", "宠物用品"]))}</b></div><div class="detail-data"><span>平台</span><b>${esc(PLATFORM[row.platform])}</b></div></div>`;
  } else {
    keyData = `<div class="detail-grid"><div class="detail-data"><span>场景与人物</span><b>${esc(directionText(row, ["高级生活场景", "人物出镜", "美女", "宠物饰品"]))}</b></div><div class="detail-data"><span>爆款视频</span><b>${row.viral_url ? safeLink(row.viral_url, "查看视频 ↗") : "待补充"}</b></div><div class="detail-data"><span>播放 / 互动量</span><b>${row.viral_views ? compact(row.viral_views) : "待采集"}</b></div><div class="detail-data"><span>点赞数</span><b>${row.viral_likes ? compact(row.viral_likes) : "待采集"}</b></div></div>`;
  }
  $("#detail-content").innerHTML = `
    <div class="detail-hero"><div class="detail-top">${avatar(row)}<div class="detail-title"><h2>${esc(row.name)}</h2><p>${esc(TRACK[row.track])} · ${esc(PLATFORM[row.platform])}</p></div><button class="icon-btn" data-action="close-detail">×</button></div><div class="detail-tags">${row.tags.map((tag, i) => `<span class="mini-tag ${i === 1 ? "coral" : i === 2 ? "blue" : ""}">${esc(tag)}</span>`).join("")}</div></div>
    <div class="detail-body"><section class="detail-section"><h3>主页</h3><div class="detail-data"><b>${safeLink(row.profile_url, "打开账号主页 ↗")}</b></div></section><section class="detail-section"><h3>关键要求</h3>${keyData}</section><section class="detail-section"><h3>联系方式</h3>${contact}</section><div class="dialog-actions" style="padding:14px 0 0"><button class="btn btn-danger btn-sm" data-action="delete" data-id="${attr(row.id)}">删除线索</button><button class="btn btn-ghost btn-sm" data-action="edit" data-id="${attr(row.id)}">编辑资料</button></div></div>`;
  $("#detail-dialog").showModal();
}
async function saveActivity(event) {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(event.target));
  try {
    await api(`/api/candidates/${state.detailId}/activities`, { method: "POST", body: JSON.stringify(data) });
    await refresh();
    render();
    await openDetail(state.detailId);
    toast("跟进已记录");
  } catch (error) { toast(error.message, "error"); }
}
async function deleteCandidate(id) {
  const row = state.candidates.find((item) => item.id === id);
  if (!window.confirm(`确定删除“${row?.name || "这条线索"}”吗？相关跟进记录也会从本机删除，且无法恢复。`)) return;
  try {
    await api(`/api/candidates/${id}`, { method: "DELETE" });
    $("#detail-dialog").close();
    await refresh(); render(); toast("线索已删除");
  } catch (error) { toast(error.message, "error"); }
}
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast("微信号已复制");
  } catch { toast("复制失败，请手动选择文本", "error"); }
}

$(".main-nav").addEventListener("click", (event) => {
  const button = event.target.closest("[data-view]");
  if (button) navigate(button.dataset.view);
});
$("#app-view").addEventListener("click", async (event) => {
  const target = event.target.closest("[data-action]");
  if (!target) return;
  const { action, id, view } = target.dataset;
  if (action === "detail") openDetail(id);
  if (action === "edit") { $("#detail-dialog").close(); openEditor(id); }
  if (action === "delete") deleteCandidate(id);
  if (action === "copy") copyText(target.dataset.copy || "");
  if (action === "navigate") navigate(view);
  if (action === "new") openEditor();
  if (action === "go-import") navigate("import");
  if (action === "go-creators") navigate("creators");
  if (action === "to-pipeline") navigate("pipeline");
  if (action === "open-install") $("#install-dialog").showModal();
  if (action === "download-template") downloadTemplate();
  if (action === "cancel-import") { state.importPreview = null; state.importResult = null; render(); }
  if (action === "commit-import") commitImport();
  if (action === "import-library") { state.importResult = null; navigate("creators"); }
  if (action === "export-all") exportReport();
  if (action === "export-creators") exportReport("creator");
  if (action === "export-contact") exportReport("", true);
  if (action === "clear-demo" && window.confirm("清空全部虚构演示线索？你之后导入或新建的数据不会受影响。")) {
    try { await api("/api/demo/clear", { method: "POST", body: "{}" }); await refresh(); render(); toast("演示数据已清空"); } catch (error) { toast(error.message, "error"); }
  }
  if (action === "discover") discoverNew(target.dataset.track);
  if (action === "confirm-results") confirmDiscoveryResults(target.dataset.runId, target);
});
$("#app-view").addEventListener("change", (event) => {
  const contacted = event.target.closest("[data-contacted-id]");
  if (contacted) {
    const id = contacted.dataset.contactedId;
    const checked = contacted.checked;
    api(`/api/candidates/${id}`, { method: "PUT", body: JSON.stringify({ contacted: checked }) })
      .then((updated) => {
        const row = state.candidates.find((item) => item.id === id);
        if (row) row.contacted = updated.contacted;
        contacted.nextElementSibling.textContent = checked ? "已建联" : "未确认";
        toast(checked ? "已标记为已建联" : "已取消建联标记");
        render();
        if (checked) $(".table-panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
      })
      .catch((error) => { contacted.checked = !checked; toast(error.message, "error"); });
    return;
  }
  const note = event.target.closest("[data-note-id]");
  if (note) {
    const id = note.dataset.noteId;
    api(`/api/candidates/${id}`, { method: "PUT", body: JSON.stringify({ notes: note.value.trim() }) })
      .then((updated) => {
        const row = state.candidates.find((item) => item.id === id);
        if (row) row.notes = updated.notes;
        toast("备注已保存");
      })
      .catch((error) => toast(error.message, "error"));
    return;
  }
  const referenceInput = event.target.closest("[data-reference-input]");
  if (referenceInput?.files?.[0]) {
    const track = referenceInput.dataset.referenceInput;
    const file = referenceInput.files[0];
    if (file.size > 8 * 1024 * 1024) return toast("参考图请控制在 8MB 以内", "error");
    const reader = new FileReader();
    reader.onload = () => { state.referenceImages[track] = { url: String(reader.result), name: file.name }; render(); toast("风格参考图已加入本次查找"); };
    reader.readAsDataURL(file);
    return;
  }
  const filter = event.target.closest("[data-filter]");
  if (!filter) return;
  state.filters[filter.dataset.filter] = filter.value;
  render();
});
$("#app-view").addEventListener("input", (event) => {
  const prompt = event.target.closest("[data-prompt]");
  if (prompt) state.discoveryPrompt[prompt.dataset.prompt] = prompt.value;
  const note = event.target.closest("[data-note-id]");
  if (note) {
    const row = state.candidates.find((item) => item.id === note.dataset.noteId);
    if (row) row.notes = note.value;
  }
});
$("#app-view").addEventListener("keydown", (event) => {
  if (event.key === "Enter" && event.target.matches(".kanban-card")) openDetail(event.target.dataset.id);
});
$("#add-candidate").addEventListener("click", () => openEditor());
$("#global-search").addEventListener("input", (event) => {
  state.filters.q = event.target.value;
  if (state.currentView === "overview") navigate("creators"); else render();
});
$("#editor-form").addEventListener("submit", saveEditor);
$("#editor-form").elements.track.addEventListener("change", toggleScoutFields);
$("#open-install").addEventListener("click", () => $("#install-dialog").showModal());
document.addEventListener("click", (event) => {
  const close = event.target.closest("[data-close]");
  if (close) $(`#${close.dataset.close}`).close();
});
$("#detail-content").addEventListener("click", (event) => {
  const target = event.target.closest("[data-action]");
  if (!target) return;
  if (target.dataset.action === "close-detail") $("#detail-dialog").close();
  if (target.dataset.action === "copy") copyText(target.dataset.copy || "");
  if (target.dataset.action === "edit") { $("#detail-dialog").close(); openEditor(target.dataset.id); }
  if (target.dataset.action === "delete") deleteCandidate(target.dataset.id);
});
for (const dialog of $$("dialog")) dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });

async function boot() {
  try {
    state.meta = await api("/api/meta");
    const path = state.meta.extensionPath || "extension";
    $("#extension-path").textContent = path;
    await refresh();
    $("#page-eyebrow").textContent = VIEWS[state.currentView][0];
    $("#page-title").textContent = VIEWS[state.currentView][1];
    render();
    startDiscoveryPolling();
  } catch (error) {
    $("#app-view").innerHTML = `<div class="empty-state"><div class="empty-art">!</div><h3>工作台暂时无法连接</h3><p>${esc(error.message)}。请确认启动窗口仍在运行，然后刷新页面。</p></div>`;
  }
}
boot();

let discoveryPolling = false;
let lastDiscoverySnapshot = "";
function startDiscoveryPolling() {
  if (discoveryPolling) return;
  discoveryPolling = true;
  setInterval(async () => {
    if (!["creators", "leaders", "scouts"].includes(state.currentView)) return;
    if ($("dialog[open]")) return;
    try {
      const stats = await api("/api/discover/stats");
      const snapshot = JSON.stringify(stats);
      if (snapshot === lastDiscoverySnapshot) return;
      lastDiscoverySnapshot = snapshot;
      state.discovery = stats;
      await refresh();
      render();
    } catch {}
  }, 2500);
}
