"use strict";
/* My Developer Hub — vanilla JS + Supabase */
const APP_VERSION = "2.0.0";
const $ = (s, el) => (el || document).querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const cfg = window.APP_CONFIG || {};
/* Theme: Glassy Green (default, serif headings) <-> Pure Black dark toggle.
   Chosen in the design test; persisted per device, applied instantly. */
const THEME_KEY = "devhub-theme";
const currentTheme = () => document.documentElement.dataset.theme === "black" ? "black" : "glassy";
function applyTheme(name, persist){
  const t = name === "black" ? "black" : "glassy";
  document.documentElement.dataset.theme = t;
  const meta = document.querySelector('meta[name="theme-color"]');
  if(meta) meta.setAttribute("content", t === "black" ? "#000000" : "#0c2118");
  if(persist){ try { localStorage.setItem(THEME_KEY, t); } catch(e){} }
  document.querySelectorAll("[data-theme-toggle]").forEach(b => {
    const black = t === "black";
    b.setAttribute("aria-pressed", String(black));
    b.setAttribute("aria-label", black ? "Switch to Glassy Green theme" : "Switch to Pure Black dark theme");
    b.title = black ? "Glassy Green" : "Dark";
    const lbl = b.querySelector("[data-theme-label]");
    if(lbl) lbl.textContent = black ? "Glassy" : "Dark";
  });
  document.querySelectorAll("[data-theme-option]").forEach(b => {
    const on = b.dataset.themeOption === t;
    b.classList.toggle("active", on);
    b.setAttribute("aria-pressed", String(on));
  });
}
window.setTheme = name => { applyTheme(name, true); toast(name === "black" ? "Pure Black dark theme on" : "Glassy Green theme on"); };
window.toggleTheme = () => window.setTheme(currentTheme() === "black" ? "glassy" : "black");
try { applyTheme(localStorage.getItem(THEME_KEY) === "black" ? "black" : "glassy", false); }
catch(e){ applyTheme("glassy", false); }

const configured = cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY &&
  !cfg.SUPABASE_URL.includes("PASTE_") && !cfg.SUPABASE_ANON_KEY.includes("PASTE_");
