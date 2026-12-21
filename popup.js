const api = globalThis.browser ?? globalThis.chrome;
const $ = id => document.getElementById(id);
let accounts = [];
let unlocked = false;
let salt = null;
let key = null;

$("unlock").addEventListener("click", unlockVault);
$("add").addEventListener("click", addAccount);
$("save").addEventListener("click", saveVault);
$("run").addEventListener("click", runAccounts);
$("lock").addEventListener("click", lockVault);

async function unlockVault() {
  const master = $("master").value;
  if (master.length < 10) return setText("vaultState", "마스터 암호는 10자 이상이어야 합니다.");
  const stored = await api.storage.local.get("encryptedVault");
  if (stored.encryptedVault) {
    try {
      salt = fromB64(stored.encryptedVault.salt);
      key = await deriveKey(master, salt);
      const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(stored.encryptedVault.iv) }, key, fromB64(stored.encryptedVault.data));
      accounts = JSON.parse(new TextDecoder().decode(plain));
    } catch { key = null; return setText("vaultState", "암호가 올바르지 않거나 보관함이 손상되었습니다."); }
  } else {
    salt = crypto.getRandomValues(new Uint8Array(16));
    key = await deriveKey(master, salt);
    accounts = [];
  }
  unlocked = true;
  $("vault").hidden = true;
  $("manager").hidden = false;
  renderAccounts();
}
async function deriveKey(password, saltBytes) {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt: saltBytes, iterations: 310000, hash: "SHA-256" }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function saveVault() {
  if (!unlocked || !key) return;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(accounts)));
  await api.storage.local.set({ encryptedVault: { version: 1, salt: toB64(salt), iv: toB64(iv), data: toB64(new Uint8Array(data)) } });
  setText("status", "암호화 저장 완료");
}
function addAccount() {
  const email = $("email").value.trim();
  const password = $("password").value;
  if (!email || !password || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setText("status", "이메일과 비밀번호를 확인하세요.");
  if (accounts.some(a => a.email.toLowerCase() === email.toLowerCase())) return setText("status", "이미 등록된 계정입니다.");
  accounts.push({ email, password });
  $("email").value = ""; $("password").value = "";
  renderAccounts(); setText("status", "계정이 목록에 추가되었습니다. 암호화 저장을 누르세요.");
}
function renderAccounts() {
  $("accounts").replaceChildren();
  accounts.forEach((account, index) => {
    const li = document.createElement("li");
    const span = document.createElement("span"); span.textContent = account.email;
    const remove = document.createElement("button"); remove.textContent = "삭제"; remove.className = "secondary";
    remove.addEventListener("click", () => { accounts.splice(index, 1); renderAccounts(); });
    li.append(span, remove); $("accounts").append(li);
  });
}
async function runAccounts() {
  if (!accounts.length) return setText("status", "등록된 계정이 없습니다.");
  await saveVault();
  setText("status", "계정을 순서대로 처리하고 있습니다.");
  const response = await api.runtime.sendMessage({ type: "RUN_ACCOUNTS", accounts });
  setText("status", response?.ok ? response.results.map(r => r.email + ": " + r.message).join("\n") : (response?.error || "실행 실패"));
}
function lockVault() { accounts = []; key = null; unlocked = false; $("master").value = ""; $("manager").hidden = true; $("vault").hidden = false; }
function setText(id, value) { $(id).textContent = value; }
function toB64(bytes) { return btoa(String.fromCharCode(...bytes)); }
function fromB64(value) { return Uint8Array.from(atob(value), c => c.charCodeAt(0)); }