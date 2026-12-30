export function findCaptureTarget(rows, parsed) {
  if (parsed.profile_url) {
    const byUrl = rows.find((row) => row.profile_url === parsed.profile_url);
    if (byUrl) return byUrl;
  }
  if (parsed.platform_id) {
    return rows.find((row) =>
      row.platform === parsed.platform
      && row.platform_id
      && row.platform_id.toLowerCase() === parsed.platform_id.toLowerCase()
    ) || null;
  }
  return null;
}

export function mergeCapturePatch(existing, parsed, meta = {}) {
  const patch = { ...parsed };
  let isShopPage = false;
  try { isShopPage = /(^|\.)jinritemai\.com$/i.test(new URL(parsed.source_url).hostname); } catch {}

  // A shop/authorisation capture enriches an existing creator. It must not
  // replace the public profile identity with the shop page title.
  if (isShopPage) {
    for (const key of ["name", "bio", "profile_url", "viral_url", "platform_id", "region", "avatar_url"]) delete patch[key];
  } else if (existing.name && !/^待补充/.test(existing.name)) delete patch.name;

  // Empty/unconfirmed captures are enrichments, not deletion instructions.
  if (!meta.contactStored) for (const key of ["wechat_id", "contact_authorized", "contact_source"]) delete patch[key];
  if (!patch.profile_url) delete patch.profile_url;
  if (!patch.shop_url) delete patch.shop_url;
  if (!patch.viral_url) delete patch.viral_url;
  if (!patch.platform_id) delete patch.platform_id;
  if (!patch.bio) delete patch.bio;
  if (patch.account_type === "unknown") delete patch.account_type;
  if (!patch.follower_count) delete patch.follower_count;
  if (!patch.tags?.length) delete patch.tags;
  return patch;
}