/* Remember me: checked -> localStorage (stays signed in), unchecked -> sessionStorage (gone when tab closes) */
const rememberMe = () => { try { return localStorage.getItem("devhub-remember") !== "no"; } catch(e){ return true; } };
const authStorage = {
  getItem: k => { try { return localStorage.getItem(k) ?? sessionStorage.getItem(k); } catch(e){ return null; } },
  setItem: (k, v) => { try {
    if (rememberMe()) { localStorage.setItem(k, v); sessionStorage.removeItem(k); }
    else { sessionStorage.setItem(k, v); localStorage.removeItem(k); }
  } catch(e){} },
  removeItem: k => { try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch(e){} }
};
/* Capture the reset-link hash before Supabase consumes it (detectSessionInUrl) */
const initialHash = new URLSearchParams(location.hash.replace(/^#/, ""));
const recoveryLinkError = initialHash.get("error_description") || initialHash.get("error") || "";
let recoveryMode = initialHash.get("type") === "recovery" ||
  (initialHash.get("error_code") === "otp_expired" && /recovery|password/i.test(recoveryLinkError));
let recoveryState = recoveryLinkError && recoveryMode ? "error" : "checking"; // checking | ready | success | error
let recoveryTimer = null;
/* Email-confirmation arrival on index (old links pointed here; new ones go
   to confirm.html). type=signup + tokens = just confirmed -> welcome toast.
   An expired/invalid confirmation link explains itself + offers resend. */
const confirmArrival = !recoveryMode && initialHash.get("type") === "signup" &&
  !!(initialHash.get("access_token") || initialHash.get("refresh_token"));
const confirmLinkError = !recoveryMode && !!(initialHash.get("error") || initialHash.get("error_code"))
  ? "That confirmation link is invalid or has expired. Type your email below and tap \u201CResend confirmation email\u201D for a fresh one."
  : "";
let confirmToastShown = false;
const requestedTab = new URLSearchParams(location.search).get("tab");
let pendingEmail = ""; // prefill sign-in after sign-up / resend
/* Where confirmation emails should land: confirm.html next to this page.
   Works at devhub.seyam.me/ and tanzil-alam.github.io/my-developer-hub/.
   Inside the Capacitor app (non-http origin) the email must open the real
   website, so fall back to the public confirm page. */
const confirmPageUrl = () => /^https?:$/.test(location.protocol)
  ? location.origin + location.pathname.replace(/[^/]*$/, "") + "confirm.html"
  : "https://devhub.seyam.me/confirm.html";
/* Resend cooldown: Supabase allows one confirmation email per minute per
   user (and its built-in email has an hourly project limit), so the button
   counts down instead of silently failing. Persisted across refreshes. */
const RESEND_COOLDOWN_MS = 60000;
const resendCooldownUntil = () => { try { return Number(localStorage.getItem("devhub-resend-until")) || 0; } catch(e){ return 0; } };
const startResendCooldown = () => { try { localStorage.setItem("devhub-resend-until", String(Date.now() + RESEND_COOLDOWN_MS)); } catch(e){} };
let resendTimer = null;
/* Email rate counter: Supabase built-in email allows only a few per hour.
   Track sends from this device so the limit is visible, not a surprise. */
const emailSends = () => { try { return (JSON.parse(localStorage.getItem("devhub-email-sends")||"[]")).filter(t => Date.now()-t < 3600000); } catch(e){ return []; } };
const recordEmailSend = () => { try { const a = emailSends(); a.push(Date.now()); localStorage.setItem("devhub-email-sends", JSON.stringify(a)); } catch(e){} paintEmailCounter(); };
let emailCounterTimer = null;
const paintEmailCounter = () => { const el = document.querySelector("#emailCounter"); if(!el) return;
  const a = emailSends(); const n = a.length;
  const mmss = ms => { const t = Math.max(0, Math.ceil(ms/1000)); return Math.floor(t/60) + ":" + String(t%60).padStart(2,"0"); };
  const cooldown = resendCooldownUntil() - Date.now();
  const hourly = n >= 4 ? (a[0] + 3600000 - Date.now()) : 0;
  if(hourly > 0) el.textContent = `Email limit reached — next email in ${mmss(hourly)}`;
  else if(cooldown > 0) el.textContent = `Next email in ${mmss(cooldown)}`;
  else el.textContent = `Email ready`;
  clearInterval(emailCounterTimer);
  if(hourly > 0 || cooldown > 0) emailCounterTimer = setInterval(paintEmailCounter, 500); };
const sb = configured && window.supabase ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY,
  { auth:{ storage:authStorage, persistSession:true, detectSessionInUrl:true } }) : null;

/* ---------------- Google sign-in inside the APK ----------------
   In the native app Google must return to the APP via a custom-scheme
   deep link, not to the website. Supabase redirect allow-list must contain
   com.tanzil.developerhub://auth/callback (Authentication -> URL Configuration).
   The Android intent-filter for this scheme is injected at build time by
   .github/workflows/build-apk.yml. On web, redirect stays origin+pathname. */
const APP_DEEP_LINK = "com.tanzil.developerhub://auth/callback";
const oauthRedirectTo = () => isNativeApp() ? APP_DEEP_LINK : location.origin + location.pathname;
/* Email links (reset password) must open the real website from the app. */
const webAppUrl = () => (/^https?:$/.test(location.protocol) && !isNativeApp())
  ? location.origin + location.pathname : "https://devhub.seyam.me/";
let lastDeepLink = "";
async function handleDeepLink(url){
  if(!url || !sb || url === lastDeepLink) return;
  let parsed;
  try { parsed = new URL(url); } catch(e){ return; }
  if(parsed.protocol !== "com.tanzil.developerhub:") return;
  lastDeepLink = url;
  /* Cold-start launch URL can replay on later launches; never reuse tokens. */
  try {
    const seen = localStorage.getItem("devhub-deeplink-seen") || "";
    const fingerprint = url.slice(0, 220);
    if(seen === fingerprint) return;
    localStorage.setItem("devhub-deeplink-seen", fingerprint);
  } catch(e){}
  const hash = new URLSearchParams((parsed.hash || "").replace(/^#/, ""));
  const query = parsed.searchParams;
  const get = k => hash.get(k) || query.get(k);
  const closeBrowser = () => { try {
    const B = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Browser;
    if(B && B.close) B.close();
  } catch(e){} };
  const errMsg = get("error_description") || get("error");
  if(errMsg){
    closeBrowser();
    renderAuth(decodeURIComponent(String(errMsg).replace(/\+/g, " ")));
    return;
  }
  try {
    let session = null;
    const code = get("code");
    const accessToken = get("access_token"), refreshToken = get("refresh_token");
    if(code){
      const { data, error } = await sb.auth.exchangeCodeForSession(code);
      if(error) throw error;
      session = data.session;
    } else if(accessToken && refreshToken){
      const { data, error } = await sb.auth.setSession(
        { access_token: accessToken, refresh_token: refreshToken });
      if(error) throw error;
      session = data.session;
    } else return;
    closeBrowser();
    user = session ? session.user : user;
    section = "dashboard";
    toast("Signed in with Google \u2014 welcome!");
    loadAll();
  } catch(e){
    closeBrowser();
    renderAuth("Google sign-in did not finish. " + (e.message || "Please try again."));
  }
}
function initDeepLinks(){
  if(!isNativeApp()) return;
  const plugins = (window.Capacitor && window.Capacitor.Plugins) || {};
  const App = plugins.App;
  if(!App || !App.addListener) return;
  App.addListener("appUrlOpen", event => { if(event && event.url) handleDeepLink(event.url); });
  if(App.getLaunchUrl)
    App.getLaunchUrl().then(r => { if(r && r.url) handleDeepLink(r.url); }).catch(() => {});
}

let user = null, drawerOpen = false;
const requestedSection = new URLSearchParams(location.search).get("section");
let section = ["dashboard","bank","parts","projects","settings"].includes(requestedSection)
  ? requestedSection : "dashboard";
let profile = { name:"", age:null, hackatime_key:"", currency:"$", water_goal_ml:2000 };
let authTab = requestedTab === "signup" ? "signup" : "signin", lastSection = null, navThumbPos = null;
let bank = [], parts = [], projects = [], projectParts = [], fitness = [];
let gh = null; // {total, streak, days:[{date,count,level}], repos:[...]}
let hacka = null; // {todaySec, days:[{date,sec}]}
let bankQuery = "", partsQuery = "";

const SECTIONS = [["dashboard","Dashboard"],["bank","Savings"],["parts","Parts"],
  ["projects","Ongoing Projects"],["settings","Settings"]];
const githubUsername = () => { try { const stored = localStorage.getItem("devhub-github");
  if(stored !== null) return stored.trim();
  return String((user && user.user_metadata && user.user_metadata.github) || "").trim();
  } catch(e){ return ""; } };
const todayStr = () => { const d=new Date(); return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0"); };

/* Clean line SVG icons (no emojis anywhere in the UI) */
const ICON_PATHS = {
  dashboard:'<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>',
  bank:'<path d="M4 9.5 12 4l8 5.5M5.5 9.5v8M10 9.5v8M14 9.5v8M18.5 9.5v8M4 20h16"/>',
  parts:'<rect x="7" y="7" width="10" height="10" rx="2.5"/><path d="M10 7V4.5M14 7V4.5M10 19.5V17M14 19.5V17M7 10H4.5M7 14H4.5M19.5 10H17M19.5 14H17"/>',
  projects:'<path d="M5 19.5v-14A1.5 1.5 0 0 1 6.5 4H11l1.5 2.5H18A1.5 1.5 0 0 1 19.5 8v10A1.5 1.5 0 0 1 18 19.5H6.5A1.5 1.5 0 0 1 5 18Z"/>',
  settings:'<circle cx="12" cy="12" r="3.2"/><path d="M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3M6 6l2.1 2.1M15.9 15.9 18 18M18 6l-2.1 2.1M8.1 15.9 6 18"/>',
  github:'<path d="M9 19.5c-4 1.2-4-2-5.5-2.5M15 21v-3.2c0-1 .3-1.6 1.1-2.2 3.4-.4 5-1.7 5-4.8 0-1.4-.5-2.5-1.3-3.4.2-.5.6-1.6-.1-3.3 0 0-1.1-.3-3.6 1.3a12.6 12.6 0 0 0-6.2 0C7.4 3.8 6.3 4.1 6.3 4.1c-.7 1.7-.3 2.8-.1 3.3-.8.9-1.3 2-1.3 3.4 0 3.1 1.6 4.4 5 4.8.7.6 1 1.2 1 2.2V21"/>',
  code:'<path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14"/>',
  clock:'<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  flame:'<path d="M12 3.5c.8 3-1.2 4.6-2.4 6C8.5 10.8 8 12 8 13.5A4.5 4.5 0 0 0 12.5 18 4.6 4.6 0 0 0 17 13.4c0-1.8-.8-3.2-1.8-4.6-.5 1-1.2 1.6-2.1 2 .3-2.4-.2-5-1.1-7.3Z"/>',
  drop:'<path d="M12 3.8c2.8 3.6 5.5 7 5.5 10.2a5.5 5.5 0 0 1-11 0C6.5 10.8 9.2 7.4 12 3.8Z"/>',
  activity:'<path d="M3.5 12h4l2-5 4 10 2-5h5"/>',
  star:'<path d="m12 4 2.3 4.9 5.2.7-3.8 3.7.9 5.2L12 16l-4.6 2.5.9-5.2L4.5 9.6l5.2-.7Z"/>',
  arrowDown:'<path d="M12 4v13M6.5 12.5 12 18l5.5-5.5"/>',
  arrowUp:'<path d="M12 20V7M6.5 11.5 12 6l5.5 5.5"/>',
  camera:'<rect x="3.5" y="7" width="17" height="12.5" rx="2.5"/><circle cx="12" cy="13.2" r="3.4"/><path d="M8.5 7l1.2-2.5h4.6L15.5 7"/>',
  menu:'<path d="M4.5 7h15M4.5 12h15M4.5 17h15"/>',
  x:'<path d="m6 6 12 12M18 6 6 18"/>',
  refresh:'<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.8 3.8v4h-4"/>',
  external:'<path d="M14 4.5h5.5V10M19.5 4.5 11 13M9 5.5H6a2 2 0 0 0-2 2V18a2 2 0 0 0 2 2h10.5a2 2 0 0 0 2-2v-3"/>',
  check:'<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  calendar:'<rect x="4" y="5.5" width="16" height="15" rx="2.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>',
  trophy:'<path d="M8 4.5h8V10a4 4 0 0 1-8 0Z"/><path d="M8 6H5a3 3 0 0 0 3.2 3M16 6h3a3 3 0 0 1-3.2 3M12 14v3.5M8.5 20.5h7M10 17.5h4l.7 3H9.3Z"/>',
  mail:'<rect x="3.5" y="5.5" width="17" height="13" rx="2.5"/><path d="m4.5 7 7.5 6 7.5-6"/>',
  search:'<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  download:'<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  target:'<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.8"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/>',
  alert:'<path d="M12 4 3.5 19.5h17Z"/><path d="M12 10v4.5"/><circle cx="12" cy="17.2" r="1" fill="currentColor" stroke="none"/>',
  keyboard:'<rect x="3" y="6.5" width="18" height="11" rx="2.5"/><path d="M6.5 10h.01M10 10h.01M13.5 10h.01M17 10h.01M7 14h10"/>',
  logout:'<path d="M14 5h3.5A1.5 1.5 0 0 1 19 6.5v11A1.5 1.5 0 0 1 17.5 19H14M10 8l-4 4 4 4M6 12h9"/>',
  moon:'<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5Z"/>',
  leaf:'<path d="M5 19C5 11 10 5.5 19 5c.5 9-4.5 14-12.5 14M5 19c2-5 5-8.5 9.5-11"/>',
  wallet:'<rect x="3.5" y="6" width="17" height="13" rx="3"/><path d="M3.5 10h17M16.5 14.5h.01"/>'
};
const icon = (name, cls) => `<svg class="ic-svg ${cls||""}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name]||ICON_PATHS.dashboard}</svg>`;

/* Only http(s) links and data:image / http(s) images may reach href/src,
   so a stored javascript: value can never become a clickable payload. */
const safeHref = u => /^https?:\/\//i.test(String(u || "")) ? String(u) : "#";
const safeImg = u => /^(https?:\/\/|data:image\/)/i.test(String(u || "")) ? String(u) : "";
const num = v => { const n = Number(v); return isFinite(n) ? n : 0; };
const fmt = n => (profile.currency || "$") + num(n).toLocaleString(undefined,{maximumFractionDigits:2});
const TOAST_ICONS = {
  success:'<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  info:'<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 11v6" stroke="#fff" stroke-width="3" stroke-linecap="round"/><circle cx="12" cy="7.5" r="1.8" fill="#fff"/></svg>',
  error:'<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 6v8" stroke="#fff" stroke-width="3" stroke-linecap="round"/><circle cx="12" cy="17.5" r="1.8" fill="#fff"/></svg>'
};
const toast = (m, type, actionLabel, actionFn) => {
  const t = $("#toast"); if(!t) return;
  /* validation-style messages read as info, everything else as success */
  const kind = type || (/^(enter|only|add parts first|age must|please)/i.test(m) ? "info" : "success");
  t.dataset.type = kind;
  t.innerHTML = `<span class="toast-ic">${TOAST_ICONS[kind] || TOAST_ICONS.info}</span><span>${esc(m)}</span>` +
    (actionLabel ? `<button type="button" class="toast-action">${esc(actionLabel)}</button>` : "");
  if(actionLabel && actionFn){
    const btn = t.querySelector(".toast-action");
    if(btn) btn.addEventListener("click", () => { t.classList.remove("show"); actionFn(); });
  }
  t.classList.remove("show"); void t.offsetWidth; t.classList.add("show");
  clearTimeout(t._h); t._h = setTimeout(()=>t.classList.remove("show"), actionLabel ? 8000 : 3000);
};
/* Global safety net: an unexpected error shows a retry toast (and a retry
   card if the app never got past the loading screen) instead of a blank
   page. Throttled so one broken render cannot spam toasts. */
let lastGlobalErrorAt = 0;
const reportGlobalError = err => {
  const now = Date.now();
  if(now - lastGlobalErrorAt < 10000) return;
  lastGlobalErrorAt = now;
  console.error(err);
  const app = $("#app");
  if(app && app.querySelector(".boot")){
    app.innerHTML = `<div class="center" id="main" tabindex="-1"><div class="auth-card">
      <div class="logo"><i></i> My Developer Hub</div>
      <h1>Something went wrong</h1>
      <p class="muted" style="margin-top:10px">The hub could not finish loading. Check your connection, then try again — your saved data is safe.</p>
      <button class="pill" style="margin-top:16px" onclick="location.reload()">Reload the hub</button>
    </div></div>`;
    return;
  }
  toast("Something went wrong. Your saved data is safe.", "error", "Reload", () => location.reload());
};
addEventListener("error", e => {
  if(e.target && e.target !== window) return; // image/script load errors handle themselves
  if(/ResizeObserver loop/.test(e.message || "")) return;
  reportGlobalError(e.error || e.message);
});
addEventListener("unhandledrejection", e => reportGlobalError(e.reason));
addEventListener("offline", () => toast("You are offline. Changes may not save until you reconnect.", "info"));
addEventListener("online", () => toast("Back online", "success"));
const balance = () => bank.reduce((s,t)=>s+num(t.amount),0);
const stockParts = () => parts.filter(p=>!p.needed);
const partsValue = () => stockParts().reduce((s,p)=>s+num(p.quantity)*num(p.price),0);
const fitOn = d => fitness.find(f=>f.log_date===d) || {water_ml:0,exercise:false,exercise_minutes:0};
const dateLabel = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d||""))
  ? new Date(d+"T12:00:00").toLocaleDateString(undefined,{weekday:"short",day:"numeric",month:"short"}) : "";

/* ---------------- round 5 delights ----------------
   Relative dates, time-of-day greeting, PWA install + share,
   select-all on number fields. Additive only. */
const dayStr = offset => { const d=new Date(); d.setDate(d.getDate()+offset);
  return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0"); };
const relDateLabel = d => !d ? "" : d===todayStr() ? "Today · "+dateLabel(d)
  : d===dayStr(-1) ? "Yesterday · "+dateLabel(d)
  : d===dayStr(1) ? "Tomorrow · "+dateLabel(d) : dateLabel(d);
const greeting = () => { const h=new Date().getHours();
  const part = (h>=22 || h<5) ? "Working late" : h<12 ? "Good morning"
    : h<17 ? "Good afternoon" : "Good evening";
  const first = (profile.name||"").trim().split(/\s+/)[0];
  return first ? part+", "+first : part; };

/* PWA install: keep the browser prompt for the Settings button.
   Updating the live button (not re-rendering) so typed settings survive. */
let deferredInstall = null;
const isStandaloneApp = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const isNativeApp = () => !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
const isIOSDevice = () => /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
addEventListener("beforeinstallprompt", e => { e.preventDefault(); deferredInstall = e;
  const b = $("#installAppBtn"), hint = $("#installHint");
  if(b) b.hidden = false; if(hint) hint.hidden = true; });
addEventListener("appinstalled", () => { deferredInstall = null;
  const b = $("#installAppBtn"), hint = $("#installHint"), state = $("#installState");
  if(b) b.hidden = true; if(hint) hint.hidden = true;
  if(state){ state.hidden = false; state.textContent = "Installed — you're using the app version."; }
  toast("App installed"); });
window.installApp = async btn => { if(!deferredInstall) return;
  const promptEvent = deferredInstall; deferredInstall = null;
  try { await promptEvent.prompt(); const choice = await promptEvent.userChoice;
    if(choice.outcome !== "accepted"){ btn.hidden = true;
      const hint = $("#installHint");
      if(hint){ hint.hidden = false;
        hint.textContent = "No problem — you can install later from your browser menu."; } }
  } catch(e){ btn.hidden = true; } };
window.shareApp = async () => {
  const url = "https://devhub.seyam.me/";
  if(navigator.share){
    try { await navigator.share({ title:"My Developer Hub",
      text:"GitHub and Hackatime maps, electronics savings, parts and projects in one premium developer hub.", url }); return; }
    catch(e){ if(e && e.name === "AbortError") return; } }
  try { await navigator.clipboard.writeText(url); toast("Link copied — share it anywhere"); }
  catch(e){ const ta = document.createElement("textarea");
    ta.value = url; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand("copy"); } catch(_){}
    ta.remove();
    toast(ok ? "Link copied — share it anywhere" : "Copy this link: " + url, ok ? "success" : "info"); } };

/* number fields: select the preset value on focus so typing replaces it.
   Clicking again once focused places the caret normally. */
document.addEventListener("focusin", e => { const el = e.target;
  if(el.matches && el.matches('input[type="number"]') && el.value){ el._selectOnMouseUp = true;
    requestAnimationFrame(() => { if(el.isConnected && document.activeElement === el){
      try { el.select(); } catch(_){} } }); } });
document.addEventListener("mouseup", e => { const el = e.target;
  if(el && el._selectOnMouseUp){ el._selectOnMouseUp = false; e.preventDefault();
    try { el.select(); } catch(_){} } });

function fail(e){ console.error(e); toast("Something went wrong. " + (e.message||"Please try again."), "error"); }

/* ---------------- round 3 quality helpers ----------------
   Custom confirm dialog (promise-based, replaces native confirm),
   button loading states, and empty-state illustrations. */
/* confirmDialog({title, message, confirmText, danger}) -> Promise<boolean>.
   Esc / backdrop click / Cancel resolve false. Focus is trapped between the
   two buttons and restored to the opener afterwards. */
function confirmDialog({ title="Are you sure?", message="", confirmText="Confirm", danger=false } = {}){
  const overlay = $("#confirmOverlay"), ok = $("#confirmOk"), cancel = $("#confirmCancel");
  if(!overlay || !ok || !cancel) return Promise.resolve(false); // dialog missing: do nothing, never fall back to native dialogs
  $("#confirmTitle").textContent = title;
  $("#confirmText").textContent = message;
  $("#confirmIcon").innerHTML = danger
    ? '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2m3 0-1 13a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1L6 7" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>'
    : '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.9"/><path d="M12 11v6" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><circle cx="12" cy="7.6" r="1.5" fill="currentColor"/></svg>';
  overlay.querySelector(".confirm-card").classList.toggle("danger", danger);
  ok.textContent = confirmText;
  ok.className = "pill" + (danger ? " confirm-danger" : "");
  const opener = document.activeElement;
  overlay.hidden = false;
  requestAnimationFrame(()=>overlay.classList.add("show"));
  (danger ? cancel : ok).focus(); // safe default focus for destructive actions
  return new Promise(resolve => {
    const done = value => {
      overlay.classList.remove("show"); overlay.hidden = true;
      ok.onclick = cancel.onclick = overlay.onclick = null;
      document.removeEventListener("keydown", onKey, true);
      if(opener && opener.isConnected && opener.focus) opener.focus();
      resolve(value);
    };
    const onKey = e => {
      if(e.key === "Escape"){ e.preventDefault(); e.stopPropagation(); done(false); }
      else if(e.key === "Tab"){
        e.preventDefault();
        (document.activeElement === ok ? cancel : ok).focus();
      }
    };
    ok.onclick = () => done(true);
    cancel.onclick = () => done(false);
    overlay.onclick = e => { if(e.target === overlay) done(false); };
    document.addEventListener("keydown", onKey, true);
  });
}
/* editDialog({title, hint, fields, validate, onSave}) -> Promise<boolean>.
   In-app replacement for the old native prompt edit flows, styled like the
   confirm dialog. fields: [{name,label,value,type,inputMode,step,placeholder,
   help,required}]. validate(values) returns null, or {field,message} /
   message in plain words (shown inline, field marked + focused).
   onSave(values) is awaited with a busy Save button; return true to close,
   or an error message string to stay open and show it inline.
   Esc / backdrop click / Cancel resolve false. Focus is trapped inside the
   dialog and restored to the opener afterwards (or to #main when a save
   re-render replaced the opener). */
function editDialog({ title="Edit", hint="", fields=[], validate=null, onSave=null } = {}){
  const overlay = $("#editOverlay"), form = $("#editForm"),
        fieldsEl = $("#editFields"), errorEl = $("#editError"),
        save = $("#editSave"), cancel = $("#editCancel");
  if(!overlay || !form || !fieldsEl || !save || !cancel) return Promise.resolve(false);
  $("#editTitle").textContent = title;
  $("#editText").textContent = hint;
  $("#editText").hidden = !hint;
  errorEl.hidden = true; errorEl.textContent = "";
  save.textContent = "Save"; save.className = "pill";
  fieldsEl.innerHTML = fields.map(f => `
    <label for="edit-${esc(f.name)}">${esc(f.label)}
      <input id="edit-${esc(f.name)}" name="${esc(f.name)}" type="${esc(f.type || "text")}"
        value="${esc(f.value ?? "")}" autocomplete="off"
        ${f.inputMode ? `inputmode="${esc(f.inputMode)}"` : ""}
        ${f.step ? `step="${esc(f.step)}"` : ""}
        ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ""}
        ${f.required ? 'aria-required="true"' : ""}>
      ${f.help ? `<span class="edit-help">${esc(f.help)}</span>` : ""}
    </label>`).join("");
  const inputs = [...fieldsEl.querySelectorAll("input")];
  const opener = document.activeElement;
  let busy = false, settled = false;
  overlay.hidden = false;
  requestAnimationFrame(()=>overlay.classList.add("show"));
  if(inputs[0]){ inputs[0].focus(); inputs[0].select(); }
  return new Promise(resolve => {
    const showError = (message, fieldName) => {
      errorEl.textContent = message; errorEl.hidden = false;
      inputs.forEach(i => { i.removeAttribute("aria-invalid"); i.removeAttribute("aria-describedby"); });
      const bad = fieldName && inputs.find(i => i.name === fieldName);
      if(bad){ bad.setAttribute("aria-invalid","true"); bad.setAttribute("aria-describedby","editError"); bad.focus(); bad.select(); }
    };
    const done = value => {
      if(settled) return; settled = true;
      overlay.classList.remove("show"); overlay.hidden = true;
      form.onsubmit = cancel.onclick = overlay.onclick = fieldsEl.oninput = null;
      document.removeEventListener("keydown", onKey, true);
      if(opener && opener.isConnected && opener.focus) opener.focus();
      else { const m = $("#main"); if(m) m.focus(); }
      resolve(value);
    };
    const onKey = e => {
      if(e.key === "Escape"){ e.preventDefault(); e.stopPropagation(); if(!busy) done(false); }
      else if(e.key === "Tab"){
        const focusable = [...form.querySelectorAll("input,button")].filter(el => !el.disabled);
        if(!focusable.length) return;
        e.preventDefault();
        const i = focusable.indexOf(document.activeElement);
        const next = e.shiftKey
          ? focusable[(i <= 0 ? focusable.length : i) - 1]
          : focusable[(i + 1) % focusable.length];
        next.focus();
        if(next.tagName === "INPUT") next.select();
      }
    };
    cancel.onclick = () => { if(!busy) done(false); };
    overlay.onclick = e => { if(e.target === overlay && !busy) done(false); };
    fieldsEl.oninput = () => { errorEl.hidden = true;
      inputs.forEach(i => { i.removeAttribute("aria-invalid"); i.removeAttribute("aria-describedby"); }); };
    form.onsubmit = async e => {
      e.preventDefault();
      if(busy) return;
      const values = {};
      inputs.forEach(i => { values[i.name] = i.value; });
      const problem = validate ? validate(values) : null;
      if(problem) return showError(problem.message || problem, problem.field);
      busy = true;
      form.setAttribute("aria-busy","true");
      inputs.forEach(i => { i.disabled = true; });
      const restore = beginBusy(save, "Saving…"); // also disables Cancel (same form)
      let result;
      try { result = onSave ? await onSave(values) : true; }
      catch(err){ console.error(err); result = "Something went wrong. " + (err.message || "Please try again."); }
      restore();
      inputs.forEach(i => { i.disabled = false; });
      form.removeAttribute("aria-busy");
      busy = false;
      if(result === true) done(true);
      else showError(typeof result === "string" ? result : "Could not save. Please try again.");
    };
    document.addEventListener("keydown", onKey, true);
  });
}
/* beginBusy(btn, label) -> restore(). Disables the button (and every other
   button in its form, so Deposit/Money-out cannot double-submit), shows a
   spinner + label, and restores the exact original markup afterwards.
   Safe when a re-render has already replaced the button. */
function beginBusy(btn, label){
  if(!btn) return () => {};
  const original = btn.innerHTML.replace(/<span class="ripple"[^>]*><\/span>/g, "");
  const group = btn.form ? [...btn.form.querySelectorAll("button")] : [btn];
  const wasDisabled = group.map(b => b.disabled);
  group.forEach(b => { b.disabled = true; });
  btn.classList.add("is-loading"); btn.setAttribute("aria-busy", "true");
  btn.innerHTML = `<span class="btn-spinner" aria-hidden="true"></span>` +
    (label ? `<span>${esc(label)}</span>` : "");
  let restored = false;
  return () => {
    if(restored) return; restored = true;
    btn.innerHTML = original;
    btn.classList.remove("is-loading"); btn.removeAttribute("aria-busy");
    group.forEach((b,i) => { b.disabled = wasDisabled[i]; });
  };
}
const EMPTY_ICONS = {
  bank:'<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v9M15 9.2c-.6-.8-1.7-1.2-3-1.2-1.8 0-3 .9-3 2.1 0 2.9 6 1.5 6 4 0 1.2-1.3 2-3 2-1.4 0-2.6-.5-3.2-1.4"/>',
  parts:'<rect x="7" y="7" width="10" height="10" rx="2.5"/><path d="M10 7V4.5M14 7V4.5M10 19.5V17M14 19.5V17M7 10H4.5M7 14H4.5M19.5 10H17M19.5 14H17"/>',
  needed:'<rect x="6" y="4.5" width="12" height="16" rx="2.5"/><path d="M9.5 4.5a2.5 2.5 0 0 1 5 0M9.5 12l2 2 3.5-4"/>',
  projects:'<path d="M5 19.5v-14A1.5 1.5 0 0 1 6.5 4H11l1.5 2.5H18A1.5 1.5 0 0 1 19.5 8v10A1.5 1.5 0 0 1 18 19.5H6.5A1.5 1.5 0 0 1 5 18Z"/><path d="M12 10v6M9 13h6"/>',
  fitness:'<path d="M3.5 12h4l2-5 4 10 2-5h5"/>',
  search:'<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>'
};
function emptyState(kind, title, text){
  return `<div class="empty empty-state">
    <span class="empty-ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${EMPTY_ICONS[kind] || EMPTY_ICONS.search}</svg></span>
    <strong>${esc(title)}</strong><span>${esc(text)}</span></div>`;
}

/* ---------------- animations ---------------- */
const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const countState = {};   // key -> last shown value (count-up start point)
const animSigState = {}; // key -> last chart signature (draw-in only on change)
/* ripple on pill / round / nav / card buttons (transform+opacity only) */
document.addEventListener("pointerdown", e => {
  if(reducedMotion() || (e.pointerType === "mouse" && e.button !== 0)) return;
  const el = e.target.closest(".pill,.small-btn,.round,.qty button,.burger,.auth-btn,.google-btn,.nav button,.drawer-panel button,.info,.cmd-btn,.alert-line,.onboard-step,#consentBtn");
  if(!el || el.disabled) return;
  const r = el.getBoundingClientRect(), d = Math.max(r.width, r.height) * 2;
  const rip = document.createElement("span");
  rip.className = "ripple"; rip.setAttribute("aria-hidden","true");
  rip.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX-r.left-d/2}px;top:${e.clientY-r.top-d/2}px`;
  el.appendChild(rip); setTimeout(()=>rip.remove(), 600);
});
function countFormat(el, v){
  const f = el.dataset.countFormat || "int", target = Number(el.dataset.count);
  if(f === "money"){
    const dec = Number.isInteger(target) ? 0 : 2;
    return (profile.currency || "$") + v.toLocaleString(undefined,{minimumFractionDigits:dec,maximumFractionDigits:dec});
  }
  if(f === "pct") return Math.round(v) + "%";
  return Math.round(v).toLocaleString() + (el.dataset.countSuffix || "");
}
function initAnimations(switched){
  /* staggered card entrance (section switch) */
  if(switched && !reducedMotion()){
    const sel = ".title-row,.dash-hero,.onboard-card,.alert-line,.card,.info,.hero-dark,.strip,.item,.empty,.panel-h,.section-h";
    const els = [...document.querySelectorAll("#app " + sel.split(",").join(",#app "))]
      .filter(el => !el.parentElement.closest(sel)); // skip nested (e.g. items inside a project card)
    els.forEach((el,i)=>{ el.style.setProperty("--i", Math.min(i,11)); el.classList.add("stagger-in"); });
  }
  /* chart draw-in: on section switch, or when the data actually changed
     (so typing in Savings search does not redraw the line every keystroke) */
  document.querySelectorAll("[data-anim]").forEach(el => {
    const key = el.dataset.anim, sig = el.dataset.sig || "";
    if(switched || animSigState[key] !== sig) el.classList.add("play");
    animSigState[key] = sig;
  });
  /* number count-up on big stats */
  document.querySelectorAll("[data-count]").forEach(el => {
    const target = Number(el.dataset.count), key = el.dataset.countKey || el.dataset.count;
    const prev = countState[key];
    countState[key] = target;
    if(reducedMotion() || !isFinite(target) || target === 0) return;
    let start = null;
    if(switched) start = 0;                                   // fresh section: count from 0
    else if(prev !== undefined && prev !== target) start = prev; // in-place update: count from old value
    if(start === null || start === target) return;
    const t0 = performance.now(), dur = 750;
    const step = now => {
      if(!el.isConnected) return; // a re-render replaced this node
      const k = Math.min(1, (now - t0) / dur), ease = 1 - Math.pow(1 - k, 3);
      el.textContent = countFormat(el, start + (target - start) * ease);
      if(k < 1) requestAnimationFrame(step);
    };
    el.textContent = countFormat(el, start);
    requestAnimationFrame(step);
  });
}

/* ---------------- boot / auth ---------------- */
async function boot(){
  if(!navigator.onLine) setTimeout(()=>toast("You are offline. Changes may not save until you reconnect.", "info"), 600);
  if(!configured || !sb) return renderSetup();
  initDeepLinks();
  sb.auth.onAuthStateChange((event, session)=>{
    user = session ? session.user : null;
    if(event === "PASSWORD_RECOVERY"){
      recoveryMode = true;
      if(recoveryState !== "success"){ recoveryState = "ready"; renderReset(); }
      return;
    }
    if(recoveryMode){
      /* Stay on the reset page until the user finishes or leaves it. */
      if(user && recoveryState === "checking"){ recoveryState = "ready"; renderReset(); }
      return;
    }
    if(user){
      if(confirmArrival && !confirmToastShown){ confirmToastShown = true;
        try { history.replaceState(null, "", location.pathname); } catch(e){}
        setTimeout(()=>toast("Email confirmed \u2014 welcome!"), 500); }
      loadAll();
    } else renderAuth(confirmLinkError || undefined);
  });
  if(recoveryMode){
    renderReset(recoveryState === "error"
      ? "This reset link is invalid or has expired. Ask for a new one below." : "");
    const { data } = await sb.auth.getSession();
    user = data.session ? data.session.user : null;
    if(user && recoveryState === "checking"){ recoveryState = "ready"; renderReset(); }
    else if(!user && recoveryState === "checking"){
      /* Give Supabase a moment to turn the link tokens into a session. */
      clearTimeout(recoveryTimer);
      recoveryTimer = setTimeout(async () => {
        if(!recoveryMode || recoveryState !== "checking") return;
        const again = await sb.auth.getSession();
        user = again.data.session ? again.data.session.user : null;
        if(user){ recoveryState = "ready"; renderReset(); }
        else { recoveryState = "error";
          renderReset("This reset link is invalid or has expired. Ask for a new one below."); }
      }, 5000);
    }
    return;
  }
  const { data } = await sb.auth.getSession();
  user = data.session ? data.session.user : null;
  if(user){
    if(confirmArrival && !confirmToastShown){ confirmToastShown = true;
      try { history.replaceState(null, "", location.pathname); } catch(e){}
      setTimeout(()=>toast("Email confirmed \u2014 welcome!"), 500); }
    loadAll();
  } else renderAuth(confirmLinkError || undefined);
}
function renderSetup(){
  document.title = "My Developer Hub";
  $("#app").innerHTML = `<div class="center" id="main" tabindex="-1"><div class="auth-card">
    <div class="logo"><i></i> My Developer Hub</div>
    <h1>Almost ready</h1>
    <p class="muted">This app needs your free Supabase database. It takes about 2 minutes:</p>
    <ol>
      <li>Create a free project at <b>supabase.com</b></li>
      <li>Open <b>SQL Editor</b>, paste <code>supabase/schema.sql</code> from this project, and click <b>Run</b></li>
      <li>Go to <b>Project Settings → API</b> and copy the <b>Project URL</b> and <b>anon public</b> key</li>
      <li>Paste them into <code>config.js</code> and reload this page</li>
    </ol>
    <p class="muted">The anon key is safe to publish — Row Level Security keeps every user's data private.</p>
  </div></div>`;
}
const ICON = {
  mail:'<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3" fill="#7c3aed"/><path d="m4 7 8 6 8-6" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  lock:'<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="5" y="10" width="14" height="10" rx="3" fill="#7c3aed"/><path d="M8 10V7a4 4 0 0 1 8 0v3" stroke="#7c3aed" stroke-width="2.4"/><circle cx="12" cy="15" r="2" fill="#fff"/></svg>',
  user:'<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="8" r="4" fill="#7c3aed"/><path d="M4 20c1.5-3.6 4.5-5 8-5s6.5 1.4 8 5" fill="#7c3aed"/></svg>',
  cal:'<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3" fill="#7c3aed"/><path d="M3 10h18M8 3v4M16 3v4" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg>',
  eye:'<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z" stroke="#8a7bb8" stroke-width="1.8"/><circle cx="12" cy="12" r="3" stroke="#8a7bb8" stroke-width="1.8"/></svg>',
  google:'<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9Z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7Z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44Z"/><path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9Z"/></svg>'
};
const field = (icon, input, eye) => `<div class="field"><span class="field-ic" aria-hidden="true">${ICON[icon]}</span>${input}${eye?`<button type="button" class="eye-btn" data-eye="${eye}" aria-label="Show password" aria-pressed="false">${ICON.eye}</button>`:""}</div>`;

const authCloud = (title, text) => `<aside class="auth-cloud">
      <svg class="cloud-wave cloud-top" viewBox="0 0 600 220" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="cg1" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#9333ea"/><stop offset=".55" stop-color="#6d28d9"/><stop offset="1" stop-color="#4c1d95"/>
        </linearGradient></defs>
        <path fill="url(#cg1)" d="M0,0 H600 V70 C540,120 500,60 450,95 C405,128 380,75 330,105 C285,132 255,80 205,105 C160,128 130,85 80,100 C45,110 20,95 0,110 Z"/>
      </svg>
      <div class="cloud-text">
        <h2 id="cloudTitle">${esc(title)}</h2>
        <p>${esc(text)}</p>
      </div>
      <svg class="cloud-wave cloud-bottom" viewBox="0 0 600 220" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="cg2" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stop-color="#4c1d95"/><stop offset=".5" stop-color="#6d28d9"/><stop offset="1" stop-color="#9333ea"/>
        </linearGradient></defs>
        <path fill="url(#cg2)" d="M0,220 H600 V110 C545,70 505,140 455,108 C410,80 382,138 332,112 C288,90 258,142 208,116 C163,94 132,140 82,120 C46,106 20,122 0,108 Z"/>
      </svg>
    </aside>`;
const bindEyes = () => document.querySelectorAll("[data-eye]").forEach(b => b.onclick = () => {
  const input = document.getElementById(b.dataset.eye);
  if(!input) return;
  const show = input.type === "password";
  input.type = show ? "text" : "password";
  b.setAttribute("aria-pressed", show);
  b.setAttribute("aria-label", show ? "Hide password" : "Show password");
  input.focus();
});

function renderAuth(msg, ok, tab){
  clearInterval(resendTimer); resendTimer = null;
  if(tab) authTab = tab;
  const signup = authTab === "signup";
  document.title = (signup ? "Create account" : "Sign in") + " · My Developer Hub";
  $("#app").innerHTML = `<div class="center auth-page" id="main" tabindex="-1"><div class="auth-shell" id="authCard">
    <section class="auth-main">
      <div class="logo"><i></i> My Developer Hub</div>
      <h1 id="authTitle">${signup ? "Hello!" : "Hello!"}</h1>
      <p class="muted" id="authSub">${signup ? "Create your free account" : "Sign in to your account"}</p>
      <div class="auth-tabs" role="tablist" aria-label="Sign in or sign up">
        <span class="auth-tab-thumb ${signup?"right":""}"></span>
        <button type="button" role="tab" aria-selected="${!signup}" class="${!signup?"active":""}" data-authtab="signin">Sign in</button>
        <button type="button" role="tab" aria-selected="${signup}" class="${signup?"active":""}" data-authtab="signup">Sign up</button>
      </div>
      <div id="authMsg">${msg?`<div class="${ok?"ok":"err"}" style="margin:12px 0">${esc(msg)}</div>`:""}</div>
      <div class="auth-panels"><div class="auth-track ${signup?"show-signup":""}">
        <form class="form auth-panel" id="signinForm" novalidate>
          ${field("mail", `<input type="email" id="siEmail" autocomplete="email" placeholder="E-mail" aria-label="Email" value="${esc(pendingEmail)}">`)}
          ${field("lock", `<input type="password" id="siPassword" autocomplete="current-password" placeholder="Password" aria-label="Password">`, "siPassword")}
          <div class="auth-row">
            <label class="remember"><input type="checkbox" id="remember" ${rememberMe()?"checked":""}> Remember me</label>
            <button type="button" id="forgot" class="text-link">Forgot password?</button>
          </div>
          <button class="auth-btn" type="submit">SIGN IN</button>
          <button type="button" id="resend" class="text-link center-link">Resend confirmation email</button>
        </form>
        <form class="form auth-panel" id="signupForm" novalidate>
          ${field("user", `<input type="text" id="suName" autocomplete="name" placeholder="Your name" aria-label="Your name">`)}
          ${field("cal", `<input type="number" id="suAge" min="5" max="120" inputmode="numeric" autocomplete="off" placeholder="Age" aria-label="Age">`)}
          ${field("mail", `<input type="email" id="suEmail" autocomplete="email" placeholder="E-mail" aria-label="Email">`)}
          ${field("lock", `<input type="password" id="suPassword" autocomplete="new-password" placeholder="Password (at least 6 characters)" aria-label="Password">`, "suPassword")}
          ${field("lock", `<input type="password" id="suConfirm" autocomplete="new-password" placeholder="Confirm password" aria-label="Confirm password">`, "suConfirm")}
          <button class="auth-btn" type="submit">CREATE ACCOUNT</button>
          <p id="emailCounter" style="text-align:center;font-size:12px;color:#8a857d;margin:2px 0 0"></p>
        </form>
      </div></div>
      <div class="auth-divider"><span>or</span></div>
      <button type="button" id="googleBtn" class="google-btn">${ICON.google}<span>Continue with Google</span></button>
      <p class="auth-switch" id="authSwitch">${signup
        ? `Already have an account? <button type="button" class="text-link" data-switch="signin">Sign in</button>`
        : `Don't have an account? <button type="button" class="text-link" data-switch="signup">Create</button>`}</p>
      <p class="muted auth-legal">By using My Developer Hub you agree to our
        <a href="terms.html">Terms &amp; Conditions</a> and <a href="privacy.html">Privacy Policy</a>.</p>
    </section>
    ${authCloud(signup ? "Join the Hub!" : "Welcome Back!", "Your GitHub map, coding time, electronics savings, parts and projects — one developer hub, synced on web and phone.")}
  </div></div>`;
  const setMsg = (m, good) => { $("#authMsg").innerHTML =
    m ? `<div class="${good?"ok":"err"}" style="margin:12px 0">${esc(m)}</div>` : ""; };
  const emailOk = v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
  const switchTab = tab => {
    if(tab === authTab) return;
    authTab = tab;
    const su = tab === "signup";
    document.querySelector(".auth-tab-thumb").classList.toggle("right", su);
    document.querySelector(".auth-track").classList.toggle("show-signup", su);
    document.querySelectorAll("[data-authtab]").forEach(b => {
      b.classList.toggle("active", b.dataset.authtab === tab);
      b.setAttribute("aria-selected", b.dataset.authtab === tab); });
    $("#authSub").textContent = su ? "Create your free account" : "Sign in to your account";
    $("#cloudTitle").textContent = su ? "Join the Hub!" : "Welcome Back!";
    $("#authSwitch").innerHTML = su
      ? `Already have an account? <button type="button" class="text-link" data-switch="signin">Sign in</button>`
      : `Don't have an account? <button type="button" class="text-link" data-switch="signup">Create</button>`;
    bindSwitch();
    setMsg("");
  };
  const bindSwitch = () => document.querySelectorAll("[data-switch]").forEach(b =>
    b.onclick = () => switchTab(b.dataset.switch));
  bindSwitch();
  document.querySelectorAll("[data-authtab]").forEach(b =>
    b.onclick = () => switchTab(b.dataset.authtab));
  bindEyes();
  $("#remember").onchange = e => {
    try { localStorage.setItem("devhub-remember", e.target.checked ? "yes" : "no"); } catch(err){}
  };
  let tx = null, ty = null;
  const card = $("#authCard");
  card.addEventListener("touchstart", e => { tx = e.touches[0].clientX; ty = e.touches[0].clientY; }, {passive:true});
  card.addEventListener("touchend", e => {
    if(tx === null) return;
    const dx = e.changedTouches[0].clientX - tx, dy = e.changedTouches[0].clientY - ty;
    tx = ty = null;
    if(Math.abs(dx) > 60 && Math.abs(dy) < 50)
      switchTab(dx < 0 ? "signup" : "signin");
  }, {passive:true});
  $("#signinForm").onsubmit = async e => { e.preventDefault();
    const email = $("#siEmail").value.trim(), password = $("#siPassword").value;
    if(!emailOk(email)) return setMsg("Please type a correct email address.");
    if(!password) return setMsg("Please type your password.");
    const done = beginBusy(e.target.querySelector(".auth-btn"), "SIGNING IN…");
    try {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if(error) setMsg(/not confirmed/i.test(error.message)
        ? "Your email is not confirmed yet. Open the confirmation link in your inbox (check spam too) \u2014 or tap \u201CResend confirmation email\u201D below."
        : error.message);
    } finally { done(); } };
  $("#signupForm").onsubmit = async e => { e.preventDefault();
    const name = $("#suName").value.trim();
    const age = Number($("#suAge").value);
    const email = $("#suEmail").value.trim();
    const password = $("#suPassword").value, confirm = $("#suConfirm").value;
    if(name.length < 2) return setMsg("Please type your name.");
    if(!Number.isInteger(age) || age < 5 || age > 120) return setMsg("Please type your age (between 5 and 120).");
    if(!emailOk(email)) return setMsg("Please type a correct email address.");
    if(password.length < 6) return setMsg("Password must be at least 6 characters.");
    if(password !== confirm) return setMsg("Passwords do not match. Type them again.");
    const done = beginBusy(e.target.querySelector(".auth-btn"), "CREATING ACCOUNT…");
    try {
      const { data, error } = await sb.auth.signUp({ email, password,
        options:{ emailRedirectTo: confirmPageUrl(), data:{ name, age } } });
      if(error) return setMsg(error.message);
      if(!data.session){ pendingEmail = email; startResendCooldown(); recordEmailSend();
        renderAuth("Account created! Check your email and tap the confirmation link. It may take a minute \u2014 check spam too. You only confirm once; after that, just sign in here.", true, "signin"); }
    } finally { done(); } };
  const paintResend = () => {
    const btn = $("#resend"); if(!btn) return;
    const left = Math.ceil((resendCooldownUntil() - Date.now()) / 1000);
    if(left > 0){ btn.disabled = true; btn.textContent = `Resend email in ${left}s`; }
    else { btn.disabled = false; btn.textContent = "Resend confirmation email";
      clearInterval(resendTimer); resendTimer = null; } };
  paintResend(); paintEmailCounter();
  if(resendCooldownUntil() > Date.now()) resendTimer = setInterval(paintResend, 500);
  $("#resend").onclick = async e => {
    const email = $("#siEmail").value.trim();
    if(!emailOk(email)) return setMsg("Type your email first, then tap resend.");
    if(resendCooldownUntil() > Date.now())
      return setMsg("Please wait a little \u2014 only one confirmation email per minute can be sent. Check your inbox and spam first.");
    const done = beginBusy(e.currentTarget, "Sending…");
    try {
      const { error } = await sb.auth.resend({ type:"signup", email, options:{ emailRedirectTo: confirmPageUrl() } });
      pendingEmail = email;
      startResendCooldown(); recordEmailSend(); // one per minute, even if Supabase rate-limits us
      setMsg(error
        ? (/rate|limit|seconds/i.test(error.message)
            ? "Too many emails for now \u2014 Supabase allows one per minute. Wait for the countdown, check spam, then try again."
            : error.message)
        : "Confirmation email sent. Open it and tap the link \u2014 it may take a minute, and check spam. You only confirm once.", !error);
    } finally { done(); paintResend();
      if(!resendTimer && resendCooldownUntil() > Date.now()) resendTimer = setInterval(paintResend, 500);
      if(!resendTimer) resendTimer = setInterval(paintResend, 500); } };
  $("#forgot").onclick = async e => {
    const email = $("#siEmail").value.trim();
    if(!emailOk(email)) return setMsg("Type your email first, then tap Forgot password.");
    const done = beginBusy(e.currentTarget, "Sending…");
    try {
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: webAppUrl() });
      setMsg(error ? error.message : "Password reset email sent. Open the link in your inbox to set a new password.", !error);
    } finally { done(); } };
  $("#googleBtn").onclick = async e => {
    const done = beginBusy(e.currentTarget, "Opening Google…");
    try {
      if(isNativeApp()){
        /* Open Google in the system browser (Google blocks embedded
           WebView sign-in); it returns via the app deep link above. */
        const { data, error } = await sb.auth.signInWithOAuth({ provider:"google",
          options:{ redirectTo: APP_DEEP_LINK, skipBrowserRedirect:true } });
        if(error) return setMsg(error.message);
        const Browser = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Browser;
        if(data && data.url && Browser && Browser.open) await Browser.open({ url: data.url });
        else if(data && data.url) window.open(data.url, "_system");
      } else {
        const { error } = await sb.auth.signInWithOAuth({ provider:"google",
          options:{ redirectTo: oauthRedirectTo() } });
        if(error) setMsg(error.message);
      }
    } catch(err){ setMsg(err.message || "Google sign-in could not open."); }
    finally { done(); } };
  initTilt();
}
/* ---------------- reset password page ----------------
   Shown when the user arrives from the reset email link
   (type=recovery in the hash, or Supabase PASSWORD_RECOVERY event).
   The existing redirectTo (origin + pathname) keeps working — no
   separate reset.html needed. */
