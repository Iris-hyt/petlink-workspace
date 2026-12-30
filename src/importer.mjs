import { canonicalField, normalizeImportRow, normalizeUrl } from "./parser.mjs";
import { createCandidate, getCandidate, listCandidates, updateCandidate } from "./db.mjs";

export const FIELD_LABELS = {
  name: "达人昵称", platform: "平台", track: "线索类型", platform_id: "平台账号ID", profile_url: "主页链接",
  follower_count: "粉丝数", sales_amount: "销售额", sales_level: "带货等级", account_type: "账号/带货类型",
  wechat_id: "微信号", shop_url: "抖店主页", region: "地区", bio: "简介", viral_url: "爆款视频链接",
  viral_views: "播放量/互动量", viral_likes: "点赞数", status: "跟进状态",
};

export function buildPreview(rows, options = {}) {
  if (!rows.length) throw new Error("文件中没有数据行");
  const headers = [...new Set(rows.flatMap((row) => Object.keys(row)))].slice(0, 100);
  if (headers.length > 80) throw new Error("列数超过 80，请确认选择了正确的数据表");
  const mapping = Object.fromEntries(headers.map((header) => [header, canonicalField(header)]).filter(([, field]) => field));
  const normalized = [];
  let skipped = 0;
  for (const raw of rows.slice(0, 20000)) {
    const row = normalizeImportRow(raw, mapping);
    if (!row.name && !row.platform_id && !row.profile_url) {
      skipped += 1;
      continue;
    }
    row.name = row.name || row.platform_id || "待补充达人名称";
    row.track = row.track || options.track || "creator";
    row.platform = row.platform || options.platform || "douyin";
    normalized.push(row);
  }
  if (!normalized.length) throw new Error("没有识别到昵称、达人ID或主页链接，请检查表头");
  return {
    headers,
    mapping,
    fieldLabels: FIELD_LABELS,
    recognizedCount: Object.keys(mapping).length,
    totalRows: rows.length,
    validRows: normalized.length,
    skipped,
    sample: normalized.slice(0, 8),
    rows: normalized,
    options,
  };
}

function matchesExisting(rows, item) {
  if (item.platform_id) {
    const exact = rows.find((row) => row.platform === item.platform && row.platform_id && row.platform_id.toLowerCase() === item.platform_id.toLowerCase());
    if (exact) return exact;
  }
  const url = normalizeUrl(item.profile_url || "");
  if (url) return rows.find((row) => row.profile_url && normalizeUrl(row.profile_url) === url);
  return null;
}

export function commitImport(db, preview, sourceName = "表格导入", contactAuthorized = false) {
  const existingRows = listCandidates(db);
  const result = { added: 0, updated: 0, skipped: preview.skipped || 0, errors: [] };
  for (let index = 0; index < preview.rows.length; index += 1) {
    const item = { ...preview.rows[index] };
    try {
      const existing = matchesExisting(existingRows, item);
      const patch = {
        ...item,
        source_note: `${sourceName} · ${preview.format || "表格导入"} · 第 ${index + 1} 条有效记录`,
      };
      if (patch.profile_url) patch.source_url = patch.profile_url;
      if (patch.wechat_id) {
        patch.contact_authorized = contactAuthorized;
        patch.contact_source = contactAuthorized ? sourceName : "";
        // An enrichment file must never downgrade or replace a contact that was
        // already confirmed in the local relationship record.
        if (existing?.wechat_id) {
          delete patch.wechat_id;
          delete patch.contact_authorized;
          delete patch.contact_source;
        }
      }
      if ("sales_amount" in patch || "sales_level" in patch) patch.sales_source = sourceName;
      delete patch.platform;
      delete patch.track;
      if (existing) {
        delete patch.platform;
        delete patch.track;
        delete patch.status;
        delete patch.is_demo;
        const updated = updateCandidate(db, existing.id, patch);
        const position = existingRows.findIndex((row) => row.id === existing.id);
        if (position >= 0) existingRows[position] = updated;
        result.updated += 1;
      } else {
        const created = createCandidate(db, { ...item, source_note: patch.source_note, source_url: patch.source_url || "", sales_source: patch.sales_source || "", contact_authorized: patch.contact_authorized || false, contact_source: patch.contact_source || "" });
        existingRows.push(created);
        result.added += 1;
      }
    } catch (error) {
      result.errors.push({ row: index + 1, message: error.message });
    }
  }
  return result;
}
