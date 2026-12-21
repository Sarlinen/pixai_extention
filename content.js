(() => {
  if (globalThis.__pixaiClaimerLoaded) return;
  globalThis.__pixaiClaimerLoaded = true;
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  let account = null;
  let running = false;

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === "START_CLAIM") {
      account = message.account;
      if (!running) run().catch(error => report("CLAIM_ERROR", { error: describeError(error) }));
    }
    if (message?.type === "LOGIN_WITH_EMAIL" && message.account) {
      account = message.account;
      fillEmailLogin().catch(error => report("CLAIM_ERROR", { error: describeError(error) }));
    }
  });

  async function run() {
    running = true;
    try {
      await waitForCloudflare();
      await sleep(1200);
      if (!isLoggedIn()) {
        const opened = await openEmailLogin();
        if (!opened) throw new Error("이메일 로그인 화면을 찾지 못했습니다.");
        await fillEmailLogin();
        await waitFor(() => isLoggedIn() || (!isLoginPage() && !hasVisibleCredentialForm()), 180000);
      }
      await waitForCloudflare();
      await closeOverlays();
      await sleep(800);
      if (!/\/profile(?:\/|$)/.test(location.pathname)) { location.href = "https://pixai.art/profile"; return; }
      await waitFor(() => /\/profile/.test(location.pathname), 30000);
      await waitForCloudflare();
      await closeOverlays();
      const credits = findTextButton(["credits", "credit", "크레딧"]);
      if (credits && !/credits?/i.test(location.pathname)) {
        credits.click();
        await sleep(900);
      }
      const claimed = await claimDailyCredits();
      report("CLAIM_RESULT", { result: { ok: claimed, message: claimed ? "청구 완료 또는 이미 청구됨" : "청구 버튼을 찾지 못함" } });
    } finally { running = false; }
  }

  function isLoginPage() {
    return /\/(?:[a-z]{2}\/)?login(?:\/|$)/i.test(location.pathname);
  }
  function hasVisibleCredentialForm() {
    return [...document.querySelectorAll('#username,input[type="email"],input[name*="email" i],input[autocomplete="username"],#password,input[type="password"]')].some(visible);
  }
  function isLoggedIn() {
    // A profile navigation link may be visible even while the login dialog is open.
    // A visible credential form always means the user is not authenticated yet.
    const emailField = document.querySelector('#username,input[type="email"],input[name*="email" i],input[autocomplete="username"]');
    const passwordField = document.querySelector('#password,input[type="password"]');
    if ((emailField && visible(emailField)) || (passwordField && visible(passwordField))) return false;

    // Require a user-specific account control, not just any link containing /profile.
    const accountControl = document.querySelector(
      'button[aria-label*="account" i],button[aria-label*="profile" i],[data-testid*="avatar" i],[data-testid*="user-menu" i],a[href^="/profile/"]'
    );
    return !!(accountControl && visible(accountControl));
  }
  async function openEmailLogin() {
    const emailSelector = '#username,input[type="email"],input[name*="email" i],input[autocomplete="username"]';
    const emailInput = document.querySelector(emailSelector);
    const passwordInput = document.querySelector('#password,input[type="password"]');
    if (visible(emailInput) || visible(passwordInput)) return true;

    // PixAI's /ko/login page already displays the login choices.
    // Select the email option first; clicking a generic "로그인" button here can leave/reopen the page.
    let emailChoice = [...document.querySelectorAll("button,a,[role=button]")].find(el =>
      visible(el) && /이메일로 계속하기|continue with email/i.test((el.innerText || el.getAttribute("aria-label") || "").trim())
    );
    if (!emailChoice) {
      emailChoice = [...document.querySelectorAll("button,a,[role=button]")].find(el =>
        visible(el) && /email|이메일/i.test((el.innerText || el.getAttribute("aria-label") || "").trim())
      );
    }

    if (!emailChoice && !/\/login(?:\/|$)/i.test(location.pathname)) {
      const signIn = findTextButton(["sign in", "log in", "로그인"]);
      if (signIn) { signIn.click(); await sleep(1000); }
      emailChoice = [...document.querySelectorAll("button,a,[role=button]")].find(el =>
        visible(el) && /이메일로 계속하기|continue with email|email|이메일/i.test((el.innerText || el.getAttribute("aria-label") || "").trim())
      );
    }

    if (emailChoice) {
      emailChoice.click();
      await waitFor(() => {
        const email = document.querySelector(emailSelector);
        const password = document.querySelector('#password,input[type="password"]');
        return visible(email) || visible(password);
      }, 15000);
    }
    return !!document.querySelector(emailSelector);
  }
  async function fillEmailLogin() {
    await waitFor(() => {
      const email = document.querySelector('#username,input[type="email"],input[name*="email" i],input[autocomplete="username"]');
      const password = document.querySelector('#password,input[type="password"]');
      return visible(email) && visible(password);
    }, 30000);
    const email = document.querySelector('#username,input[type="email"],input[name*="email" i],input[autocomplete="username"]');
    const password = document.querySelector('#password,input[type="password"]');
    if (!email || !password) throw new Error("이메일 로그인 입력란을 찾지 못했습니다.");

    setNativeValue(email, account.email);
    setNativeValue(password, account.password);

    // Do not submit until PixAI itself enables the login button.
    const submit = await waitForEnabledLoginButton(email, password, 60000);
    if (!submit) throw new Error("로그인 버튼이 활성화되지 않았습니다. 입력값 또는 PixAI의 추가 확인 절차를 확인해 주세요.");
    submit.click();

    const deadline = Date.now() + 60000;
    while (Date.now() < deadline) {
      await waitForCloudflare();
      const stillHasLoginForm = [...document.querySelectorAll('#password,input[type="password"]')].some(visible);
      const errorText = [...document.querySelectorAll('[role="alert"],[aria-live="assertive"],.text-red-500,.text-danger')]
        .filter(visible).map(el => el.innerText || "").join(" ").trim();
      if (errorText) throw new Error("PixAI 로그인 오류: " + errorText.slice(0, 180));
      if (!stillHasLoginForm && (!isLoginPage() || isLoggedIn())) return;
      await sleep(1000);
    }
    throw new Error("로그인 제출 후에도 로그인 화면이 유지됩니다. PixAI의 오류 메시지를 확인해야 합니다.");
  }
  async function waitForCloudflare() {
    const deadline = Date.now() + 180000;
    while (Date.now() < deadline) {
      const challenge = document.querySelector('iframe[src*="challenges.cloudflare.com"],iframe[src*="turnstile"],.cf-turnstile,#challenge-running') ||
        /checking your browser|verify you are human|cloudflare|잠시만 기다려/i.test(document.title + " " + (document.body?.innerText || "").slice(0, 1200));
      if (!challenge) return;
      await sleep(5000);
    }
    throw new Error("CAPTCHA 대기 시간 초과");
  }
  async function closeOverlays() {
    for (let pass = 0; pass < 8; pass++) {
      const dialogs = [...document.querySelectorAll('[role="dialog"],[aria-modal="true"],[data-state="open"]')];
      const closeButtons = [...document.querySelectorAll('button[aria-label*="close" i],button[title*="close" i],button[aria-label*="닫기"]')];
      let clicked = false;
      for (const button of closeButtons) {
        if (visible(button) && !/claim|collect|받기|청구/i.test(button.innerText || "")) { button.click(); clicked = true; await sleep(180); }
      }
      if (!dialogs.length && !clicked) break;
      await sleep(250);
    }
  }
  async function claimDailyCredits() {
    const candidates = [...document.querySelectorAll("button,a,[role=button]")].filter(visible);
    const button = candidates.find(el => /daily claim|claim daily credits|받기|청구/i.test((el.innerText || el.getAttribute("aria-label") || "").trim()));
    if (button) { button.click(); await sleep(1200); return true; }
    return /claimed|already claimed|已领取|已領取|已领取|받았/i.test(document.body?.innerText || "");
  }
  function findTextButton(words) {
    return [...document.querySelectorAll("button,a,[role=button]")].find(el => visible(el) && words.some(word => (el.innerText || "").toLowerCase().includes(word.toLowerCase())));
  }
  function visible(el) { if (!el || typeof el.getBoundingClientRect !== "function") return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }
  function setNativeValue(el, value) {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")?.set;
    setter ? setter.call(el, value) : el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }
  async function waitForEnabledLoginButton(email, password, timeout) {
    const form = email.closest("form") || password.closest("form");
    if (!form) throw new Error("로그인 입력란을 포함한 form을 찾지 못했습니다.");
    const deadline = Date.now() + timeout;
    let enabledSince = 0;
    while (Date.now() < deadline) {
      const valuesReady =
        String(email.value || "").trim() === String(account.email || "").trim() &&
        String(password.value || "").length > 0;
      const button = [...form.querySelectorAll('button[type="submit"],input[type="submit"],button')].find(el => {
        if (!visible(el)) return false;
        const label = (el.innerText || el.value || el.getAttribute("aria-label") || "").trim();
        return /^(계속하기|continue)$/i.test(label) &&
          !el.disabled &&
          !el.hasAttribute("disabled") &&
          el.getAttribute("aria-disabled") !== "true";
      });
      if (valuesReady && button) {
        if (!enabledSince) enabledSince = Date.now();
        if (Date.now() - enabledSince >= 1500) return button;
      } else {
        enabledSince = 0;
      }
      await sleep(250);
    }
    return null;
  }
  function waitFor(test, timeout) {
    return new Promise((resolve, reject) => {
      const start = Date.now();
      const timer = setInterval(() => {
        try { if (test()) { clearInterval(timer); resolve(true); } else if (Date.now() - start > timeout) { clearInterval(timer); reject(new Error("페이지 응답 시간 초과")); } }
        catch (e) { clearInterval(timer); reject(e); }
      }, 500);
    });
  }
  function describeError(error) {
    const visibleInputs = [...document.querySelectorAll("input")].filter(visible).map(el => ({
      id: el.id, type: el.type, name: el.name, placeholder: el.placeholder
    }));
    const visibleButtons = [...document.querySelectorAll("button,[role=button]")].filter(visible).map(el => ({
      text: (el.innerText || el.getAttribute("aria-label") || "").trim().slice(0, 100),
      disabled: !!el.disabled,
      ariaDisabled: el.getAttribute("aria-disabled")
    })).slice(0, 20);
    return [
      error?.stack || error?.message || String(error),
      "URL: " + location.href,
      "TITLE: " + document.title,
      "INPUTS: " + JSON.stringify(visibleInputs),
      "BUTTONS: " + JSON.stringify(visibleButtons)
    ].join("\\n");
  }
  function report(type, data) { chrome.runtime.sendMessage({ type, ...data }); }
})();