function renderReset(msg, ok){
  document.title = "Reset password · My Developer Hub";
  const state = recoveryState;
  const cloudText = state === "success"
    ? "All set. Your new password is ready and your hub is just one tap away."
    : "Choose a new password for your hub. Pick something you will remember, but others cannot guess.";
  const body =
    state === "checking" ? `
      <div class="reset-status" role="status">
        <span class="reset-spinner" aria-hidden="true"></span>
        <p class="muted">Checking your reset link…</p>
      </div>` :
    state === "success" ? `
      <div class="reset-status">
        <span class="reset-check" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none"><path d="m5 12.5 4.5 4.5L19 7.5" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </span>
        <h2 class="reset-done">Password updated</h2>
        <p class="muted">You can now use your new password to sign in on web and phone.</p>
        <button type="button" id="resetContinue" class="auth-btn">CONTINUE TO MY HUB</button>
      </div>` :
    state === "error" ? `
      <div id="resetMsg">${msg?`<div class="err" style="margin:12px 0">${esc(msg)}</div>`:""}</div>
      <form class="form" id="resetResendForm" novalidate>
        ${field("mail", `<input type="email" id="resetEmail" autocomplete="email" placeholder="E-mail" aria-label="Email">`)}
        <button class="auth-btn" type="submit" id="resetResendBtn">EMAIL ME A NEW RESET LINK</button>
      </form>
      <p class="auth-switch">Remembered it? <button type="button" class="text-link" id="resetBack">Back to sign in</button></p>` :
    `
      <div id="resetMsg" aria-live="polite">${msg?`<div class="${ok?"ok":"err"}" style="margin:12px 0">${esc(msg)}</div>`:""}</div>
      <form class="form" id="resetForm" novalidate>
        ${field("lock", `<input type="password" id="newPassword" autocomplete="new-password" placeholder="New password" aria-label="New password">`, "newPassword")}
        <div class="strength" aria-hidden="true"><span id="strengthBar"></span></div>
        <p class="strength-hint" id="strengthHint">At least 6 characters. Longer is stronger — mix letters, numbers and symbols.</p>
        ${field("lock", `<input type="password" id="confirmPassword" autocomplete="new-password" placeholder="Confirm new password" aria-label="Confirm new password">`, "confirmPassword")}
        <button class="auth-btn" type="submit" id="resetSubmit">SET NEW PASSWORD</button>
      </form>
      <p class="auth-switch">Remembered it? <button type="button" class="text-link" id="resetBack">Back to sign in</button></p>`;
  $("#app").innerHTML = `<div class="center auth-page" id="main" tabindex="-1"><div class="auth-shell" id="authCard">
    <section class="auth-main reset-main">
      <div class="logo"><i></i> My Developer Hub</div>
      <h1>Reset password</h1>
      <p class="muted" id="authSub">${state === "success" ? "Your password has been changed"
        : state === "error" ? "This link did not work" : "Set a new password for your account"}</p>
      ${body}
      <p class="muted auth-legal">By using My Developer Hub you agree to our
        <a href="terms.html">Terms &amp; Conditions</a> and <a href="privacy.html">Privacy Policy</a>.</p>
    </section>
    ${authCloud(state === "success" ? "You are in!" : "Almost there!", cloudText)}
  </div></div>`;
  bindEyes();
  initTilt();
  const setMsg = (m, good) => { const el = $("#resetMsg");
    if(el) el.innerHTML = m ? `<div class="${good?"ok":"err"}" style="margin:12px 0">${esc(m)}</div>` : ""; };
  const leaveToSignIn = async () => {
    recoveryMode = false; recoveryState = "checking"; clearTimeout(recoveryTimer);
    history.replaceState(null, "", location.pathname + location.search);
    try { await sb.auth.signOut(); } catch(e){}
    user = null; renderAuth();
  };
  const back = $("#resetBack"); if(back) back.onclick = leaveToSignIn;
  const cont = $("#resetContinue");
  if(cont) cont.onclick = () => {
    recoveryMode = false; recoveryState = "checking";
    if(user) loadAll(); else renderAuth("Password updated. Sign in with your new password.", true, "signin");
  };
  const resendForm = $("#resetResendForm");
  if(resendForm) resendForm.onsubmit = async e => { e.preventDefault();
    const email = $("#resetEmail").value.trim();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      return setMsg("Please type a correct email address.");
    const done = beginBusy($("#resetResendBtn"), "SENDING…");
    try {
      const { error } = await sb.auth.resetPasswordForEmail(email,
        { redirectTo: webAppUrl() });
      setMsg(error ? error.message
        : "New reset link sent. Open the newest email in your inbox — older links stop working.", !error);
    } finally { done(); }
  };
  const form = $("#resetForm");
  if(form){
    const pw = $("#newPassword"), cf = $("#confirmPassword");
    const strength = v => {
      let score = 0;
      if(v.length >= 6) score++;
      if(v.length >= 10) score++;
      if(/[a-z]/.test(v) && /[A-Z]/.test(v)) score++;
      if(/\d/.test(v)) score++;
      if(/[^A-Za-z0-9]/.test(v)) score++;
      return score; // 0..5
    };
    pw.addEventListener("input", () => {
      const v = pw.value, score = strength(v);
      const bar = $("#strengthBar"), hint = $("#strengthHint");
      bar.style.width = (v ? Math.max(12, score/5*100) : 0) + "%";
      bar.dataset.level = score <= 1 ? "weak" : score <= 3 ? "okay" : "strong";
      hint.textContent = !v ? "At least 6 characters. Longer is stronger — mix letters, numbers and symbols."
        : v.length < 6 ? `Too short — ${6 - v.length} more character${6 - v.length === 1 ? "" : "s"} needed.`
        : score <= 1 ? "Weak password. Add numbers or symbols to make it stronger."
        : score <= 3 ? "Okay password. Longer with symbols would be even stronger."
        : "Strong password. Nice one.";
    });
    pw.focus();
    form.onsubmit = async e => { e.preventDefault();
      if(pw.value.length < 6) return setMsg("Password must be at least 6 characters.");
      if(pw.value !== cf.value) return setMsg("Passwords do not match. Type them again.");
      const done = beginBusy($("#resetSubmit"), "SETTING PASSWORD…");
      try {
        /* Make sure the recovery session is really there before updating. */
        const { data } = await sb.auth.getSession();
        if(!data.session){
          recoveryState = "error";
          return renderReset("This reset link is invalid or has expired. Ask for a new one below.");
        }
        user = data.session.user;
        const { error } = await sb.auth.updateUser({ password: pw.value });
        if(error){
          if(/session|expired|invalid|token/i.test(error.message || "")){
            recoveryState = "error";
            return renderReset("This reset link is invalid or has expired. Ask for a new one below.");
          }
          return setMsg(error.message);
        }
        recoveryState = "success";
        history.replaceState(null, "", location.pathname + location.search);
        renderReset();
      } finally { done(); }
    };
  }
}

