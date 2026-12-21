const api = globalThis.browser ?? globalThis.chrome;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let activeRun = false;

api.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "RUN_ACCOUNTS") return;
  if (activeRun) { sendResponse({ ok: false, error: "이미 실행 중입니다." }); return; }
  activeRun = true;
  runAccounts(message.accounts)
    .then(sendResponse)
    .catch(error => sendResponse({ ok: false, error: error.message }))
    .finally(() => { activeRun = false; });
  return true;
});

async function runAccounts(accounts) {
  const results = [];
  for (const account of accounts) {
    let tabId = null;
    try {
      const tab = await api.tabs.create({ url: "https://pixai.art/login", active: true });
      tabId = tab.id;
      const result = await waitForAccount(tabId, account, 8 * 60 * 1000);
      results.push({ email: account.email, ...result });
    } catch (error) {
      results.push({ email: account.email, ok: false, message: error.message });
    } finally {
      if (tabId !== null) await api.tabs.remove(tabId).catch(() => {});
    }
    await sleep(1500);
  }
  return { ok: true, results };
}

function waitForAccount(tabId, account, timeout) {
  return new Promise((resolve, reject) => {
    let finished = false;
    const timer = setTimeout(() => finish(new Error("처리 시간 초과")), timeout);
    const listener = (message, sender) => {
      if (sender.tab?.id !== tabId || finished) return;
      if (message?.type === "CLAIM_RESULT") finish(null, message.result);
      if (message?.type === "CLAIM_ERROR") finish(new Error(message.error || "처리 실패"));
    };
    const onUpdated = (id, info) => {
      if (id !== tabId || info.status !== "complete" || finished) return;
      // A full page navigation creates a new content-script instance. Re-send the
      // account only to this tab so the workflow can resume after navigation.
      setTimeout(() => {
        if (!finished) api.tabs.sendMessage(tabId, { type: "START_CLAIM", account }).catch(() => {});
      }, 500);
    };
    function finish(error, result) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      api.runtime.onMessage.removeListener(listener);
      api.tabs.onUpdated.removeListener(onUpdated);
      error ? reject(error) : resolve(result);
    }
    api.runtime.onMessage.addListener(listener);
    api.tabs.onUpdated.addListener(onUpdated);
    api.tabs.get(tabId).then(tab => {
      if (tab.status === "complete") api.tabs.sendMessage(tabId, { type: "START_CLAIM", account }).catch(() => {});
    }).catch(error => finish(error));
  });
}
