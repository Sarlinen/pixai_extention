const api = globalThis.browser ?? globalThis.chrome;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let activeRun = false;

api.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "RUN_ACCOUNTS") {
    if (activeRun) { sendResponse({ ok: false, error: "이미 실행 중입니다." }); return; }
    activeRun = true;
    runAccounts(message.accounts).then(result => sendResponse(result)).catch(error => sendResponse({ ok:false, error:error.message })).finally(() => { activeRun = false; });
    return true;
  }
  if (message?.type === "ACCOUNT_RESULT") {
    api.runtime.sendMessage({ type: "PROGRESS", result: message.result }).catch(() => {});
  }
});

async function runAccounts(accounts) {
  const results = [];
  for (const account of accounts) {
    try {
      await api.storage.local.set({ currentAccount: account.email });
      const tab = await api.tabs.create({ url: "https://pixai.art/", active: true });
      await waitForTabReady(tab.id, 30000);
      const result = await waitForAccount(tab.id, account, 8 * 60 * 1000);
      results.push({ email: account.email, ...result });
      await api.tabs.remove(tab.id).catch(() => {});
    } catch (error) {
      results.push({ email: account.email, ok: false, message: error.message });
    }
    await sleep(1500);
  }
  await api.storage.local.remove("currentAccount");
  return { ok: true, results };
}

function waitForTabReady(tabId, timeout) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { api.tabs.onUpdated.removeListener(listener); reject(new Error("PixAI 페이지 로딩 시간 초과")); }, timeout);
    const listener = (id, info) => {
      if (id === tabId && info.status === "complete") {
        clearTimeout(timer); api.tabs.onUpdated.removeListener(listener); resolve();
      }
    };
    api.tabs.onUpdated.addListener(listener);
    api.tabs.get(tabId).then(tab => {
      if (tab.status === "complete") { clearTimeout(timer); api.tabs.onUpdated.removeListener(listener); resolve(); }
    }).catch(error => { clearTimeout(timer); api.tabs.onUpdated.removeListener(listener); reject(error); });
  });
}

function waitForAccount(tabId, account, timeout) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error("처리 시간 초과")), timeout);
    const listener = (message, sender) => {
      if (sender.tab?.id !== tabId) return;
      if (message?.type === "CLAIM_RESULT") finish(null, message.result);
      if (message?.type === "CLAIM_ERROR") finish(new Error(message.error || "처리 실패"));
      if (message?.type === "LOGIN_REQUIRED") {
        api.tabs.sendMessage(tabId, { type: "LOGIN_WITH_EMAIL", account }).catch(() => {});
      }
    };
    function finish(error, result) {
      clearTimeout(timer); api.runtime.onMessage.removeListener(listener);
      error ? reject(error) : resolve(result);
    }
    api.runtime.onMessage.addListener(listener);
    api.tabs.sendMessage(tabId, { type: "START_CLAIM", account }).catch(() => {});
  });
}