/* ---------------- data ---------------- */
async function loadAll(){
  $("#app").innerHTML = `<div class="wrap" id="main" tabindex="-1" aria-busy="true" aria-label="Loading your hub">
    <div class="skel" style="height:46px;width:min(340px,72%);margin:16px 0 24px"></div>
    <div class="grid2"><div class="skel" style="height:290px;border-radius:22px"></div>
    <div class="skel" style="height:290px;border-radius:22px"></div></div>
    <p class="boot" style="padding:26px 20px">Loading your hub…</p></div>`;
  try{
    const [p,b,pa,pr,pp,f] = await Promise.all([
      sb.from("profiles").select("*").eq("id",user.id).maybeSingle(),
      sb.from("bank_transactions").select("*").order("txn_date",{ascending:false}).order("created_at",{ascending:false}),
      sb.from("parts").select("*").order("created_at",{ascending:false}),
      sb.from("projects").select("*").order("created_at",{ascending:false}),
      sb.from("project_parts").select("*").order("created_at",{ascending:true}),
      sb.from("fitness_logs").select("*").order("log_date",{ascending:false})
    ]);
    for(const r of [p,b,pa,pr,pp,f]) if(r.error) throw r.error;
    const meta = user.user_metadata || {};
    if(p.data){
      profile = Object.assign(profile,p.data);
      const fill = {};
      if(!profile.name && (meta.name || meta.full_name)) fill.name = meta.name || meta.full_name;
      if((profile.age === null || profile.age === undefined) && meta.age) fill.age = Number(meta.age);
      if(Object.keys(fill).length){
        let up = await sb.from("profiles").update(fill).eq("id",user.id);
        if(up.error && "age" in fill){ delete fill.age;
          if(Object.keys(fill).length) up = await sb.from("profiles").update(fill).eq("id",user.id); }
        if(!up.error) Object.assign(profile, fill);
      }
    } else {
      const row = { id:user.id, user_id:user.id, name:meta.name||meta.full_name||"", age:meta.age?Number(meta.age):null };
      let ins = await sb.from("profiles").insert(row).select().single();
      if(ins.error){ delete row.age; ins = await sb.from("profiles").insert(row).select().single(); }
      if(!ins.error) profile = Object.assign(profile,ins.data);
    }
    bank=b.data; parts=pa.data; projects=pr.data; projectParts=pp.data; fitness=f.data;
    render();
    loadGitHub();
    if(profile.hackatime_key) loadHackatime();
  }catch(e){ fail(e); $("#app").innerHTML=`<div class="center" id="main" tabindex="-1"><div class="auth-card">
    <h1>Could not load</h1><p class="muted">Check that you ran <code>supabase/schema.sql</code> in your Supabase project, then reload.</p>
    <p class="err" style="margin-top:14px">${esc(e.message||e)}</p></div></div>`; }
}
const hackaCacheKey = key => { let h = 5381;
  for(let i = 0; i < key.length; i++) h = ((h << 5) + h + key.charCodeAt(i)) >>> 0;
  return "devhub-hacka-" + h.toString(36); };
async function loadHackatime(btn, force){
  const key = (profile.hackatime_key||"").trim(); if(!key) return;
  if(!force && !btn){
    try { const c = JSON.parse(localStorage.getItem(hackaCacheKey(key)) || "null");
      if(c && c.data && Array.isArray(c.data.days) && Date.now() - c.at < 30*60000){ hacka = c.data;
        if(section==="dashboard") render(); return; } } catch(e){}
  }
  const done = beginBusy(btn, btn && btn.classList.contains("round") ? "" : "Loading…");
  try{
    const isKey = key.length > 20;
    const url = isKey
      ? "https://hackatime.hackclub.com/api/v1/users/current/stats?features=days"
      : "https://hackatime.hackclub.com/api/v1/users/"+encodeURIComponent(key)+"/stats?features=days";
    const r = await fetch(url, isKey ? {headers:{Authorization:"Bearer "+key}} : {});
    if(!r.ok) throw new Error("Hackatime " + r.status);
    const j = await r.json(); const d = j.data || j;
    const days = (Array.isArray(d.days) ? d.days : []).slice(-28).map(x=>({date:x.date, sec:num(x.total_seconds)}));
    const langs = (Array.isArray(d.languages) ? d.languages : []).slice(0,4).map(l=>({name:l.name, sec:num(l.total_seconds)})).filter(l=>l.sec>0);
    hacka = { todaySec: num(d.total_seconds_today ?? (days.length?days[days.length-1].sec:0)), days, langs };
    try { localStorage.setItem(hackaCacheKey(key),
      JSON.stringify({at:Date.now(), data:hacka})); } catch(e){}
  }catch(e){ hacka = { error:true, days:[] }; }
  done();
  if(section==="dashboard") render();
}

/* GitHub contribution map + recent repos: public data, no token.
   Cached 6h in localStorage; failure shows an honest empty state. */
async function loadGitHub(force){
  const name = githubUsername(); if(!name) return;
  const cacheKey = "devhub-gh-" + name.toLowerCase();
  if(!force){
    try { const c = JSON.parse(localStorage.getItem(cacheKey) || "null");
      if(c && c.data && Array.isArray(c.data.days) && Date.now() - c.at < 6*3600000){ gh = c.data; if(section==="dashboard") render(); return; }
    } catch(e){}
  }
  const done = beginBusy(null, "");
  try {
    const [cr, rr] = await Promise.all([
      fetch("https://github-contributions-api.jogruber.de/v4/" + encodeURIComponent(name) + "?y=last"),
      fetch("https://api.github.com/users/" + encodeURIComponent(name) + "/repos?sort=updated&per_page=6")
    ]);
    if(!cr.ok) throw new Error("GitHub " + cr.status);
    const cj = await cr.json();
    const days = (Array.isArray(cj.contributions) ? cj.contributions : []).map(d => ({date:d.date, count:num(d.count), level:num(d.level)}));
    let streakN = 0;
    for(let i = days.length - 1; i >= 0; i--){
      if(days[i].count > 0) streakN++;
      else if(i === days.length - 1) continue; // today may still be empty
      else break;
    }
    let repos = [];
    if(rr.ok){ const rj = await rr.json();
      if(Array.isArray(rj)) repos = rj.map(r => ({name:r.name, stars:num(r.stargazers_count),
        lang:r.language||"", url:r.html_url, updated:(r.updated_at||"").slice(0,10)})); }
    gh = { total: num((cj.total && (cj.total.lastYear ?? Object.values(cj.total)[0])) || days.reduce((a,d)=>a+d.count,0)),
           streak: streakN, days, repos, user: name };
    try { localStorage.setItem(cacheKey, JSON.stringify({at:Date.now(), data:gh})); } catch(e){}
  } catch(e){ gh = { error:true, days:[], repos:[], user:name }; }
  done();
  if(section==="dashboard") render();
}
window.refreshGitHub = btn => { const d = beginBusy(btn, ""); loadGitHub(true).finally(d); };

const hrs = sec => { const s2 = Math.max(0, num(sec)), h=s2/3600;
  return h>=1 ? h.toFixed(1)+"h" : Math.round(s2/60)+"m"; };

/* ---------------- final polish round 1 ----------------
   Command palette, onboarding checklist, low-stock alert, savings +
   coding goals, CSV export, shortcuts guide. Goals/checklist state live
   in localStorage (per user id) so no new database columns are needed. */
const userKey = base => base + "-" + (user ? user.id : "anon");
const lsNum = key => { try { const v = Number(localStorage.getItem(userKey(key))); return isFinite(v) && v > 0 ? v : 0; } catch(e){ return 0; } };
const lsSetNum = (key, v) => { try { if(v > 0) localStorage.setItem(userKey(key), String(v));
  else localStorage.removeItem(userKey(key)); } catch(e){} };
const savingsGoal = () => lsNum("devhub-savings-goal");
const codingGoalMin = () => lsNum("devhub-coding-goal-min");
const isTypingTarget = t => !!(t && (t.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(t.tagName || "")));
window.goFocus = (id, sel) => { go(id);
  setTimeout(() => { const el = sel && $(sel);
    if(el){ el.focus({ preventScroll:false }); if(el.select) try { el.select(); } catch(e){} } }, 70); };
window.refreshMaps = () => { go("dashboard"); loadGitHub(true);
  if(profile.hackatime_key) loadHackatime(null, true); toast("Refreshing maps"); };

/* ---- onboarding checklist (dashboard, new users) ---- */
function onboardingSteps(){
  let ghSet = false;
  try { ghSet = !!(localStorage.getItem("devhub-github") ||
    (user && user.user_metadata && user.user_metadata.github)); } catch(e){}
  return [
    { icon:"github", label:"Connect your GitHub username", hint:"Shows your contribution map",
      done:ghSet, act:"goFocus('settings','#sgh')" },
    { icon:"code", label:"Add your Hackatime ID or key", hint:"Shows your coding map",
      done:!!(profile.hackatime_key || "").trim(), act:"goFocus('settings','#shack')" },
    { icon:"parts", label:"Add your first part", hint:"ESP32, servo, LED, anything",
      done:parts.length > 0, act:"goFocus('parts','#pname')" },
    { icon:"projects", label:"Add your first project", hint:"Track parts and progress",
      done:projects.length > 0, act:"goFocus('projects','#prname')" },
    { icon:"activity", label:"Log exercise time", hint:"Minutes build your fitness map",
      done:fitness.some(f => num(f.exercise_minutes) > 0), act:"goFocus('dashboard','#exQuick')" }
  ];
}
function onboardingCard(){
  let dismissed = false;
  try { dismissed = localStorage.getItem(userKey("devhub-onboard-dismissed")) === "yes"; } catch(e){}
  const steps = onboardingSteps(), doneN = steps.filter(s => s.done).length;
  if(dismissed || doneN === steps.length) return "";
  return `<section class="card onboard-card" aria-label="Getting started checklist">
    <div class="onboard-head">
      <div><h3>Getting started</h3>
      <p class="muted">${doneN} of ${steps.length} done — finish these and this card disappears.</p></div>
      <span class="onboard-ring" aria-hidden="true">${doneN}/${steps.length}</span>
      <button class="round onboard-x" aria-label="Dismiss getting started checklist"
        onclick="dismissOnboarding()">${icon("x")}</button>
    </div>
    <div class="bar purple onboard-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${steps.length}"
      aria-valuenow="${doneN}" aria-label="Setup progress"><i style="--p:${doneN / steps.length}"></i></div>
    <div class="onboard-steps">${steps.map(s => `
      <button class="onboard-step ${s.done ? "done" : ""}" onclick="${s.act}"
        aria-label="${esc(s.label)}${s.done ? " (done)" : ""}">
        <span class="onboard-check" aria-hidden="true">${s.done ? icon("check") : icon(s.icon)}</span>
        <span class="grow"><span class="name">${esc(s.label)}</span>
        <span class="muted">${esc(s.hint)}</span></span>
        <span class="onboard-go" aria-hidden="true">${s.done ? "Done" : "Open"}</span>
      </button>`).join("")}</div>
  </section>`;
}
window.dismissOnboarding = () => {
  try { localStorage.setItem(userKey("devhub-onboard-dismissed"), "yes"); } catch(e){}
  render(); };
window.resetOnboarding = () => {
  try { localStorage.removeItem(userKey("devhub-onboard-dismissed")); } catch(e){}
  toast("Setup checklist is back on the dashboard"); go("dashboard"); };

/* ---- low-stock alert (dashboard) ---- */
function lowStockItems(){
  return parts.filter(p => p.needed || num(p.quantity) <= 1)
    .sort((a,b) => (!!a.needed === !!b.needed ? num(a.quantity) - num(b.quantity) : a.needed ? 1 : -1));
}
function lowStockCard(){
  const low = lowStockItems();
  if(!low.length) return "";
  const names = low.slice(0,4).map(p => (p.name || "Part") +
    (p.needed ? " (needed)" : num(p.quantity) === 0 ? " (out of stock)" : " (1 left)")).join(", ");
  const more = low.length > 4 ? " and " + (low.length - 4) + " more" : "";
  return `<button class="alert-line" onclick="go('parts')"
    aria-label="Low stock alert: ${esc(names + more)}. Open Parts">
    <span class="alert-ic" aria-hidden="true">${icon("alert")}</span>
    <span class="grow"><b>${low.length} part${low.length === 1 ? "" : "s"} running low</b>
    <span class="alert-names">${esc(names + more)}</span></span>
    <span class="alert-go" aria-hidden="true">Open Parts</span>
  </button>`;
}

/* ---- electronics savings goal (Savings) + coding goal (Hackatime map / Settings) ---- */
function savingsGoalCard(){
  const goal = savingsGoal(), bal = balance();
  if(!goal) return `<div class="card goal-card">
    <div class="panel-h"><h3>Electronics savings goal</h3><span class="muted">On this device</span></div>
    <p class="muted">Set a target for your next electronics part or build and watch your savings grow towards it.</p>
    <button class="pill purple" style="margin-top:14px" onclick="setSavingsGoal()">${icon("target")} Set a goal</button>
  </div>`;
  const pct = Math.max(0, Math.min(100, Math.round(bal / goal * 100)));
  const left = goal - bal, C = 2 * Math.PI * 34;
  return `<div class="card goal-card">
    <div class="panel-h"><h3>Electronics savings goal</h3><span class="muted">On this device</span></div>
    <div class="goal-flex">
      <span class="goal-ring" role="img" aria-label="${pct}% of your electronics savings goal reached">
        <svg viewBox="0 0 84 84" aria-hidden="true">
          <circle class="goal-track" cx="42" cy="42" r="34"/>
          <circle class="goal-fill" cx="42" cy="42" r="34"
            stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${(C * (1 - pct / 100)).toFixed(1)}"/>
        </svg><b>${pct}%</b></span>
      <div class="grow">
        <div class="goal-amounts">${fmt(bal)} <span class="muted">of ${fmt(goal)}</span></div>
        <p class="muted">${left > 0 ? fmt(left) + " to go. Keep going." : "Goal reached — nice work."}</p>
        <div class="bar purple" style="margin-top:10px" role="progressbar" aria-valuemin="0"
          aria-valuemax="100" aria-valuenow="${pct}" aria-label="Electronics savings goal progress">
          <i style="--p:${pct / 100}"></i></div>
        <button class="small-btn" style="margin-top:12px" onclick="setSavingsGoal()">Change goal</button>
      </div>
    </div>
  </div>`;
}
window.setSavingsGoal = async () => {
  await editDialog({
    title:"Electronics savings goal", hint:"For electronics parts and builds. Saved on this device only. Enter 0 to remove the goal.",
    fields:[{ name:"goal", label:"Electronics goal amount", value:savingsGoal() || "", type:"number",
      step:"any", inputMode:"decimal", placeholder:"10000" }],
    validate:v => {
      const n = Number(v.goal);
      if(v.goal.trim() === "" || !isFinite(n) || n < 0)
        return { field:"goal", message:"Enter a goal amount, for example 10000, or 0 to remove it." };
      return null; },
    onSave:async v => { lsSetNum("devhub-savings-goal", Number(v.goal));
      toast(Number(v.goal) > 0 ? "Electronics savings goal saved" : "Electronics savings goal removed");
      render(); return true; }
  });
};
function codingGoalStrip(){
  const goal = codingGoalMin();
  if(!goal) return `<div class="goal-strip">
    <span class="muted">${icon("target")} No daily coding goal yet.</span>
    <button class="small-btn" onclick="goFocus('settings','#goalCoding')">Set goal</button></div>`;
  const todayMin = hacka && !hacka.error ? Math.round((hacka.todaySec || 0) / 60) : null;
  const pct = todayMin === null ? 0 : Math.max(0, Math.min(100, Math.round(todayMin / goal * 100)));
  return `<div class="goal-strip">
    <div class="grow">
      <div class="goal-strip-top"><span>${icon("target")} Daily coding goal</span>
      <b>${todayMin === null ? "—" : todayMin + " / " + goal + " min"}</b></div>
      <div class="bar purple" role="progressbar" aria-valuemin="0" aria-valuemax="100"
        aria-valuenow="${pct}" aria-label="Daily coding goal progress"><i style="--p:${pct / 100}"></i></div>
      <p class="muted">${todayMin === null ? "Today's time appears when Hackatime loads."
        : pct >= 100 ? "Goal reached today — nice work."
        : (goal - todayMin) + " minutes to go today."}</p>
    </div>
    <button class="small-btn" onclick="goFocus('settings','#goalCoding')">Change</button>
  </div>`;
}
window.saveGoals = e => { e.preventDefault();
  const s = $("#goalSavings").value.trim(), c = $("#goalCoding").value.trim();
  const sn = s === "" ? 0 : Number(s), cn = c === "" ? 0 : Number(c);
  if(!isFinite(sn) || sn < 0) return toast("Enter an electronics savings goal amount, or leave it empty.", "error");
  if(!isFinite(cn) || cn < 0 || cn > 1440 || (cn > 0 && cn < 1))
    return toast("Daily coding goal must be between 1 and 1440 minutes, or empty.", "error");
  lsSetNum("devhub-savings-goal", sn);
  lsSetNum("devhub-coding-goal-min", Math.round(cn));
  toast("Goals saved on this device"); render(); };

