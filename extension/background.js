const API = "http://127.0.0.1:4318";

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "PETLINK_RUN_RESULTS") return false;
  fetch(`${API}/api/discover/run-results`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-PetLink-Client": "extension" },
    body: JSON.stringify(message.payload),
  })
    .then(async (response) => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || `请求失败（${response.status}）`);
      sendResponse({ ok: true, data });
    })
    .catch((error) => sendResponse({ ok: false, error: error.message || "无法连接宠链工作台" }));
  return true;
});