/* ---- CSV export (savings + parts) ---- */
const csvCell = v => { let s = String(v ?? "");
  if(/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
function downloadCsv(filename, rows){
  const text = "\uFEFF" + rows.map(r => r.map(csvCell).join(",")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type:"text/csv;charset=utf-8" }));
  a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
window.exportBankCsv = () => {
  if(!bank.length) return toast("No savings entries to export yet.", "info");
  downloadCsv("developer-hub-electronics-savings-" + todayStr() + ".csv",
    [["date","note","type","amount"]].concat(bank.map(t =>
      [t.txn_date, t.note || "", num(t.amount) >= 0 ? "add savings" : "spend", num(t.amount)])));
  toast("Savings CSV downloaded"); };
window.exportPartsCsv = () => {
  if(!parts.length) return toast("No parts to export yet.", "info");
  downloadCsv("developer-hub-parts-" + todayStr() + ".csv",
    [["name","list","quantity","price_each","total_value"]].concat(parts.map(p =>
      [p.name, p.needed ? "needed" : "in stock", num(p.quantity), num(p.price),
       Number((num(p.quantity) * num(p.price)).toFixed(2))])));
  toast("Parts CSV downloaded"); };

/* ---- command palette (Ctrl/Cmd+K) + shortcuts guide (?) ---- */
let paletteItemsNow = [], paletteActive = 0, paletteOpener = null, shortcutsOpener = null;
function paletteCommands(){
  const cmds = SECTIONS.map(([id,label],i) => ({ icon:id, label:"Go to " + label,
    hint:"Section · press " + (i + 1), keywords:label.toLowerCase(), run:() => go(id) }));
  cmds.push(
    { icon:"plus", label:"Add a part", hint:"Parts", keywords:"new part stock",
      run:() => goFocus("parts", "#pname") },
    { icon:"wallet", label:"Add savings", hint:"Savings for electronics", keywords:"deposit money bank savings electronics spend",
      run:() => goFocus("bank", "#amt") },
    { icon:"plus", label:"Add a project", hint:"Ongoing Projects", keywords:"new project",
      run:() => goFocus("projects", "#prname") },
    { icon:"activity", label:"Add exercise time", hint:"Dashboard fitness map",
      keywords:"workout minutes fitness", run:() => goFocus("dashboard", "#exQuick") },
    { icon:"refresh", label:"Refresh maps", hint:"GitHub + Hackatime", keywords:"reload github hackatime",
      run:() => refreshMaps() },
    { icon:"download", label:"Export savings CSV", hint:"Savings for electronics", keywords:"download spreadsheet bank savings",
      run:() => exportBankCsv() },
    { icon:"download", label:"Export parts CSV", hint:"Parts", keywords:"download spreadsheet",
      run:() => exportPartsCsv() },
    { icon:"keyboard", label:"Keyboard shortcuts", hint:"Press ?", keywords:"keys help guide",
      run:() => openShortcuts() },
    { icon:"settings", label:"Open Settings", hint:"Profile, goals, backup", keywords:"profile goal",
      run:() => go("settings") },
    { icon:"logout", label:"Sign out", hint:"Account", keywords:"logout exit",
      run:() => signOut(null) }
  );
  return cmds;
}
function paletteSearch(q){
  const cmds = paletteCommands();
  if(!q) return cmds;
  const out = cmds.filter(c => (c.label + " " + c.keywords).toLowerCase().includes(q));
  parts.filter(p => String(p.name||"").toLowerCase().includes(q)).slice(0,5).forEach(p => out.push({
    icon:"parts", label:p.name,
    hint:"Part · " + (p.needed ? "needed / wishlist" : num(p.quantity) + " in stock"),
    run:() => { partsQuery = p.name; go("parts"); } }));
  projects.filter(p => String(p.name||"").toLowerCase().includes(q)).slice(0,5).forEach(p => out.push({
    icon:"projects", label:p.name,
    hint:"Project · " + (p.status || "ongoing") + " · " + Math.min(100,Math.max(0,num(p.progress))) + "%",
    run:() => go("projects") }));
  bank.filter(t => (t.note || "").toLowerCase().includes(q)).slice(0,5).forEach(t => out.push({
    icon:"bank", label:t.note,
    hint:"Savings entry · " + (num(t.amount) >= 0 ? "+" : "−") + fmt(Math.abs(num(t.amount))) +
      " · " + relDateLabel(t.txn_date),
    run:() => { bankQuery = t.note; go("bank"); } }));
  return out.slice(0,14);
}
function ensureOverlays(){
  if($("#cmdOverlay")) return;
  const host = document.createElement("div");
  host.innerHTML = `
  <div id="cmdOverlay" hidden>
    <div class="cmd-card" role="dialog" aria-modal="true" aria-label="Command palette">
      <div class="cmd-search">${icon("search")}
        <input id="cmdInput" type="text" autocomplete="off" spellcheck="false"
          placeholder="Search parts, projects, savings, or type a command"
          role="combobox" aria-expanded="true" aria-controls="cmdList"
          aria-autocomplete="list" aria-label="Command palette search">
        <kbd>Esc</kbd></div>
      <div id="cmdList" role="listbox" aria-label="Commands and results"></div>
      <div class="cmd-foot"><span><kbd>Up</kbd><kbd>Down</kbd> move</span>
        <span><kbd>Enter</kbd> open</span><span><kbd>Esc</kbd> close</span></div>
    </div>
  </div>
  <div id="keysOverlay" hidden>
    <div class="cmd-card keys-card" role="dialog" aria-modal="true" aria-labelledby="keysTitle">
      <div class="keys-head"><h2 id="keysTitle">Keyboard shortcuts</h2>
        <button class="round" id="keysClose" aria-label="Close keyboard shortcuts">${icon("x")}</button></div>
      <ul class="shortcut-list keys-list">
        ${SECTIONS.map(([id,label],i) => `<li><kbd>${i + 1}</kbd><span>${label}</span></li>`).join("")}
        <li><span class="kbd-pair"><kbd>Ctrl</kbd><kbd>K</kbd></span><span>Command palette (Cmd+K on Mac)</span></li>
        <li><kbd>?</kbd><span>This shortcuts guide</span></li>
        <li><span class="kbd-pair"><kbd>Up</kbd><kbd>Down</kbd></span><span>Move in the palette</span></li>
        <li><kbd>Enter</kbd><span>Open the highlighted result</span></li>
        <li><kbd>Esc</kbd><span>Close palette or dialog</span></li>
      </ul>
      <p class="muted" style="margin-top:14px">Number and ? shortcuts pause while you are typing in a field.</p>
    </div>
  </div>`;
  document.body.appendChild(host);
  const overlay = $("#cmdOverlay"), input = $("#cmdInput");
  overlay.addEventListener("click", e => { if(e.target === overlay) closePalette(); });
  input.addEventListener("input", () => { paletteActive = 0; paintPalette(); });
  input.addEventListener("keydown", e => {
    if(e.key === "ArrowDown" || e.key === "ArrowUp"){
      e.preventDefault();
      if(!paletteItemsNow.length) return;
      paletteActive = (paletteActive + (e.key === "ArrowDown" ? 1 : -1) +
        paletteItemsNow.length) % paletteItemsNow.length;
      paintPalette();
    } else if(e.key === "Enter"){
      e.preventDefault();
      const item = paletteItemsNow[paletteActive];
      if(item){ closePalette(false); item.run(); }
    } else if(e.key === "Escape"){ e.preventDefault(); closePalette(); }
    else if(e.key === "Tab"){ e.preventDefault(); input.focus(); }
  });
  const keys = $("#keysOverlay");
  keys.addEventListener("click", e => { if(e.target === keys) closeShortcuts(); });
  $("#keysClose").addEventListener("click", () => closeShortcuts());
  keys.addEventListener("keydown", e => {
    if(e.key === "Escape"){ e.preventDefault(); closeShortcuts(); }
    else if(e.key === "Tab"){ e.preventDefault(); $("#keysClose").focus(); }
  });
}
function paintPalette(){
  const input = $("#cmdInput"), list = $("#cmdList");
  if(!input || !list) return;
  paletteItemsNow = paletteSearch(input.value.trim().toLowerCase());
  paletteActive = Math.min(paletteActive, Math.max(0, paletteItemsNow.length - 1));
  list.innerHTML = paletteItemsNow.length ? paletteItemsNow.map((item,i) => `
    <div class="cmd-item ${i === paletteActive ? "active" : ""}" id="cmd-opt-${i}"
      role="option" aria-selected="${i === paletteActive}" data-i="${i}">
      <span class="chip" aria-hidden="true">${icon(item.icon)}</span>
      <span class="grow"><span class="cmd-label">${esc(item.label)}</span>
      <span class="cmd-hint">${esc(item.hint)}</span></span>
      ${i === paletteActive ? '<kbd aria-hidden="true">Enter</kbd>' : ""}
    </div>`).join("")
    : `<div class="cmd-empty">Nothing matches. Try a part, project, savings note, or a command like “add”.</div>`;
  input.setAttribute("aria-activedescendant",
    paletteItemsNow.length ? "cmd-opt-" + paletteActive : "");
  list.querySelectorAll(".cmd-item").forEach(el => {
    el.addEventListener("click", () => { const item = paletteItemsNow[Number(el.dataset.i)];
      if(item){ closePalette(false); item.run(); } });
    el.addEventListener("mousemove", () => {
      if(paletteActive !== Number(el.dataset.i)){ paletteActive = Number(el.dataset.i); paintPalette(); } });
  });
  const activeEl = list.querySelector(".cmd-item.active");
  if(activeEl) activeEl.scrollIntoView({ block:"nearest" });
}
const dialogOpen = () => !!($("#confirmOverlay") && !$("#confirmOverlay").hidden) ||
  !!($("#editOverlay") && !$("#editOverlay").hidden) ||
  !!($("#consentOverlay") && $("#consentOverlay").classList.contains("show"));
window.openPalette = () => { if(!user || recoveryMode || dialogOpen()) return;
  ensureOverlays(); closeShortcuts(false);
  const overlay = $("#cmdOverlay"), input = $("#cmdInput");
  if(!overlay.hidden){ closePalette(); return; }
  paletteOpener = document.activeElement;
  overlay.hidden = false; input.value = ""; paletteActive = 0;
  requestAnimationFrame(() => overlay.classList.add("show"));
  paintPalette(); input.focus(); };
function closePalette(restore = true){
  const overlay = $("#cmdOverlay");
  if(!overlay || overlay.hidden) return;
  overlay.classList.remove("show"); overlay.hidden = true;
  if(restore && paletteOpener && paletteOpener.isConnected && paletteOpener.focus)
    paletteOpener.focus();
}
window.openShortcuts = () => { if(!user || recoveryMode || dialogOpen()) return;
  ensureOverlays(); closePalette(false);
  const overlay = $("#keysOverlay");
  shortcutsOpener = document.activeElement;
  overlay.hidden = false;
  requestAnimationFrame(() => overlay.classList.add("show"));
  $("#keysClose").focus(); };
function closeShortcuts(restore = true){
  const overlay = $("#keysOverlay");
  if(!overlay || overlay.hidden) return;
  overlay.classList.remove("show"); overlay.hidden = true;
  if(restore && shortcutsOpener && shortcutsOpener.isConnected && shortcutsOpener.focus)
    shortcutsOpener.focus();
}
document.addEventListener("keydown", e => {
  if(!user || recoveryMode) return;
  if((e.ctrlKey || e.metaKey) && !e.altKey && (e.key || "").toLowerCase() === "k"){
    if($("#consentOverlay")?.classList.contains("show")) return;
    e.preventDefault(); openPalette(); return;
  }
  if(e.key === "?" && !e.ctrlKey && !e.metaKey && !e.altKey && !isTypingTarget(e.target)){
    const cmd = $("#cmdOverlay"), keys = $("#keysOverlay");
    if((cmd && !cmd.hidden) || (keys && !keys.hidden)) return;
    if($("#confirmOverlay") && !$("#confirmOverlay").hidden) return;
    if($("#editOverlay") && !$("#editOverlay").hidden) return;
    if($("#consentOverlay")?.classList.contains("show")) return;
    e.preventDefault(); openShortcuts();
  }
});

/* ---- dashboard hero ---- */
function dashboardHero(ongoing){
  const t = fitOn(todayStr());
  const date = new Date().toLocaleDateString(undefined,
    { weekday:"long", day:"numeric", month:"long", year:"numeric" });
  const coding = hacka && !hacka.error ? hrs(hacka.todaySec)
    : profile.hackatime_key ? "Loading" : "Not set up";
  const stats = [
    { icon:"bank", label:"Electronics savings", val:fmt(balance()), go:"bank" },
    { icon:"code", label:"Coded today", val:coding, go:"dashboard" },
    { icon:"activity", label:"Exercise today",
      val:num(t.exercise_minutes) + " min · " + streak() + "d streak", go:"dashboard" },
    { icon:"projects", label:"Ongoing projects", val:String(ongoing.length), go:"projects" }
  ];
  return `<section class="dash-hero" aria-label="Dashboard summary">
    <svg class="hero-wave" viewBox="0 0 1200 160" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 96 C 220 40, 420 150, 640 104 C 850 60, 1020 130, 1200 84 L1200 160 L0 160 Z" fill="rgba(167,139,250,.16)"/>
      <path d="M0 126 C 260 82, 460 158, 700 122 C 920 90, 1060 142, 1200 118 L1200 160 L0 160 Z" fill="rgba(255,255,255,.07)"/>
    </svg>
    <div class="hero-top">
      <div class="grow">
        <p class="hero-date">${esc(date)}</p>
        <h1>${esc(greeting())}</h1>
        <p class="hero-sub">GitHub, Hackatime, electronics savings, parts and projects — one place.</p>
      </div>
      <div class="hero-actions">
        <button class="hero-btn" onclick="openPalette()" aria-keyshortcuts="Control+K">
          ${icon("search")}<span>Search</span><kbd>Ctrl K</kbd></button>
        <button class="hero-btn" title="Refresh maps" aria-label="Refresh GitHub and Hackatime"
          onclick="refreshMaps()">${icon("refresh")}<span>Refresh maps</span></button>
      </div>
    </div>
    <div class="hero-stats">${stats.map(s => `
      <button class="hero-stat" onclick="go('${s.go}')" aria-label="${esc(s.label)}: ${esc(s.val)}">
        <span class="hero-stat-top">${icon(s.icon)}${esc(s.label)}</span>
        <span class="hero-stat-val">${esc(s.val)}</span>
      </button>`).join("")}</div>
  </section>`;
}

/* ---------------- shell ---------------- */
function render(){
  const navBtns = SECTIONS.map(([id,label],i) =>
    `<button class="${section===id?"active":""}" data-nav="${id}" onclick="go('${id}')"
      title="${label} (press ${i+1})" aria-keyshortcuts="${i+1}"${section===id?' aria-current="page"':""}>${icon(id)}<span>${label}</span></button>`).join("");
  const nav = `<span class="nav-thumb" aria-hidden="true" ${navThumbPos?
    `style="width:${navThumbPos.width}px;transform:translateX(${navThumbPos.left}px);opacity:1"`:""}></span>` + navBtns;
  const drawerNav = navBtns +
    `<button class="drawer-extra" onclick="drawerOpen=false;render();openPalette()">${icon("search")}<span>Search / commands</span></button>
     <button class="drawer-extra" onclick="drawerOpen=false;render();openShortcuts()">${icon("keyboard")}<span>Keyboard shortcuts</span></button>`;
  if(!SECTIONS.some(([id])=>id===section)) section = "dashboard";
  const switched = section !== lastSection;
  const sectionLabel = (SECTIONS.find(([id]) => id === section) || [])[1] || "Dashboard";
  document.title = section === "dashboard" ? "My Developer Hub" : sectionLabel + " · My Developer Hub";
  const body = {dashboard:viewDashboard,bank:viewBank,parts:viewParts,projects:viewProjects,
    settings:viewSettings}[section]();
  $("#app").innerHTML = `
    <div class="drawer ${drawerOpen?"open":""}" onclick="if(event.target===this)toggleDrawer(false)">
      <div class="drawer-panel" role="dialog" aria-modal="true" aria-label="Menu"><div class="logo" style="margin-bottom:14px"><i></i> My Developer Hub</div>${drawerNav}</div>
    </div>
    <div class="wrap">
      <header class="topbar">
        <button class="burger" aria-label="Open menu" aria-haspopup="dialog" aria-expanded="${drawerOpen}" onclick="toggleDrawer(true)">${icon("menu")}</button>
        <div class="logo"><i></i> My Developer Hub</div>
        <nav class="nav" aria-label="Primary">${nav}</nav>
        <button class="theme-btn" data-theme-toggle onclick="toggleTheme()" aria-pressed="false" aria-label="Switch to Pure Black dark theme" title="Dark"><span class="theme-ic theme-ic-moon">${icon("moon")}</span><span class="theme-ic theme-ic-leaf">${icon("leaf")}</span><span data-theme-label>Dark</span></button>
        <button class="cmd-btn" onclick="openPalette()" aria-keyshortcuts="Control+K"
          aria-label="Open command palette, search everything" title="Search everything (Ctrl+K)">
          ${icon("search")}<span>Search</span><kbd>Ctrl K</kbd></button>
      </header>
      <main id="main" tabindex="-1" class="${switched?"section-anim":""}">${body}</main>
    </div>
    <nav class="bottom-nav" aria-label="Primary">${SECTIONS.map(([id,label]) =>
      `<button class="${section===id?"active":""}" onclick="go('${id}')"
        ${section===id?'aria-current="page"':""} aria-label="${label}">${icon(id)}<span>${id==="dashboard"?"Home":id==="projects"?"Projects":label}</span></button>`).join("")}</nav>`;
  lastSection = section;
  applyTheme(currentTheme(), false);
  positionNavThumb(); initTilt(); initAnimations(switched); wirePartImagePicker(); scrollHeatmapsToEnd();
}
window.go = id => { section=id; drawerOpen=false; render();
  window.scrollTo({ top:0, behavior: reducedMotion() ? "auto" : "smooth" }); };
/* keyboard shortcuts: 1-5 switch sections (see Settings for the hint) */
document.addEventListener("keydown", e => {
  if(!user || recoveryMode || e.metaKey || e.ctrlKey || e.altKey) return;
  const i = ["1","2","3","4","5"].indexOf(e.key);
  if(i < 0) return;
  const t = e.target;
  if(t && (t.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(t.tagName))) return;
  const confirmEl = $("#confirmOverlay");
  if(confirmEl && !confirmEl.hidden) return; // confirm dialog is open
  const editEl = $("#editOverlay");
  if(editEl && !editEl.hidden) return; // edit dialog is open
  if($("#cmdOverlay") && !$("#cmdOverlay").hidden) return; // command palette is open
  if($("#keysOverlay") && !$("#keysOverlay").hidden) return; // shortcuts guide is open
  if($("#consentOverlay")?.classList.contains("show")) return;
  e.preventDefault();
  go(SECTIONS[i][0]);
});
window.toggleDrawer = open => {
  if(!open && drawerOpen){
    const d = document.querySelector(".drawer");
    if(d && !matchMedia("(prefers-reduced-motion: reduce)").matches){
      d.classList.add("closing");
      setTimeout(()=>{ drawerOpen=false; render(); }, 190);
      return;
    }
  }
  drawerOpen=open; render();
};
function positionNavThumb(){
  const nav = document.querySelector(".topbar .nav");
  if(!nav) return;
  const active = nav.querySelector("button.active"), thumb = nav.querySelector(".nav-thumb");
  if(!active || !thumb) return;
  const place = () => { thumb.style.width = active.offsetWidth+"px";
    thumb.style.transform = `translateX(${active.offsetLeft}px)`; thumb.style.opacity = "1";
    navThumbPos = { left: active.offsetLeft, width: active.offsetWidth }; };
  requestAnimationFrame(place);
  if(!nav._thumbResize){ nav._thumbResize = true;
    addEventListener("resize", () => { const a=document.querySelector(".topbar .nav button.active");
      const t=document.querySelector(".topbar .nav .nav-thumb");
      if(a&&t){ t.style.width=a.offsetWidth+"px"; t.style.transform=`translateX(${a.offsetLeft}px)`; } }); }
}
/* 3D tilt + cursor glare on cards (desktop mouse only; off for reduced motion).
   --mx/--my drive the radial glare overlay in styles.css (.tilt::before). */
function initTilt(){
  if(!matchMedia("(pointer:fine)").matches ||
     matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  document.querySelectorAll(".card,.info,.hero-dark,.dash-hero,.item,.auth-card,.auth-shell,.strip").forEach(el => {
    if(el._tilt) return; el._tilt = true; el.classList.add("tilt");
    const max = el.classList.contains("auth-card") || el.classList.contains("auth-shell") ? 2.2
      : el.classList.contains("dash-hero") ? 2.4 : 5.5;
    let raf = 0, px = 0, py = 0;
    const reset = () => {
      if(raf) cancelAnimationFrame(raf); raf = 0;
      el.classList.remove("tilt-on");
      el.style.transform = ""; el.style.filter = "";
      el.style.setProperty("--mx", "50%"); el.style.setProperty("--my", "50%");
    };
    el.addEventListener("pointermove", e => {
      if(e.pointerType !== "mouse") return;
      if(el.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)){ reset(); return; }
      px = e.clientX; py = e.clientY;
      if(raf) return; // coalesce to one style write per frame
      raf = requestAnimationFrame(() => {
        raf = 0;
        if(!el.isConnected) return;
        const r = el.getBoundingClientRect();
        if(!r.width || !r.height) return;
        const nx = Math.min(1, Math.max(0, (px - r.left) / r.width));
        const ny = Math.min(1, Math.max(0, (py - r.top) / r.height));
        el.classList.add("tilt-on");
        el.style.setProperty("--mx", (nx * 100).toFixed(1) + "%");
        el.style.setProperty("--my", (ny * 100).toFixed(1) + "%");
        el.style.transform = `perspective(850px) rotateX(${(-(ny - .5) * max).toFixed(2)}deg) rotateY(${((nx - .5) * max).toFixed(2)}deg) translateY(-3px)`;
        el.style.filter = "brightness(1.04)";
      });
    });
    el.addEventListener("pointerleave", reset);
  });
}
/* edge swipe (touch) moves between sections */
(function(){
  let sx=null, sy=null;
  addEventListener("touchstart", e => {
    if(!user || recoveryMode || drawerOpen){ sx=null; return; }
    const x=e.touches[0].clientX;
    if(x<26 || x>innerWidth-26){ sx=x; sy=e.touches[0].clientY; } else sx=null;
  }, {passive:true});
  addEventListener("touchend", e => {
    if(sx===null) return;
    const dx=e.changedTouches[0].clientX-sx, dy=e.changedTouches[0].clientY-sy; sx=null;
    if(Math.abs(dx)<70 || Math.abs(dy)>60) return;
    const i=SECTIONS.findIndex(([id])=>id===section);
    const next=SECTIONS[i+(dx<0?1:-1)];
    if(next) go(next[0]);
  }, {passive:true});
})();
function titleRow(title, extra=""){
  const d = new Date().toLocaleDateString(undefined,{weekday:"short",day:"numeric",month:"short",year:"numeric"});
  return `<div class="title-row"><h1>${esc(title)}</h1><span class="pill">${d}</span>${extra}</div>`;
}
function barChart(days, key){ // days: [{label, value, tip}]
  const max = Math.max(...days.map(d=>num(d.value)), 1);
  return `<div class="chart" data-anim="${esc(key||"chart")}" data-sig="${days.map(d=>num(d.value)).join(",")}">${days.map((d,i)=>`
    <button class="col" aria-label="${esc(d.tip)}"><span class="tip" aria-hidden="true">${esc(d.tip)}</span>
    <span class="b ${num(d.value)?"":"empty"}" style="--i:${i};height:${Math.max(3,Math.round(num(d.value)/max*100))}%"></span></button>`).join("")}</div>
    <div class="chart-x">${days.map(d=>`<span>${esc(d.label)}</span>`).join("")}</div>`;
}
function infoCard(icon,label,val,pct,goTo,count){
  const c = count ? ` data-count="${num(count.v)}" data-count-key="${count.key}" data-count-format="${count.format||"int"}"${count.suffix?` data-count-suffix="${esc(count.suffix)}"`:""}` : "";
  return `<button class="info" onclick="go('${goTo}')" aria-label="${esc(label)}: ${esc(String(val).replace(/<[^>]+>/g,''))}. Open section">
    <span class="top"><span class="chip" aria-hidden="true">${icon}</span>${label}<span class="dots" aria-hidden="true">•••</span></span>
    <span class="val"${c}>${val}</span>
    <span class="bar"><i style="--p:${Math.min(100,Math.max(0,num(pct)))/100}"></i></span></button>`;
}
function last7(){ const out=[]; for(let i=6;i>=0;i--){ const d=new Date(); d.setDate(d.getDate()-i);
  out.push(d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0")); } return out; }
function streak(){ let s=0; const d=new Date();
  if(!fitOn(todayStr()).exercise) d.setDate(d.getDate()-1);
  while(true){ const k=d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
    if(fitOn(k).exercise){ s++; d.setDate(d.getDate()-1); } else break; } return s; }

/* ---------------- Dashboard: developer home with 3 maps ---------------- */
function heatmapCells(days, cls){
  // days: [{date, level 0-4, tip}] rendered as week columns (7 rows)
  return `<div class="heatmap ${cls||""}" role="img" aria-label="Activity heatmap">${days.map((d,i)=>
    `<span class="hm-cell lv${Math.min(4,Math.max(0,num(d.level)))}" style="--i:${Math.min(i,90)}" title="${esc(d.tip)}"></span>`).join("")}</div>`;
}

function yearHeatmap(cells, cls, label){
  // Full-year GitHub-style map: Sunday-aligned week columns + month labels.
  if(!cells.length) return "";
  const first = new Date(cells[0].date + "T12:00:00");
  const pad = isNaN(first) ? 0 : first.getDay(); // blank cells before first Sunday row
  const weeks = Math.ceil((pad + cells.length) / 7);
  const months = []; let prevMonth = -1;
  for(let w = 0; w < weeks; w++){
    const idx = w * 7 - pad;
    const cell = cells[Math.max(0, Math.min(cells.length - 1, idx))];
    const d = new Date(cell.date + "T12:00:00");
    if(!isNaN(d) && d.getMonth() !== prevMonth){
      prevMonth = d.getMonth();
      // skip a label that would collide with the previous one
      if(!months.length || w - months[months.length-1].w >= 3)
        months.push({ w, name:d.toLocaleDateString(undefined,{month:"short"}) });
    }
  }
  const blanks = Array.from({length:pad}, () =>
    `<span class="hm-cell hm-blank" aria-hidden="true"></span>`).join("");
  return `<div class="heatmap-scroll hm-year-scroll" data-scroll-end tabindex="0" role="region" aria-label="${esc(label || "Activity, last year")}">
    <div class="hm-year">
      <div class="hm-months" aria-hidden="true" style="grid-template-columns:repeat(${weeks},var(--hm-col,14px))">${months.map(m =>
        `<span style="grid-column:${m.w + 1}">${esc(m.name)}</span>`).join("")}</div>
      <div class="heatmap ${cls || ""}" role="img" aria-label="${esc(label || "Activity heatmap, last year")}">${blanks}${cells.map((d,i) =>
        `<span class="hm-cell lv${Math.min(4,Math.max(0,num(d.level)))}" style="--i:${Math.min(i,90)}" title="${esc(d.tip)}"></span>`).join("")}</div>
    </div></div>`;
}
function scrollHeatmapsToEnd(){
  document.querySelectorAll("[data-scroll-end]").forEach(el => { el.scrollLeft = el.scrollWidth; });
}
function githubMap(){
  const name = githubUsername();
  if(!name) return `<div class="big">—</div>
    <p class="muted" style="margin-top:10px">Add your GitHub username in <b>Settings</b> to see your contribution map here.</p>
    <button class="pill" style="margin-top:14px" onclick="goFocus('settings','#sgh')">Add GitHub username</button>`;
  if(!gh) return `<div class="skel" style="height:44px;width:min(220px,70%)"></div>
    <div class="skel" style="height:104px;margin-top:14px"></div>
    <p class="muted" style="margin-top:10px">Loading GitHub map for ${esc(name)}...</p>`;
  if(gh.error || !Array.isArray(gh.days) || !gh.days.length) return `<div class="big">—</div>
    <p class="muted" style="margin-top:10px">Could not load GitHub for <b>${esc(name)}</b>. Check the username in Settings, then try again.</p>
    <button class="pill" style="margin-top:14px" onclick="refreshGitHub(this)">Try again</button>`;
  const cells = gh.days.map(d=>({date:d.date, level:d.level,
    tip:relDateLabel(d.date)+" · "+num(d.count)+" contribution"+(num(d.count)===1?"":"s")}));
  return `<div class="map-head"><div class="big">${num(gh.total).toLocaleString()} <small>contributions · last year</small></div>
      <span class="streak-chip">${icon("flame")} ${num(gh.streak)} day streak</span></div>
    ${yearHeatmap(cells,"gh","GitHub contributions, last year")}
    <div class="hm-legend"><span>Less</span>${[0,1,2,3,4].map(l=>`<span class="hm-cell lv${l}"></span>`).join("")}<span>More</span>
      <a class="hm-link" href="https://github.com/${encodeURIComponent(name)}" target="_blank" rel="noopener">@${esc(name)} ${icon("external")}</a></div>`;
}
function hackatimeMap(){
  if(!profile.hackatime_key)
    return `<div class="big">—</div><p class="muted" style="margin-top:10px">Add your Hackatime ID or key in <b>Settings</b> to see your coding map here.</p>
      <button class="pill" style="margin-top:14px" onclick="go('settings')">Open Settings</button>${codingGoalStrip()}`;
  if(!hacka) return `<div class="skel" style="height:44px;width:min(220px,70%)"></div>
    <div class="skel" style="height:104px;margin-top:14px"></div>
    <p class="muted" style="margin-top:10px">Loading Hackatime...</p>`;
  if(hacka.error || !Array.isArray(hacka.days) || !hacka.days.length)
    return `<div class="big">—</div><p class="muted" style="margin-top:10px">Could not load Hackatime. Check your ID/key in Settings.</p>
      <button class="pill" style="margin-top:14px" onclick="loadHackatime(this)">Try again</button>${codingGoalStrip()}`;
  const weekSec = hacka.days.slice(-7).reduce((a,d)=>a+num(d.sec),0);
  const max = Math.max(...hacka.days.map(d=>num(d.sec)), 1);
  const cells = hacka.days.map(d=>({date:d.date,
    level: num(d.sec)===0?0:Math.min(4, 1+Math.floor(num(d.sec)/max*3.99)),
    tip: relDateLabel(d.date)+" · "+hrs(d.sec)+" coded"}));
  const langs = (hacka.langs||[]).length
    ? `<div class="lang-row">${hacka.langs.map(l=>`<span class="lang-chip">${esc(l.name)} · ${hrs(l.sec)}</span>`).join("")}</div>` : "";
  return `<div class="map-head"><div class="big">${hrs(hacka.todaySec)} <small>coded today</small></div>
      <span class="streak-chip">${icon("clock")} ${hrs(weekSec)} this week</span></div>
    ${barChart(hacka.days.slice(-7).map(d=>({label:/^\d{4}-\d{2}-\d{2}$/.test(String(d.date||"")) ? new Date(d.date+"T12:00:00").toLocaleDateString(undefined,{weekday:"narrow"}) : "·",
      value:num(d.sec), tip:relDateLabel(d.date)+" · "+hrs(d.sec)})), "hacka-chart")}
    <div class="heatmap-scroll" style="margin-top:14px">${heatmapCells(cells,"hk")}</div>
    <div class="hm-legend"><span>Last 28 days</span><span style="margin-left:auto">Less</span>${[0,1,2,3,4].map(l=>`<span class="hm-cell lv${l}"></span>`).join("")}<span>More</span></div>
    ${langs}${codingGoalStrip()}`;
}
function fitnessMap(){
  const t = fitOn(todayStr());
  const goal = num(profile.water_goal_ml) > 0 ? num(profile.water_goal_ml) : 2000;
  const waterPct = Math.round(num(t.water_ml)/goal*100);
  const daysYear = []; for(let i=364;i>=0;i--) daysYear.push(dayStr(-i));
  const cells = daysYear.map(d=>{ const f = fitOn(d); const m = num(f.exercise_minutes);
    return { date:d, level: m===0?0:m<15?1:m<30?2:m<60?3:4,
      tip: relDateLabel(d)+" · "+(m?m+" min exercise":"no exercise") }; });
  const yearMinutes = fitness.filter(f=>String(f.log_date||"").startsWith(todayStr().slice(0,4)))
    .reduce((sum,f)=>sum+num(f.exercise_minutes),0);
  const yearHours = (yearMinutes/60).toFixed(1).replace(/\.0$/,"");
  return `<div class="map-head"><div class="big">${num(t.exercise_minutes)} <small>minutes today</small></div>
      <span class="streak-chip">${icon("flame")} ${streak()} day streak · ${yearHours}h this year</span></div>
    ${yearHeatmap(cells,"fit","Exercise time, last year")}
    <div class="hm-legend fit-legend"><span>Last year</span><span style="margin-left:auto">Less</span>${[0,1,2,3,4].map(l=>`<span class="hm-cell lv${l}"></span>`).join("")}<span>More</span></div>
    <form class="quick-add" onsubmit="addExerciseTime(event)">
      <label class="sr-only" for="exQuick">Exercise minutes to add</label>
      <input type="number" id="exQuick" min="1" max="1440" inputmode="numeric" autocomplete="off" placeholder="Minutes">
      <button class="pill" type="submit">${icon("activity")} Add time</button>
      <button class="pill light water-btn" type="button" onclick="addWaterQuick(250,this)" aria-label="Add 250 ml water">${icon("drop")} +250 ml</button>
    </form>
    <p class="muted" style="margin-top:8px">Water today: ${num(t.water_ml)} / ${goal} ml (${waterPct}%)</p>`;
}
window.addExerciseTime = async e => { e.preventDefault();
  const m = Math.floor(Number($("#exQuick").value)||0);
  if(m <= 0){ toast("Add minutes first — the map is made from time.", "error");
    const el = $("#exQuick"); if(el) el.focus(); return; }
  const t = fitOn(todayStr());
  const done = beginBusy(e.submitter, "Saving...");
  try { if(await saveFitness({exercise:true, exercise_minutes:num(t.exercise_minutes)+m})){
    toast("Exercise time added"); render(); } }
  finally { done(); } };
window.addWaterQuick = async (ml, btn) => { const t = fitOn(todayStr());
  const done = beginBusy(btn, "Saving...");
  try { if(await saveFitness({water_ml:Math.max(0,num(t.water_ml)+ml)})) render(); }
  finally { done(); } };
function reposCard(){
  if(!githubUsername())
    return `<p class="muted">Add your GitHub username in Settings to see your recent repositories here.</p>`;
  if(!gh || gh.error || !gh.repos || !gh.repos.length)
    return `<p class="muted">${gh && gh.error ? "Repositories could not load right now." : "Loading repositories..."}</p>`;
  return `<div class="repo-list">${gh.repos.map(r=>`
    <a class="repo" href="${esc(safeHref(r.url))}" target="_blank" rel="noopener">
      <span class="chip">${icon("github")}</span>
      <span class="grow"><span class="name">${esc(r.name)}</span>
      <span class="muted">${esc(r.lang||"Code")} · updated ${esc(r.updated)}</span></span>
      <span class="repo-star">${icon("star")} ${num(r.stars)}</span>${icon("external","repo-ext")}
    </a>`).join("")}</div>`;
}
function viewDashboard(){
  const ongoing = projects.filter(p=>p.status!=="done");
  const avgProgress = ongoing.length ? Math.round(ongoing.reduce((s,p)=>s+num(p.progress),0)/ongoing.length) : 0;
  const name = githubUsername();
  return dashboardHero(ongoing) + onboardingCard() + lowStockCard() + `
  <div class="quick-links" aria-label="Quick links">
    ${name ? `<a href="https://github.com/${encodeURIComponent(name)}" target="_blank" rel="noopener">${icon("github")} GitHub</a>` : ""}
    <a href="https://hackatime.hackclub.com" target="_blank" rel="noopener">${icon("code")} Hackatime</a>
    <a href="https://seyam.me" target="_blank" rel="noopener">${icon("external")} seyam.me</a>
    <a href="https://devhub.seyam.me" target="_blank" rel="noopener">${icon("dashboard")} devhub</a>
  </div>
  <div class="grid2 dash-grid">
    <div class="dash-col">
      <div class="panel-h"><h3>GitHub map</h3><span class="muted">Contributions</span></div>
      <div class="card map-card">${githubMap()}</div>
      <div class="panel-h" style="margin-top:20px"><h3>Hackatime map</h3><span class="muted">Coding time</span></div>
      <div class="card map-card">${hackatimeMap()}</div>
      <div class="panel-h" style="margin-top:20px"><h3>Fitness map</h3><span class="muted">Exercise time</span></div>
      <div class="card map-card">${fitnessMap()}</div>
    </div>
    <div class="dash-col">
      <div class="panel-h"><h3>Overview</h3><span class="muted">Developer hub</span></div>
      <div class="info-grid">
        <button class="hero-dark" onclick="go('bank')" style="grid-row:span 2" aria-label="Electronics savings ${esc(fmt(balance()))}. Open Savings">
          <span class="top"><span class="chip" aria-hidden="true">${icon("bank")}</span>Savings<span class="hero-dark-sub">for electronics</span></span>
          <span class="val" data-count="${balance()}" data-count-key="dash-balance" data-count-format="money">${fmt(balance())}</span></button>
        ${infoCard(icon("parts"),"Parts",stockParts().reduce((s,p)=>s+num(p.quantity),0)+" pcs",Math.min(100,stockParts().length*10),"parts",{v:stockParts().reduce((s,p)=>s+num(p.quantity),0),key:"dash-parts",suffix:" pcs"})}
        ${infoCard(icon("projects"),"Projects",ongoing.length+" ongoing",avgProgress,"projects",{v:ongoing.length,key:"dash-projects",suffix:" ongoing"})}
        ${infoCard(icon("github"),"GitHub",!name?"Add GitHub":gh&&!gh.error?num(gh.total).toLocaleString()+` <span class="val-unit">contributions</span>`:"Loading",gh&&!gh.error?Math.min(100,num(gh.streak)*10):0,name?"dashboard":"settings")}
        ${infoCard(icon("code"),"Coding",hacka&&!hacka.error?hrs(hacka.todaySec)+" today":(profile.hackatime_key?"Loading":"Add Hackatime"),hacka&&!hacka.error?Math.min(100,num(hacka.todaySec)/144):0,"settings")}
      </div>
      <p class="muted" style="margin-top:14px">Parts value ${fmt(partsValue())} · ${parts.filter(p=>p.needed).length} needed · ${stockParts().filter(p=>num(p.quantity)===0).length} out of stock</p>
      <div class="panel-h" style="margin-top:20px"><h3>Recent repositories</h3>${name?`<span class="muted">@${esc(name)}</span>`:""}</div>
      <div class="card repo-card">${reposCard()}</div>
    </div>
  </div>`;
}

/* ---------------- Savings for electronics (bank_transactions data) ---------------- */
function viewBank(){
  const bal = balance();
  const q = bankQuery.toLowerCase();
  const rows = bank.filter(t=>!q || (t.note||"").toLowerCase().includes(q));
  // running balance chart (oldest -> newest, last 30)
  const asc = [...bank].reverse(); let run=0;
  const pts = asc.map(t=>{ run+=num(t.amount); return {date:t.txn_date, v:run}; }).slice(-30);
  let chart = `<p class="muted">Add your first savings to see the savings chart.</p>`;
  if(pts.length){
    const min=Math.min(...pts.map(p=>p.v),0), max=Math.max(...pts.map(p=>p.v),1);
    const W=640,H=180,P=14;
    const xy = pts.map((p,i)=>[P+i*(W-2*P)/Math.max(1,pts.length-1), H-P-((p.v-min)/(max-min||1))*(H-2*P)]);
    chart = `<svg class="bank-chart" data-anim="bank-chart" data-sig="${pts.map(p=>p.v).join(",")}" viewBox="0 0 ${W} ${H}" style="width:100%;height:auto" role="img" aria-label="Electronics savings chart">
      <polygon class="bank-area" fill="#8b5cf6" points="${xy.map(p=>p.join(",")).join(" ")} ${xy[xy.length-1][0]},${H} ${xy[0][0]},${H}"/>
      <polyline class="bank-line" pathLength="1" fill="none" stroke="#111" stroke-width="3" stroke-linejoin="round" stroke-linecap="round" points="${xy.map(p=>p.join(",")).join(" ")}"/>
      ${xy.map((p,i)=>`<circle class="bank-dot" style="--i:${i}" cx="${p[0]}" cy="${p[1]}" r="4" fill="#8b5cf6"><title>${esc(relDateLabel(pts[i].date))} · ${esc(fmt(pts[i].v))}</title></circle>`).join("")}
    </svg><div style="display:flex;justify-content:space-between" class="muted"><span>Low ${fmt(min)}</span><span>High ${fmt(max)}</span></div>`;
  }
  return titleRow("Savings for electronics",
      `<button class="pill light export-btn" onclick="exportBankCsv()">${icon("download")} Export CSV</button>`) +
  `<p class="muted section-sub">Money you are saving for electronics parts and builds. Add savings when you put money aside, Spend when you buy something.</p>` + `
  <div class="grid2">
    <div>
      <button class="hero-dark" style="min-height:190px;width:100%" onclick="document.getElementById('amt').focus()" aria-label="Electronics savings balance ${esc(fmt(bal))}. Add savings">
        <span class="top"><span class="chip" aria-hidden="true">${icon("bank")}</span>Electronics savings balance</span><span class="val" data-count="${bal}" data-count-key="bank-balance" data-count-format="money">${fmt(bal)}</span></button>
      <div class="card sage" style="margin-top:18px"><div class="panel-h"><h3>Savings chart</h3></div>${chart}</div>
      <div style="margin-top:18px">${savingsGoalCard()}</div>
    </div>
    <div class="card">
      <div class="panel-h"><h3>Add or spend savings</h3></div>
      <form class="form" id="bankForm" onsubmit="addTxn(event)">
        <label>Amount<input type="number" id="amt" step="any" min="0" required inputmode="decimal" autocomplete="off" placeholder="500"></label>
        <label>Note<input type="text" id="note" autocomplete="off" placeholder="Pocket money, ESP32, sensor…"></label>
        <label>Date<input type="date" id="bdate" autocomplete="off" value="${todayStr()}"></label>
        <div class="row">
          <button class="pill" type="submit" data-dir="1" style="flex:1;justify-content:center">+ Add savings</button>
          <button class="pill light" type="submit" data-dir="-1" style="flex:1;justify-content:center;border:1px solid var(--line)">- Spend</button>
        </div>
      </form>
    </div>
  </div>
  <h2 class="section-h">Savings history</h2>
  <input type="search" class="search" aria-label="Search savings history" autocomplete="off" placeholder="Search savings history…" value="${esc(bankQuery)}"
    oninput="bankQuery=this.value;render();const s=document.querySelector('.search');s.focus();s.setSelectionRange(s.value.length,s.value.length)">
  <div class="list">${rows.length ? rows.map(t=>`
    <div class="item"><span class="chip" aria-hidden="true">${icon(num(t.amount)>=0?"arrowDown":"arrowUp")}</span>
      <div class="grow"><div class="name">${esc(t.note||(num(t.amount)>=0?"Add savings":"Spend"))}</div>
      <div class="muted">${relDateLabel(t.txn_date)}</div></div>
      <b style="color:${num(t.amount)>=0?"var(--green)":"var(--red)"}">${num(t.amount)>=0?"+":"−"}${fmt(Math.abs(num(t.amount)))}</b>
      <button class="small-btn" aria-label="Edit savings entry ${esc(t.note||dateLabel(t.txn_date))}" onclick="editTxn('${t.id}',this)">Edit</button>
      <button class="small-btn danger" aria-label="Delete savings entry ${esc(t.note||dateLabel(t.txn_date))}" onclick="delTxn('${t.id}',this)">Delete</button>
    </div>`).join("") : (bank.length
      ? emptyState("search","No matches","No savings entry matches your search. Try another word.")
      : emptyState("bank","No savings yet","Add your first electronics savings above and your savings chart will appear here."))}
  </div>`;
}
window.addTxn = async e => {
  e.preventDefault();
  const dir = Number(e.submitter?.dataset.dir || 1);
  const amt = Math.abs(Number($("#amt").value));
  if(!amt) return toast("Enter an amount");
  const done = beginBusy(e.submitter, dir > 0 ? "Adding savings…" : "Spending…");
  try {
    const { data, error } = await sb.from("bank_transactions")
      .insert({amount:dir*amt, note:$("#note").value.trim(), txn_date:$("#bdate").value||todayStr()}).select().single();
    if(error) return fail(error);
    bank.unshift(data); bank.sort((a,b)=>b.txn_date.localeCompare(a.txn_date)); toast("Saved"); render();
  } finally { done(); }
};
window.editTxn = async (id, btn) => {
  const t = bank.find(x=>x.id===id); if(!t) return;
  await editDialog({
    title: "Edit savings entry",
    hint: dateLabel(t.txn_date) + " · " + (num(t.amount)>=0 ? "+" : "−") + fmt(Math.abs(num(t.amount))),
    fields: [
      { name:"note", label:"Note", value:t.note||"", placeholder:"Pocket money, ESP32, sensor…" },
      { name:"amount", label:"Amount", value:t.amount, type:"number", step:"any", inputMode:"decimal",
        required:true, help:"Use a minus sign for spending, for example -200." }
    ],
    validate: v => {
      const amount = Number(v.amount);
      if(v.amount.trim() === "" || !isFinite(amount))
        return { field:"amount", message:"Enter a valid amount, for example 500, or -200 for spending." };
      if(amount === 0)
        return { field:"amount", message:"Amount cannot be 0. Enter how much you saved or spent." };
      return null;
    },
    onSave: async v => {
      const { data, error } = await sb.from("bank_transactions")
        .update({ note:v.note, amount:Number(v.amount) }).eq("id",id).select().single();
      if(error){ console.error(error); return "Could not save. " + (error.message || "Please try again."); }
      Object.assign(t,data); toast("Updated"); render(); return true;
    }
  });
};
window.delTxn = async (id, btn) => {
  const t = bank.find(x=>x.id===id);
  if(!await confirmDialog({ title:"Delete this savings entry?",
    message:(t ? `${t.note || (num(t.amount)>=0?"Add savings":"Spend")} · ${fmt(Math.abs(num(t.amount)))} · ${dateLabel(t.txn_date)}. ` : "") +
      "This cannot be undone.",
    confirmText:"Delete", danger:true })) return;
  const done = beginBusy(btn, "Deleting…");
  try {
    const { error } = await sb.from("bank_transactions").delete().eq("id",id);
    if(error) return fail(error);
    bank = bank.filter(x=>x.id!==id); toast("Deleted"); render();
  } finally { done(); }
};

/* ---------------- Parts ---------------- */
function partItem(p){
  return `<div class="item">
    ${safeImg(p.image_url)?`<img src="${esc(safeImg(p.image_url))}" alt="${esc(p.name)}" loading="lazy" decoding="async" onerror="this.remove()">`:`<span class="chip" aria-hidden="true">${icon("parts")}</span>`}
    <div class="grow"><div class="name">${esc(p.name)}</div>
    <div class="muted">${fmt(p.price)} each · total ${fmt(num(p.price)*num(p.quantity))}${!p.needed&&num(p.quantity)===0?' · <b style="color:var(--red)">Out of stock</b>':""}</div></div>
    ${p.needed
      ? `<button class="small-btn dark" aria-label="Move ${esc(p.name)} to stock" onclick="gotPart('${p.id}',this)">Got it → stock</button>`
      : `<div class="qty"><button aria-label="Decrease quantity of ${esc(p.name)}" onclick="qtyPart('${p.id}',-1,this)">−</button>
         <b style="min-width:28px;text-align:center" aria-label="Quantity ${num(p.quantity)}">${num(p.quantity)}</b>
         <button aria-label="Increase quantity of ${esc(p.name)}" onclick="qtyPart('${p.id}',1,this)">+</button></div>`}
    <button class="small-btn" aria-label="Edit part ${esc(p.name)}" onclick="editPart('${p.id}',this)">Edit</button>
    <button class="small-btn danger" aria-label="Delete part ${esc(p.name)}" onclick="delPart('${p.id}',this)">Delete</button>
  </div>`;
}
function viewParts(){
  const q = partsQuery.toLowerCase();
  const match = p => !q || String(p.name||"").toLowerCase().includes(q);
  const stock = stockParts().filter(match), needed = parts.filter(p=>p.needed).filter(match);
  return titleRow("Parts", `<span class="pill light">${stockParts().reduce((s,p)=>s+num(p.quantity),0)} pcs · ${fmt(partsValue())}</span>
    <button class="pill light export-btn" onclick="exportPartsCsv()">${icon("download")} Export CSV</button>`) + `
  <div class="card">
    <div class="panel-h"><h3>+ Add part</h3></div>
    <form class="form" onsubmit="addPart(event)">
      <div class="row">
        <label style="flex:2;min-width:180px">Name<input type="text" id="pname" required autocomplete="off" placeholder="ESP32, servo, LED…"></label>
        <label style="flex:1;min-width:100px">Quantity<input type="number" id="pqty" min="0" inputmode="numeric" autocomplete="off" value="1"></label>
        <label style="flex:1;min-width:100px">Price each<input type="number" id="pprice" min="0" step="any" inputmode="decimal" autocomplete="off" value="0"></label>
      </div>
      <div class="row">
        <div style="flex:2;min-width:200px">
          <span style="display:block;font-weight:600;font-size:14px;margin-bottom:6px">Photo (optional)</span>
          <div id="pdrop" tabindex="0" role="button" aria-label="Upload part photo"
            style="border:2px dashed #cfc9c0;border-radius:14px;padding:8px 12px;text-align:center;cursor:pointer;background:#faf8f4;transition:border-color .2s,background .2s">
            <div id="pdropEmpty" style="font-size:14px">${icon("camera")} <b>Tap to upload photo</b> <small style="color:#8a857d">or drag &amp; drop</small></div>
            <div id="pdropPreview" style="display:none;position:relative">
              <img id="pimgPreview" alt="Part photo preview" loading="lazy" decoding="async" style="max-height:90px;max-width:100%;border-radius:12px;object-fit:contain">
              <button type="button" id="pimgRemove" aria-label="Remove photo"
                style="position:absolute;top:6px;right:6px;width:32px;height:32px;border:0;border-radius:50%;background:#111;color:#fff;font-size:16px;cursor:pointer">${icon("x")}</button>
            </div>
          </div>
          <input type="file" id="pfile" accept="image/*" hidden>
        </div>
        <label style="flex:1;min-width:150px;align-self:flex-start">List<select id="pneeded" style="padding:12px 14px">
          <option value="0">In stock</option><option value="1">Needed / wishlist</option></select></label>
      </div>
      <button class="pill" style="justify-content:center">Add part</button>
    </form>
  </div>
  <h2 class="section-h">In stock</h2>
  <input type="search" class="search" aria-label="Search parts" autocomplete="off" placeholder="Search parts…" value="${esc(partsQuery)}"
    oninput="partsQuery=this.value;render();const s=document.querySelector('.search');s.focus();s.setSelectionRange(s.value.length,s.value.length)">
  <div class="list">${stock.length?stock.map(partItem).join(""):(partsQuery
    ? emptyState("search","No matches","No part in stock matches your search.")
    : emptyState("parts","No parts yet","Add your first part above — ESP32, servo, LED, anything."))}</div>
  <h2 class="section-h">Needed / wishlist</h2>
  <div class="list">${needed.length?needed.map(partItem).join(""):(partsQuery
    ? emptyState("search","No matches","Nothing on your wishlist matches your search.")
    : emptyState("needed","Nothing needed right now","Parts you want to buy later will wait for you here."))}</div>`;
}

/* ---- part photo upload: compress -> Supabase Storage -> public URL,
        with data-URL fallback so it works before the bucket SQL is run ---- */
let pendingPartImage = null; // File chosen in Add Part form
function compressImage(file){
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 800 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      c.toBlob(b => b ? resolve(b) : reject(new Error("compress")), "image/jpeg", 0.82);
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}
async function uploadPartImage(file){
  const blob = await compressImage(file);
  try {
    const path = `${user.id}/${Date.now()}.jpg`;
    const { error } = await sb.storage.from("part-images").upload(path, blob, { contentType:"image/jpeg" });
    if(error) throw error;
    return { url: sb.storage.from("part-images").getPublicUrl(path).data.publicUrl, stored:true };
  } catch(e) {
    const dataUrl = await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(blob); });
    return { url: dataUrl, stored:false };
  }
}
function setPendingPartImage(file){
  if(file){
    if(!file.type.startsWith("image/")) return toast("That file is not an image. Choose a photo.", "error");
    if(file.size > 8*1024*1024) return toast("Photo is too big (max 8MB). Choose a smaller one.", "error");
  }
  pendingPartImage = file || null;
  const empty = $("#pdropEmpty"), prev = $("#pdropPreview"), img = $("#pimgPreview");
  if(!empty) return;
  if(file){ img.src = URL.createObjectURL(file); empty.style.display="none"; prev.style.display="block"; }
  else { img.removeAttribute("src"); empty.style.display="block"; prev.style.display="none"; }
}
function wirePartImagePicker(){
  const drop = $("#pdrop"), input = $("#pfile"); if(!drop || drop.dataset.wired) return;
  drop.dataset.wired = "1";
  drop.onclick = e => { if(e.target.id !== "pimgRemove") input.click(); };
  drop.onkeydown = e => { if(e.key === "Enter" || e.key === " "){ e.preventDefault(); input.click(); } };
  input.onchange = () => setPendingPartImage(input.files[0]);
  ["dragover","dragenter"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.style.borderColor="#7c3aed"; drop.style.background="#f3efff"; }));
  ["dragleave","drop"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.style.borderColor="#cfc9c0"; drop.style.background="#faf8f4"; }));
  drop.addEventListener("drop", e => setPendingPartImage(e.dataTransfer.files[0]));
  const rm = $("#pimgRemove"); if(rm) rm.onclick = e => { e.stopPropagation(); input.value=""; setPendingPartImage(null); };
}
window.addPart = async e => {
  e.preventDefault();
  const name = $("#pname").value.trim(); if(!name) return;
  if(parts.some(p=>String(p.name||"").toLowerCase()===name.toLowerCase()) &&
     !await confirmDialog({ title:"Add another one?",
       message:`You already have a part called "${name}". Add another one anyway?`,
       confirmText:"Add anyway" })) return;
  const done = beginBusy(e.submitter, pendingPartImage ? "Uploading photo…" : "Adding…");
  try {
    let imageUrl = "", stored = true;
    if(pendingPartImage){
      try { const up = await uploadPartImage(pendingPartImage); imageUrl = up.url; stored = up.stored; }
      catch(err){ toast("Photo could not be processed — part saved without it.", "error"); }
    }
    const { data, error } = await sb.from("parts").insert({
      name, quantity:Math.max(0,Number($("#pqty").value)||0),
      price:Math.max(0,Number($("#pprice").value)||0),
      image_url:imageUrl, needed:$("#pneeded").value==="1"}).select().single();
    if(error) return fail(error);
    pendingPartImage = null;
    parts.unshift(data);
    toast(stored ? "Part added" : "Part added — photo saved in app (run storage SQL for cloud photos)");
    render();
  } finally { done(); }
};
window.qtyPart = async (id,d,btn) => {
  const p = parts.find(x=>x.id===id); if(!p) return;
  const q = Math.max(0, num(p.quantity)+d);
  /* disable both +/- buttons while saving so rapid taps cannot race */
  const group = btn && btn.closest(".qty") ? [...btn.closest(".qty").querySelectorAll("button")] : [];
  group.forEach(b => { b.disabled = true; });
  try {
    const { error } = await sb.from("parts").update({quantity:q}).eq("id",id);
    if(error) return fail(error);
    p.quantity=q; render();
  } finally { group.forEach(b => { b.disabled = false; }); }
};
window.gotPart = async (id, btn) => {
  const p = parts.find(x=>x.id===id); if(!p) return;
  const done = beginBusy(btn, "Moving…");
  try {
    const { error } = await sb.from("parts").update({needed:false, quantity:Math.max(1,num(p.quantity))}).eq("id",id);
    if(error) return fail(error);
    p.needed=false; p.quantity=Math.max(1,num(p.quantity)); toast("Moved to stock"); render();
  } finally { done(); }
};
window.editPart = async (id, btn) => {
  const p = parts.find(x=>x.id===id); if(!p) return;
  await editDialog({
    title: "Edit part",
    hint: p.needed ? "On your needed / wishlist" : num(p.quantity) + " in stock",
    fields: [
      { name:"name", label:"Name", value:p.name, required:true, placeholder:"ESP32, servo, LED…" },
      { name:"price", label:"Price each", value:p.price, type:"number", step:"any", inputMode:"decimal",
        required:true, help:"Price of one piece. Use 0 if it was free." },
      { name:"image_url", label:"Image link", value:(p.image_url||"").startsWith("data:") ? "" : (p.image_url||""),
        placeholder:"https://…", help:"Paste a photo link, or leave as is. Upload new photos from Add part." }
    ],
    validate: v => {
      if(!v.name.trim()) return { field:"name", message:"Enter a name for this part." };
      const price = Number(v.price);
      if(v.price.trim() === "" || !isFinite(price))
        return { field:"price", message:"Enter a price, for example 250. Use 0 if it was free." };
      if(price < 0) return { field:"price", message:"Price cannot be below 0." };
      const img = v.image_url.trim();
      if(img && !/^https?:\/\//i.test(img))
        return { field:"image_url", message:"Image link must start with https:// — or leave it empty." };
      return null;
    },
    onSave: async v => {
      const { data, error } = await sb.from("parts")
        .update({ name:v.name.trim(), price:Number(v.price), image_url: v.image_url.trim() || ((p.image_url||"").startsWith("data:") ? p.image_url : "") }).eq("id",id).select().single();
      if(error){ console.error(error); return "Could not save. " + (error.message || "Please try again."); }
      Object.assign(p,data); toast("Updated"); render(); return true;
    }
  });
};
window.delPart = async (id, btn) => {
  const p = parts.find(x=>x.id===id);
  if(!await confirmDialog({ title:"Delete this part?",
    message:(p ? `"${p.name}" will be removed from your list. ` : "") + "This cannot be undone.",
    confirmText:"Delete", danger:true })) return;
  const done = beginBusy(btn, "Deleting…");
  try {
    const { error } = await sb.from("parts").delete().eq("id",id);
    if(error) return fail(error);
    parts = parts.filter(x=>x.id!==id); toast("Deleted"); render();
  } finally { done(); }
};

/* ---------------- Projects ---------------- */
function projectCost(id){ return projectParts.filter(pp=>pp.project_id===id&&!pp.needed)
  .reduce((s,pp)=>s+num(pp.quantity)*num(pp.price),0); }
function viewProjects(){
  const options = stockParts().map(p=>`<option value="${p.id}">${esc(p.name)} (${num(p.quantity)} in stock)</option>`).join("");
  return titleRow("Ongoing Projects") + `
  <div class="card"><div class="panel-h"><h3>+ Add project</h3></div>
    <form class="form" onsubmit="addProject(event)"><div class="row">
      <label style="flex:1;min-width:200px">Project name<input type="text" id="prname" required autocomplete="off" placeholder="Otto robot, Pocket AI…"></label>
      <button class="pill" style="align-self:end">Add project</button>
    </div></form></div>
  <div class="list" style="margin-top:20px">${projects.length ? projects.map(pr=>{
    const used = projectParts.filter(pp=>pp.project_id===pr.id&&!pp.needed);
    const need = projectParts.filter(pp=>pp.project_id===pr.id&&pp.needed);
    return `<div class="card">
      <div class="panel-h"><h3>${esc(pr.name)}</h3><span class="muted">${esc(pr.status || "ongoing")} · cost ${fmt(projectCost(pr.id))}</span></div>
      <label>Progress · ${Math.min(100,Math.max(0,num(pr.progress)))}%
        <input type="range" min="0" max="100" value="${Math.min(100,Math.max(0,num(pr.progress)))}" aria-label="Progress of ${esc(pr.name)}" onchange="setProgress('${pr.id}',this.value,this)"></label>
      <div class="bar purple"><i style="--p:${Math.min(100,Math.max(0,num(pr.progress)))/100}"></i></div>
      <div class="row" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">
        <button class="small-btn" aria-label="Mark ${esc(pr.name)} ongoing" onclick="setStatus('${pr.id}','ongoing',this)">Ongoing</button>
        <button class="small-btn" aria-label="Pause ${esc(pr.name)}" onclick="setStatus('${pr.id}','paused',this)">Paused</button>
        <button class="small-btn dark" aria-label="Mark ${esc(pr.name)} done" onclick="setStatus('${pr.id}','done',this)">Done </button>
        <button class="small-btn danger" aria-label="Delete project ${esc(pr.name)}" onclick="delProject('${pr.id}',this)">Delete</button>
      </div>
      <h4 style="margin:18px 0 8px">Parts used</h4>
      ${used.length?used.map(pp=>`<div class="item" style="box-shadow:none;background:#f8f6f1">
        <div class="grow"><span class="name">${esc(pp.name)}</span> <span class="muted">× ${num(pp.quantity)} · ${fmt(num(pp.price)*num(pp.quantity))}</span></div>
        <button class="small-btn" aria-label="Return ${esc(pp.name)} to stock" onclick="returnPart('${pp.id}',this)">Return to stock</button></div>`).join("")
        :`<p class="muted">No parts used yet.</p>`}
      <form class="form" style="margin-top:12px" onsubmit="usePart(event,'${pr.id}')">
        <div class="row">
          <label style="flex:2;min-width:180px">Add part from Parts<select id="sel-${pr.id}">${options||'<option value="">No parts in stock</option>'}</select></label>
          <label style="flex:1;min-width:90px">Qty<input type="number" id="qty-${pr.id}" min="1" inputmode="numeric" autocomplete="off" value="1"></label>
          <button class="pill" style="align-self:end">Use part</button>
        </div></form>
      <h4 style="margin:18px 0 8px">Needed parts</h4>
      ${need.length?need.map(pp=>`<div class="item" style="box-shadow:none;background:#f8f6f1">
        <div class="grow"><span class="name">${esc(pp.name)}</span> <span class="muted">× ${num(pp.quantity)}</span></div>
        <button class="small-btn dark" aria-label="Mark ${esc(pp.name)} as got" onclick="gotProjectPart('${pp.id}',this)">Got it</button>
        <button class="small-btn danger" aria-label="Remove needed part ${esc(pp.name)}" onclick="delProjectPart('${pp.id}',this)">Remove</button></div>`).join("")
        :`<p class="muted">Nothing needed.</p>`}
      <form class="form" style="margin-top:12px" onsubmit="needPart(event,'${pr.id}')">
        <div class="row">
          <label style="flex:2;min-width:180px">Needed part name<input type="text" id="need-${pr.id}" required autocomplete="off" placeholder="Battery, motor…"></label>
          <label style="flex:1;min-width:90px">Qty<input type="number" id="needqty-${pr.id}" min="1" inputmode="numeric" autocomplete="off" value="1"></label>
          <button class="pill light" style="align-self:end;border:1px solid var(--line)">Add needed</button>
        </div></form>
    </div>`;}).join("") : emptyState("projects","No projects yet","Add your first project above and track its parts and progress here.")}
  </div>`;
}
window.addProject = async e => { e.preventDefault();
  const name=$("#prname").value.trim(); if(!name) return;
  const done=beginBusy(e.submitter,"Adding…");
  try {
    const {data,error}=await sb.from("projects").insert({name}).select().single();
    if(error) return fail(error); projects.unshift(data); toast("Project added"); render();
  } finally { done(); } };
window.setProgress = async (id,v,el) => { const pr=projects.find(p=>p.id===id);
  if(el) el.disabled=true;
  try {
    const {error}=await sb.from("projects").update({progress:Number(v)}).eq("id",id);
    if(error) return fail(error); pr.progress=Number(v); render();
  } finally { if(el) el.disabled=false; } };
window.setStatus = async (id,status,btn) => { const pr=projects.find(p=>p.id===id);
  const patch={status}; if(status==="done") patch.progress=100;
  const done=beginBusy(btn,"Saving…");
  try {
    const {error}=await sb.from("projects").update(patch).eq("id",id);
    if(error) return fail(error); Object.assign(pr,patch); render();
  } finally { done(); } };
window.delProject = async (id,btn) => {
  const pr=projects.find(p=>p.id===id);
  if(!await confirmDialog({ title:"Delete this project?",
    message:(pr ? `"${pr.name}" and its parts list will be removed. ` : "") + "This cannot be undone.",
    confirmText:"Delete", danger:true })) return;
  const done=beginBusy(btn,"Deleting…");
  try {
    const {error}=await sb.from("projects").delete().eq("id",id);
    if(error) return fail(error);
    projects=projects.filter(p=>p.id!==id); projectParts=projectParts.filter(pp=>pp.project_id!==id);
    toast("Deleted"); render();
  } finally { done(); } };
window.usePart = async (e,projectId) => { e.preventDefault();
  const partId=$("#sel-"+projectId).value; const qty=Math.max(1,Number($("#qty-"+projectId).value)||1);
  const part=parts.find(p=>p.id===partId); if(!part) return toast("Add parts first");
  if(num(part.quantity)<qty) return toast("Only "+num(part.quantity)+" in stock");
  const done=beginBusy(e.submitter,"Adding…");
  try {
    const {data,error}=await sb.from("project_parts").insert(
      {project_id:projectId,part_id:part.id,name:part.name,quantity:qty,price:part.price,needed:false}).select().single();
    if(error) return fail(error);
    const up=await sb.from("parts").update({quantity:num(part.quantity)-qty}).eq("id",part.id);
    if(up.error) return fail(up.error);
    part.quantity=num(part.quantity)-qty; projectParts.push(data); toast("Part added, stock updated"); render();
  } finally { done(); } };
window.returnPart = async (id,btn) => { const pp=projectParts.find(x=>x.id===id); if(!pp) return;
  const done=beginBusy(btn,"Returning…");
  try {
    const {error}=await sb.from("project_parts").delete().eq("id",id);
    if(error) return fail(error);
    const part=parts.find(p=>p.id===pp.part_id);
    if(part){ const back = num(part.quantity)+num(pp.quantity);
      const up = await sb.from("parts").update({quantity:back}).eq("id",part.id);
      if(up.error) return fail(up.error); part.quantity=back; }
    projectParts=projectParts.filter(x=>x.id!==id); toast("Returned to stock"); render();
  } finally { done(); } };
window.needPart = async (e,projectId) => { e.preventDefault();
  const name=$("#need-"+projectId).value.trim(); if(!name) return;
  const qty=Math.max(1,Number($("#needqty-"+projectId).value)||1);
  const done=beginBusy(e.submitter,"Adding…");
  try {
    const {data,error}=await sb.from("project_parts").insert(
      {project_id:projectId,name,quantity:qty,needed:true}).select().single();
    if(error) return fail(error); projectParts.push(data); render();
  } finally { done(); } };
window.gotProjectPart = async (id,btn) => { const pp=projectParts.find(x=>x.id===id); if(!pp) return;
  const done=beginBusy(btn,"Saving…");
  try {
    const {error}=await sb.from("project_parts").update({needed:false}).eq("id",id);
    if(error) return fail(error); pp.needed=false; toast("Nice, got it!"); render();
  } finally { done(); } };
window.delProjectPart = async (id,btn) => {
  const done=beginBusy(btn,"Removing…");
  try {
    const {error}=await sb.from("project_parts").delete().eq("id",id);
    if(error) return fail(error); projectParts=projectParts.filter(x=>x.id!==id); render();
  } finally { done(); } };

/* ---------------- Fitness ---------------- */
async function saveFitness(patch){
  const d=todayStr(); const cur=fitOn(d);
  const row={log_date:d,water_ml:num(cur.water_ml),exercise:!!cur.exercise,exercise_minutes:num(cur.exercise_minutes),...patch};
  const {data,error}=await sb.from("fitness_logs").upsert(row,{onConflict:"user_id,log_date"}).select().single();
  if(error){ fail(error); return false; }
  const i=fitness.findIndex(f=>f.log_date===d);
  if(i>=0) fitness[i]=data; else fitness.unshift(data);
  return true;
}
/* ---------------- Settings ---------------- */
function viewSettings(){
  const standalone = isStandaloneApp(), native = isNativeApp(), ios = isIOSDevice();
  const installHint = (standalone || native) ? ""
    : ios ? "On iPhone/iPad: tap Share, then “Add to Home Screen”."
    : deferredInstall ? ""
    : "If no install button appears, use your browser menu — “Install app” or “Add to Home Screen”.";
  return titleRow("Settings") + `
  <div class="grid2">
    <div class="card"><div class="panel-h"><h3>Profile</h3></div>
      <form class="form" onsubmit="saveSettings(event)">
        <label>Your name<input type="text" id="sname" autocomplete="name" value="${esc(profile.name||"")}" placeholder="Your name"></label>
        <label>Age<input type="number" id="sage" min="5" max="120" inputmode="numeric" autocomplete="off" value="${esc(profile.age??"")}" placeholder="Your age"></label>
        <label>Money currency symbol<input type="text" id="scur" autocomplete="off" value="${esc(profile.currency||"$")}" maxlength="4"></label>
        <label>GitHub username<input type="text" id="sgh" autocomplete="off" value="${esc(githubUsername())}" placeholder="Tanzil-Alam"></label>
        <label>Hackatime ID or API key
          <input type="password" id="shack" autocomplete="off" value="${esc(profile.hackatime_key||"")}" placeholder="Paste ID or key (stays private)">
        </label>
        <p class="muted">Your Hackatime key is stored in your own database row and is never included in backups.</p>
        <button class="pill" style="justify-content:center">Save settings</button>
      </form></div>
    <div style="display:grid;gap:18px">
      <div class="card"><div class="panel-h"><h3>Appearance</h3><span class="muted">On this device</span></div>
        <p class="muted">Glassy Green is the default. Turn on Dark for the Pure Black theme.</p>
        <div class="theme-options" role="group" aria-label="Theme">
          <button type="button" class="theme-option theme-option-glassy" data-theme-option="glassy" onclick="setTheme('glassy')" aria-pressed="true">${icon("leaf")}<span><b>Glassy Green</b><small>Deep green glass, serif headings</small></span></button>
          <button type="button" class="theme-option theme-option-black" data-theme-option="black" onclick="setTheme('black')" aria-pressed="false">${icon("moon")}<span><b>Dark — Pure Black</b><small>Black glass, white accent</small></span></button>
        </div>
        <button type="button" class="small-btn" data-theme-toggle onclick="toggleTheme()" aria-pressed="false" style="margin-top:10px">${icon("moon")} <span data-theme-label>Dark</span> toggle</button></div>
      <div class="card"><div class="panel-h"><h3>Goals</h3><span class="muted">On this device</span></div>
        <form class="form" onsubmit="saveGoals(event)">
          <label>Electronics savings goal amount
            <input type="number" id="goalSavings" min="0" step="any" inputmode="decimal" autocomplete="off"
              value="${savingsGoal() || ""}" placeholder="10000"></label>
          <label>Daily coding goal (minutes)
            <input type="number" id="goalCoding" min="0" max="1440" inputmode="numeric" autocomplete="off"
              value="${codingGoalMin() || ""}" placeholder="60"></label>
          <p class="muted">Goals are saved on this device only, not in your account. Leave a box empty to remove that goal. Progress shows in Savings and on the Hackatime map.</p>
          <button class="pill" style="justify-content:center">${icon("target")} Save goals</button>
        </form>
        <button class="small-btn" style="margin-top:12px" onclick="resetOnboarding()">Show setup checklist again</button></div>
      <div class="card"><div class="panel-h"><h3>Database</h3></div>
        <p class="ok">Connected to Supabase</p>
        <p class="muted" style="margin-top:10px">Signed in as ${esc((user && user.email) || "")}. Your data syncs between the website and the Android app.</p></div>
      <div class="card"><div class="panel-h"><h3>Backup</h3></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="pill" onclick="exportBackup()">Download backup</button>
          <label class="pill light" style="border:1px solid var(--line);cursor:pointer">Import backup
            <input type="file" accept="application/json" hidden onchange="importBackup(event)"></label>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
          <button class="pill light export-btn" onclick="exportBankCsv()">${icon("download")} Savings CSV</button>
          <button class="pill light export-btn" onclick="exportPartsCsv()">${icon("download")} Parts CSV</button>
        </div>
        <p class="muted" style="margin-top:10px">Backup includes electronics savings, parts, projects and fitness time. It never includes keys. CSV files open in Excel or Sheets.</p></div>
      <div class="card"><div class="panel-h"><h3>App</h3></div>
        <p class="ok" id="installState" ${standalone ? "" : "hidden"}> Installed — you're using the app version.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;${standalone ? "margin-top:12px" : ""}">
          ${standalone || native ? "" : `<button class="pill" id="installAppBtn" onclick="installApp(this)" ${deferredInstall ? "" : "hidden"}>Install app</button>`}
          <button class="pill light" style="border:1px solid var(--line)" onclick="shareApp()">Share app</button>
        </div>
        <p class="muted" id="installHint" style="margin-top:10px" ${installHint ? "" : "hidden"}>${installHint}</p>
        <p class="muted" style="margin-top:10px">devhub.seyam.me — share the link; your data stays private to your account.</p></div>
      <div class="card"><div class="panel-h"><h3>Keyboard shortcuts</h3></div>
        <ul class="shortcut-list">
          ${SECTIONS.map(([id,label],i)=>`<li><kbd>${i+1}</kbd><span>${label}</span></li>`).join("")}
          <li><span class="kbd-pair"><kbd>Ctrl</kbd><kbd>K</kbd></span><span>Command palette</span></li>
          <li><kbd>?</kbd><span>Shortcuts guide</span></li>
        </ul>
        <p class="muted" style="margin-top:10px">Press a number key to switch sections, Ctrl+K (Cmd+K on Mac) to search everything. Shortcuts pause while you are typing.</p>
        <button class="pill light" style="border:1px solid var(--line);margin-top:12px" onclick="openShortcuts()">${icon("keyboard")} Open shortcuts guide</button></div>
      <div class="card"><div class="panel-h"><h3>Account</h3></div>
        <button class="pill light" style="border:1px solid var(--line)" onclick="signOut(this)">Sign out</button>
        <p class="muted" style="margin-top:12px"><b>Delete your account:</b> first download a backup above if you want to keep a copy. Then contact the operator via <a href="https://seyam.me" target="_blank" rel="noopener">seyam.me</a> <b>from your account email address</b> and ask for account deletion. Your account, profile, electronics savings, parts, projects and fitness data will be deleted, and you will be signed out everywhere. Goals and checklist state saved on this device can be removed any time by clearing site data in your browser. Deleting single entries works right here in the app.</p></div>
      <div class="card"><div class="panel-h"><h3>About</h3><span class="muted">Version ${APP_VERSION}</span></div>
        <p class="muted">My Developer Hub ${APP_VERSION} · Dashboard, Savings, Parts, Ongoing Projects, Settings.</p>
        <p class="muted" style="margin-top:8px"><b>What&rsquo;s new in 2.0:</b> dashboard hero summary, Ctrl+K command palette, getting-started checklist, savings and coding goals, CSV export for savings and parts, and a keyboard shortcuts guide (press ?).</p>
        <p class="muted" style="margin-top:8px">Your data is yours: export a full backup or CSV files any time from the Backup card above — keys are never included.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
          <a class="pill light" style="border:1px solid var(--line);text-decoration:none" href="https://seyam.me" target="_blank" rel="noopener">${icon("external")} Feedback / contact</a>
          <a class="pill light" style="border:1px solid var(--line);text-decoration:none" href="privacy.html">Privacy Policy</a>
          <a class="pill light" style="border:1px solid var(--line);text-decoration:none" href="terms.html">Terms &amp; Conditions</a>
        </div>
        <p class="muted" style="margin-top:10px">Made by Tanzil Alam Siam · <a href="https://devhub.seyam.me" target="_blank" rel="noopener">devhub.seyam.me</a></p></div>
    </div>
  </div>`;
}
window.saveSettings = async e => { e.preventDefault();
  const ageVal = $("#sage").value.trim();
  if(ageVal && (!Number.isInteger(Number(ageVal)) || Number(ageVal) < 5 || Number(ageVal) > 120))
    return toast("Age must be between 5 and 120.");
  const patch={name:$("#sname").value.trim(),age:ageVal?Number(ageVal):null,currency:$("#scur").value.trim()||"$",hackatime_key:$("#shack").value.trim()};
  const done=beginBusy(e.submitter,"Saving…");
  try {
    let {error}=await sb.from("profiles").update(patch).eq("id",user.id);
    if(error){ const noAge={...patch}; delete noAge.age;
      ({error}=await sb.from("profiles").update(noAge).eq("id",user.id)); }
    if(error) return fail(error); Object.assign(profile,patch);
    const ghName = $("#sgh").value.trim().replace(/^@/, "");
    try { localStorage.setItem("devhub-github", ghName); } catch(e){}
    try { await sb.auth.updateUser({ data:{ github: ghName } }); } catch(e){}
    toast("Settings saved");
    hacka=null; gh=null; loadGitHub(true); if(profile.hackatime_key) loadHackatime(null, true); render();
  } finally { done(); } };
window.signOut = async btn => {
  const done=beginBusy(btn,"Signing out…");
  try { await sb.auth.signOut(); } finally { done(); }
  closePalette(false); closeShortcuts(false);
  bank=[]; parts=[]; projects=[]; projectParts=[]; fitness=[];
  gh=null; hacka=null; bankQuery=""; partsQuery=""; drawerOpen=false; section="dashboard";
  profile={ name:"", age:null, hackatime_key:"", currency:"$", water_goal_ml:2000 }; };
window.exportBackup = () => {
  const data={version:1,exported_at:new Date().toISOString(),
    profile:{name:profile.name,currency:profile.currency,water_goal_ml:profile.water_goal_ml},
    bank,parts,projects,project_parts:projectParts,fitness};
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));
  a.download="developer-hub-backup.json"; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
window.importBackup = async e => {
  const file=e.target.files[0]; if(!file) return;
  try{
    const d=JSON.parse(await file.text());
    if(!await confirmDialog({ title:"Import this backup?",
      message:"It adds rows to your current data. Nothing you have now is deleted.",
      confirmText:"Import" })){ e.target.value=""; return; }
    const strip=rows=>(Array.isArray(rows)?rows:[]).map(({id,user_id,created_at,...r})=>r);
    const run=async q=>{ const {error}=await q; if(error) throw error; };
    if(d.bank?.length) await run(sb.from("bank_transactions").insert(strip(d.bank)));
    if(d.parts?.length) await run(sb.from("parts").insert(strip(d.parts)));
    if(d.projects?.length){
      const {data:made,error}=await sb.from("projects").insert(strip(d.projects)).select();
      if(error) throw error;
      const idMap={}; (d.projects||[]).forEach((old,i)=>{ if(made && made[i]) idMap[old.id]=made[i].id; });
      const pp=(Array.isArray(d.project_parts)?d.project_parts:[])
        .filter(r=>idMap[r.project_id])
        .map(({id,user_id,created_at,part_id,...r})=>({...r,project_id:idMap[r.project_id],part_id:null}));
      if(pp.length) await run(sb.from("project_parts").insert(pp));
    }
    if(d.fitness?.length) await run(sb.from("fitness_logs").upsert(strip(d.fitness),{onConflict:"user_id,log_date"}));
    toast("Backup imported"); loadAll();
  }catch(err){ fail(err); } finally { e.target.value=""; } };

boot();
