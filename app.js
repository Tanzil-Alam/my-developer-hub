"use strict";
/* My Developer Hub — vanilla JS + Supabase */
const $ = (s, el) => (el || document).querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const cfg = window.APP_CONFIG || {};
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
  if(hourly > 0) el.textContent = `✉ Email limit reached — next email in ${mmss(hourly)}`;
  else if(cooldown > 0) el.textContent = `✉ Next email in ${mmss(cooldown)}`;
  else el.textContent = `✉ Email ready`;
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

let user = null, section = "dashboard", drawerOpen = false;
let profile = { name:"", age:null, hackatime_key:"", currency:"$", water_goal_ml:2000 };
let authTab = requestedTab === "signup" ? "signup" : "signin", lastSection = null, navThumbPos = null;
let bank = [], parts = [], projects = [], projectParts = [], fitness = [], scores = {};
let hacka = null; // {todaySec, days:[{date,sec}]}
let bankQuery = "", partsQuery = "", game = null;

const SECTIONS = [["dashboard","Dashboard"],["bank","Bank"],["parts","Parts"],
  ["projects","Ongoing Projects"],["fitness","Fitness"],["games","Games"],["settings","Settings"]];
const todayStr = () => { const d=new Date(); return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0"); };
const fmt = n => (profile.currency || "$") + Number(n||0).toLocaleString(undefined,{maximumFractionDigits:2});
const TOAST_ICONS = {
  success:'<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  info:'<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 11v6" stroke="#fff" stroke-width="3" stroke-linecap="round"/><circle cx="12" cy="7.5" r="1.8" fill="#fff"/></svg>',
  error:'<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 6v8" stroke="#fff" stroke-width="3" stroke-linecap="round"/><circle cx="12" cy="17.5" r="1.8" fill="#fff"/></svg>'
};
const toast = (m, type) => {
  const t = $("#toast"); if(!t) return;
  /* validation-style messages read as info, everything else as success */
  const kind = type || (/^(enter|only|add parts first|age must|please)/i.test(m) ? "info" : "success");
  t.dataset.type = kind;
  t.innerHTML = `<span class="toast-ic">${TOAST_ICONS[kind] || TOAST_ICONS.info}</span><span>${esc(m)}</span>`;
  t.classList.remove("show"); void t.offsetWidth; t.classList.add("show");
  clearTimeout(t._h); t._h = setTimeout(()=>t.classList.remove("show"), 3000);
};
addEventListener("offline", () => toast("You are offline. Changes may not save until you reconnect.", "info"));
addEventListener("online", () => toast("Back online", "success"));
const balance = () => bank.reduce((s,t)=>s+Number(t.amount),0);
const stockParts = () => parts.filter(p=>!p.needed);
const partsValue = () => stockParts().reduce((s,p)=>s+p.quantity*Number(p.price),0);
const fitOn = d => fitness.find(f=>f.log_date===d) || {water_ml:0,exercise:false,exercise_minutes:0};
const dateLabel = d => new Date(d+"T12:00:00").toLocaleDateString(undefined,{weekday:"short",day:"numeric",month:"short"});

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
  if(state){ state.hidden = false; state.textContent = "✓ Installed — you're using the app version."; }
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
      text:"Dashboard, bank, parts, projects, fitness and mind games in one simple app.", url }); return; }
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
  games:'<rect x="3" y="8" width="18" height="9" rx="4.5"/><path d="M8 11v3M6.5 12.5h3"/><circle cx="15.8" cy="11.3" r="1" fill="currentColor" stroke="none"/><circle cx="18" cy="13.8" r="1" fill="currentColor" stroke="none"/>',
  search:'<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>'
};
function emptyState(kind, title, text){
  return `<div class="empty empty-state">
    <span class="empty-ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${EMPTY_ICONS[kind] || EMPTY_ICONS.search}</svg></span>
    <strong>${esc(title)}</strong><span>${esc(text)}</span></div>`;
}

/* ---------------- animations ---------------- */
const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
let lastGame = undefined;
const countState = {};   // key -> last shown value (count-up start point)
const animSigState = {}; // key -> last chart signature (draw-in only on change)
/* ripple on pill / round / nav / card buttons (transform+opacity only) */
document.addEventListener("pointerdown", e => {
  if(reducedMotion() || (e.pointerType === "mouse" && e.button !== 0)) return;
  const el = e.target.closest(".pill,.small-btn,.round,.qty button,.burger,.auth-btn,.google-btn,.nav button,.drawer-panel button,.game-card,.info,#consentBtn");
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
  /* staggered card entrance (section switch / game open only) */
  if(switched && !reducedMotion()){
    const sel = ".title-row,.card,.info,.hero-dark,.strip,.item,.game-card,.empty,.panel-h,.section-h";
    const els = [...document.querySelectorAll("#app " + sel.split(",").join(",#app "))]
      .filter(el => !el.parentElement.closest(sel)); // skip nested (e.g. items inside a project card)
    els.forEach((el,i)=>{ el.style.setProperty("--i", Math.min(i,11)); el.classList.add("stagger-in"); });
  }
  /* chart draw-in: on section switch, or when the data actually changed
     (so typing in Bank search does not redraw the line every keystroke) */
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
    ${authCloud(signup ? "Join the Hub!" : "Welcome Back!", "Your dashboard, money bank, parts, projects, fitness and mind games — one simple hub, synced on web and phone.")}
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
    if(left > 0){ btn.disabled = true; btn.textContent = `✉ Resend email in ${left}s`; }
    else { btn.disabled = false; btn.textContent = "✉ Resend confirmation email";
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
    const [p,b,pa,pr,pp,f,g] = await Promise.all([
      sb.from("profiles").select("*").eq("id",user.id).maybeSingle(),
      sb.from("bank_transactions").select("*").order("txn_date",{ascending:false}).order("created_at",{ascending:false}),
      sb.from("parts").select("*").order("created_at",{ascending:false}),
      sb.from("projects").select("*").order("created_at",{ascending:false}),
      sb.from("project_parts").select("*").order("created_at",{ascending:true}),
      sb.from("fitness_logs").select("*").order("log_date",{ascending:false}),
      sb.from("game_scores").select("*")
    ]);
    for(const r of [p,b,pa,pr,pp,f,g]) if(r.error) throw r.error;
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
    scores={}; g.data.forEach(s=>scores[s.game]=Number(s.best));
    render();
    if(profile.hackatime_key) loadHackatime();
  }catch(e){ fail(e); $("#app").innerHTML=`<div class="center" id="main" tabindex="-1"><div class="auth-card">
    <h1>Could not load</h1><p class="muted">Check that you ran <code>supabase/schema.sql</code> in your Supabase project, then reload.</p>
    <p class="err" style="margin-top:14px">${esc(e.message||e)}</p></div></div>`; }
}
async function loadHackatime(btn){
  const key = (profile.hackatime_key||"").trim(); if(!key) return;
  const done = beginBusy(btn, btn && btn.classList.contains("round") ? "" : "Loading…");
  try{
    const isKey = key.length > 20;
    const url = isKey
      ? "https://hackatime.hackclub.com/api/v1/users/current/stats?features=days"
      : "https://hackatime.hackclub.com/api/v1/users/"+encodeURIComponent(key)+"/stats?features=days";
    const r = await fetch(url, isKey ? {headers:{Authorization:"Bearer "+key}} : {});
    if(!r.ok) throw new Error("Hackatime " + r.status);
    const j = await r.json(); const d = j.data || j;
    const days = (d.days || []).slice(-7).map(x=>({date:x.date, sec:x.total_seconds||0}));
    hacka = { todaySec: d.total_seconds_today ?? (days.length?days[days.length-1].sec:0), days };
  }catch(e){ hacka = { error:true, days:[] }; }
  done();
  if(section==="dashboard") render();
}
const hrs = sec => { const h=sec/3600; return h>=1 ? h.toFixed(1)+"h" : Math.round(sec/60)+"m"; };

/* ---------------- shell ---------------- */
function render(){
  const navBtns = SECTIONS.map(([id,label],i) =>
    `<button class="${section===id?"active":""}" data-nav="${id}" onclick="go('${id}')"
      title="${label} (press ${i+1})" aria-keyshortcuts="${i+1}"${section===id?' aria-current="page"':""}>${label}</button>`).join("");
  const nav = `<span class="nav-thumb" aria-hidden="true" ${navThumbPos?
    `style="width:${navThumbPos.width}px;transform:translateX(${navThumbPos.left}px);opacity:1"`:""}></span>` + navBtns;
  const drawerNav = navBtns;
  const switched = section !== lastSection || (section === "games" && game !== lastGame);
  const sectionLabel = (SECTIONS.find(([id]) => id === section) || [])[1] || "Dashboard";
  document.title = section === "dashboard" ? "My Developer Hub" : sectionLabel + " · My Developer Hub";
  const body = {dashboard:viewDashboard,bank:viewBank,parts:viewParts,projects:viewProjects,
    fitness:viewFitness,games:viewGames,settings:viewSettings}[section]();
  $("#app").innerHTML = `
    <div class="drawer ${drawerOpen?"open":""}" onclick="if(event.target===this)toggleDrawer(false)">
      <div class="drawer-panel" role="dialog" aria-modal="true" aria-label="Menu"><div class="logo" style="margin-bottom:14px"><i></i> My Developer Hub</div>${drawerNav}</div>
    </div>
    <div class="wrap">
      <header class="topbar">
        <button class="burger" aria-label="Open menu" aria-haspopup="dialog" aria-expanded="${drawerOpen}" onclick="toggleDrawer(true)">☰</button>
        <div class="logo"><i></i> My Developer Hub</div>
        <nav class="nav" aria-label="Primary">${nav}</nav>
      </header>
      <main id="main" tabindex="-1" class="${switched?"section-anim":""}">${body}</main>
    </div>`;
  lastSection = section; lastGame = game;
  positionNavThumb(); initTilt(); initAnimations(switched); wirePartImagePicker();
  const mount = {snake:mountSnake,memory:mountMemory}[game];
  if(section==="games" && mount) mount();
}
window.go = id => { section=id; drawerOpen=false; if(id!=="games") stopSnake(); render();
  window.scrollTo({ top:0, behavior: reducedMotion() ? "auto" : "smooth" }); };
/* keyboard shortcuts: 1-7 switch sections (see Settings for the hint) */
document.addEventListener("keydown", e => {
  if(!user || recoveryMode || e.metaKey || e.ctrlKey || e.altKey) return;
  const i = ["1","2","3","4","5","6","7"].indexOf(e.key);
  if(i < 0) return;
  const t = e.target;
  if(t && (t.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(t.tagName))) return;
  const confirmEl = $("#confirmOverlay");
  if(confirmEl && !confirmEl.hidden) return; // confirm dialog is open
  const editEl = $("#editOverlay");
  if(editEl && !editEl.hidden) return; // edit dialog is open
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
  document.querySelectorAll(".card,.info,.hero-dark,.item,.game-card,.auth-card,.auth-shell,.strip").forEach(el => {
    if(el._tilt) return; el._tilt = true; el.classList.add("tilt");
    const max = el.classList.contains("auth-card") || el.classList.contains("auth-shell") ? 2.2 : 5.5;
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
/* edge swipe (touch) moves between sections; games keep their own swipes */
(function(){
  let sx=null, sy=null;
  addEventListener("touchstart", e => {
    if(!user || recoveryMode || section==="games" || drawerOpen){ sx=null; return; }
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
  const max = Math.max(...days.map(d=>d.value), 1);
  return `<div class="chart" data-anim="${esc(key||"chart")}" data-sig="${days.map(d=>d.value).join(",")}">${days.map((d,i)=>`
    <button class="col" aria-label="${esc(d.tip)}"><span class="tip" aria-hidden="true">${esc(d.tip)}</span>
    <span class="b ${d.value?"":"empty"}" style="--i:${i};height:${Math.max(3,Math.round(d.value/max*100))}%"></span></button>`).join("")}</div>
    <div class="chart-x">${days.map(d=>`<span>${esc(d.label)}</span>`).join("")}</div>`;
}
function infoCard(icon,label,val,pct,goTo,count){
  const c = count ? ` data-count="${count.v}" data-count-key="${count.key}" data-count-format="${count.format||"int"}"${count.suffix?` data-count-suffix="${esc(count.suffix)}"`:""}` : "";
  return `<button class="info" onclick="go('${goTo}')" aria-label="${esc(label)}: ${esc(val)}. Open section">
    <span class="top"><span class="chip" aria-hidden="true">${icon}</span>${label}<span class="dots" aria-hidden="true">•••</span></span>
    <span class="val"${c}>${val}</span>
    <span class="bar"><i style="--p:${Math.min(100,Math.max(0,pct||0))/100}"></i></span></button>`;
}
function last7(){ const out=[]; for(let i=6;i>=0;i--){ const d=new Date(); d.setDate(d.getDate()-i);
  out.push(d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0")); } return out; }
function streak(){ let s=0; const d=new Date();
  if(!fitOn(todayStr()).exercise) d.setDate(d.getDate()-1);
  while(true){ const k=d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
    if(fitOn(k).exercise){ s++; d.setDate(d.getDate()-1); } else break; } return s; }

/* ---------------- Dashboard ---------------- */
function viewDashboard(){
  const t = fitOn(todayStr());
  const waterPct = Math.round(t.water_ml/(profile.water_goal_ml||2000)*100);
  const ongoing = projects.filter(p=>p.status!=="done");
  const avgProgress = ongoing.length ? Math.round(ongoing.reduce((s,p)=>s+p.progress,0)/ongoing.length) : 0;
  let chart;
  if(!profile.hackatime_key){
    chart = `<div class="big">—</div><p class="muted" style="margin-top:10px">Add your Hackatime ID or key in <b>Settings</b> to see your coding time here.</p>
      <button class="pill" style="margin-top:16px" onclick="go('settings')">Open Settings</button>`;
  } else if(!hacka){
    chart = `<div class="skel" style="height:52px;width:min(240px,70%)"></div>
      <div class="skel" style="height:150px;margin-top:18px"></div>
      <p class="muted" style="margin-top:12px">Loading Hackatime…</p>`;
  } else if(hacka.error || !hacka.days.length){
    chart = `<div class="big">—</div><p class="muted" style="margin-top:10px">Could not load Hackatime. Check your ID/key in Settings.</p>
      <button class="pill" style="margin-top:16px" onclick="loadHackatime(this)">Try again</button>`;
  } else {
    chart = `<div class="big">${hrs(hacka.todaySec)} <small>coded today</small></div>` +
      barChart(hacka.days.map(d=>({label:new Date(d.date+"T12:00:00").toLocaleDateString(undefined,{weekday:"narrow"}),
        value:d.sec, tip:relDateLabel(d.date)+" · "+hrs(d.sec)})), "hacka-chart");
  }
  return titleRow(greeting(),
      profile.hackatime_key ? `<button class="round purple" title="Refresh Hackatime" aria-label="Refresh Hackatime" onclick="loadHackatime(this)">↻</button>` : "") + `
  <div class="grid2">
    <div>
      <div class="panel-h"><h3>Coding · Hackatime</h3><span class="muted">Last 7 days</span></div>
      <div class="card sage">${chart}</div>
      <div class="strip">
        <div><div class="muted">💧 Water today</div><div class="n" data-count="${waterPct}" data-count-key="dash-water-pct" data-count-format="pct">${waterPct}%</div>
          <div class="bar purple"><i style="--p:${Math.min(100,waterPct)/100}"></i></div></div>
        <div><div class="muted">🏃 Exercise</div><div class="n">${t.exercise?"Done":"Not yet"}</div>
          <div class="muted">${t.exercise_minutes} minutes today</div></div>
        <div><div class="muted">🔥 Streak</div><div class="n" data-count="${streak()}" data-count-key="dash-streak" data-count-suffix=" days">${streak()} days</div>
          <div class="muted">exercise streak</div></div>
      </div>
    </div>
    <div>
      <div class="panel-h"><h3>Overview</h3><span class="muted">${SECTIONS.length-1} sections</span></div>
      <div class="info-grid">
        <button class="hero-dark" onclick="go('bank')" style="grid-row:span 2" aria-label="Balance ${esc(fmt(balance()))}. Open Bank">
          <span class="top"><span class="chip" aria-hidden="true">🏦</span>Balance</span>
          <span class="val" data-count="${balance()}" data-count-key="dash-balance" data-count-format="money">${fmt(balance())}</span></button>
        ${infoCard("🧩","Parts",stockParts().reduce((s,p)=>s+p.quantity,0)+" pcs",Math.min(100,stockParts().length*10),"parts",{v:stockParts().reduce((s,p)=>s+p.quantity,0),key:"dash-parts",suffix:" pcs"})}
        ${infoCard("🛠️","Projects",ongoing.length+" ongoing",avgProgress,"projects",{v:ongoing.length,key:"dash-projects",suffix:" ongoing"})}
        ${infoCard("💧","Water",t.water_ml+" ml",waterPct,"fitness",{v:t.water_ml,key:"dash-water-ml",suffix:" ml"})}
        ${infoCard("🎮","Games",Object.keys(scores).length+" best scores",Object.keys(scores).length*16,"games",{v:Object.keys(scores).length,key:"dash-games",suffix:" best scores"})}
      </div>
      <p class="muted" style="margin-top:14px">Parts value ${fmt(partsValue())} · ${parts.filter(p=>p.needed).length} needed · ${stockParts().filter(p=>p.quantity===0).length} out of stock</p>
    </div>
  </div>`;
}

/* ---------------- Bank ---------------- */
function viewBank(){
  const bal = balance();
  const q = bankQuery.toLowerCase();
  const rows = bank.filter(t=>!q || (t.note||"").toLowerCase().includes(q));
  // running balance chart (oldest -> newest, last 30)
  const asc = [...bank].reverse(); let run=0;
  const pts = asc.map(t=>{ run+=Number(t.amount); return {date:t.txn_date, v:run}; }).slice(-30);
  let chart = `<p class="muted">Add your first deposit to see the balance chart.</p>`;
  if(pts.length){
    const min=Math.min(...pts.map(p=>p.v),0), max=Math.max(...pts.map(p=>p.v),1);
    const W=640,H=180,P=14;
    const xy = pts.map((p,i)=>[P+i*(W-2*P)/Math.max(1,pts.length-1), H-P-((p.v-min)/(max-min||1))*(H-2*P)]);
    chart = `<svg class="bank-chart" data-anim="bank-chart" data-sig="${pts.map(p=>p.v).join(",")}" viewBox="0 0 ${W} ${H}" style="width:100%;height:auto" role="img" aria-label="Balance chart">
      <polygon class="bank-area" fill="#8b5cf6" points="${xy.map(p=>p.join(",")).join(" ")} ${xy[xy.length-1][0]},${H} ${xy[0][0]},${H}"/>
      <polyline class="bank-line" pathLength="1" fill="none" stroke="#111" stroke-width="3" stroke-linejoin="round" stroke-linecap="round" points="${xy.map(p=>p.join(",")).join(" ")}"/>
      ${xy.map((p,i)=>`<circle class="bank-dot" style="--i:${i}" cx="${p[0]}" cy="${p[1]}" r="4" fill="#8b5cf6"><title>${esc(relDateLabel(pts[i].date))} · ${esc(fmt(pts[i].v))}</title></circle>`).join("")}
    </svg><div style="display:flex;justify-content:space-between" class="muted"><span>Low ${fmt(min)}</span><span>High ${fmt(max)}</span></div>`;
  }
  return titleRow("Bank") + `
  <div class="grid2">
    <div>
      <button class="hero-dark" style="min-height:190px;width:100%" onclick="document.getElementById('amt').focus()" aria-label="Total balance ${esc(fmt(bal))}. Add money">
        <span class="top"><span class="chip" aria-hidden="true">🏦</span>Total balance</span><span class="val" data-count="${bal}" data-count-key="bank-balance" data-count-format="money">${fmt(bal)}</span></button>
      <div class="card sage" style="margin-top:18px"><div class="panel-h"><h3>Balance chart</h3></div>${chart}</div>
    </div>
    <div class="card">
      <div class="panel-h"><h3>Add money</h3></div>
      <form class="form" id="bankForm" onsubmit="addTxn(event)">
        <label>Amount<input type="number" id="amt" step="any" min="0" required inputmode="decimal" autocomplete="off" placeholder="500"></label>
        <label>Note<input type="text" id="note" autocomplete="off" placeholder="Pocket money, part, food…"></label>
        <label>Date<input type="date" id="bdate" autocomplete="off" value="${todayStr()}"></label>
        <div class="row">
          <button class="pill" type="submit" data-dir="1" style="flex:1;justify-content:center">＋ Deposit in</button>
          <button class="pill light" type="submit" data-dir="-1" style="flex:1;justify-content:center;border:1px solid var(--line)">－ Money out</button>
        </div>
      </form>
    </div>
  </div>
  <h2 class="section-h">Transactions</h2>
  <input type="search" class="search" aria-label="Search transactions" autocomplete="off" placeholder="Search transactions…" value="${esc(bankQuery)}"
    oninput="bankQuery=this.value;render();const s=document.querySelector('.search');s.focus();s.setSelectionRange(s.value.length,s.value.length)">
  <div class="list">${rows.length ? rows.map(t=>`
    <div class="item"><span class="chip" aria-hidden="true">${Number(t.amount)>=0?"⬇️":"⬆️"}</span>
      <div class="grow"><div class="name">${esc(t.note||(Number(t.amount)>=0?"Deposit":"Money out"))}</div>
      <div class="muted">${relDateLabel(t.txn_date)}</div></div>
      <b style="color:${Number(t.amount)>=0?"var(--green)":"var(--red)"}">${Number(t.amount)>=0?"+":"−"}${fmt(Math.abs(t.amount))}</b>
      <button class="small-btn" aria-label="Edit transaction ${esc(t.note||dateLabel(t.txn_date))}" onclick="editTxn('${t.id}',this)">Edit</button>
      <button class="small-btn danger" aria-label="Delete transaction ${esc(t.note||dateLabel(t.txn_date))}" onclick="delTxn('${t.id}',this)">Delete</button>
    </div>`).join("") : (bank.length
      ? emptyState("search","No matches","No transaction matches your search. Try another word.")
      : emptyState("bank","No transactions yet","Add your first deposit above and your balance chart will appear here."))}
  </div>`;
}
window.addTxn = async e => {
  e.preventDefault();
  const dir = Number(e.submitter?.dataset.dir || 1);
  const amt = Math.abs(Number($("#amt").value));
  if(!amt) return toast("Enter an amount");
  const done = beginBusy(e.submitter, dir > 0 ? "Depositing…" : "Saving…");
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
    title: "Edit transaction",
    hint: dateLabel(t.txn_date) + " · " + (Number(t.amount)>=0 ? "+" : "−") + fmt(Math.abs(t.amount)),
    fields: [
      { name:"note", label:"Note", value:t.note||"", placeholder:"Pocket money, part, food…" },
      { name:"amount", label:"Amount", value:t.amount, type:"number", step:"any", inputMode:"decimal",
        required:true, help:"Use a minus sign for money out, for example -200." }
    ],
    validate: v => {
      const amount = Number(v.amount);
      if(v.amount.trim() === "" || !isFinite(amount))
        return { field:"amount", message:"Enter a valid amount, for example 500, or -200 for money out." };
      if(amount === 0)
        return { field:"amount", message:"Amount cannot be 0. Enter how much money moved." };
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
  if(!await confirmDialog({ title:"Delete this transaction?",
    message:(t ? `${t.note || (Number(t.amount)>=0?"Deposit":"Money out")} · ${fmt(Math.abs(t.amount))} · ${dateLabel(t.txn_date)}. ` : "") +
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
    ${p.image_url?`<img src="${esc(p.image_url)}" alt="${esc(p.name)}" loading="lazy" decoding="async" onerror="this.remove()">`:`<span class="chip" aria-hidden="true">🧩</span>`}
    <div class="grow"><div class="name">${esc(p.name)}</div>
    <div class="muted">${fmt(p.price)} each · total ${fmt(p.price*p.quantity)}${!p.needed&&p.quantity===0?' · <b style="color:var(--red)">Out of stock</b>':""}</div></div>
    ${p.needed
      ? `<button class="small-btn dark" aria-label="Move ${esc(p.name)} to stock" onclick="gotPart('${p.id}',this)">Got it → stock</button>`
      : `<div class="qty"><button aria-label="Decrease quantity of ${esc(p.name)}" onclick="qtyPart('${p.id}',-1,this)">−</button>
         <b style="min-width:28px;text-align:center" aria-label="Quantity ${p.quantity}">${p.quantity}</b>
         <button aria-label="Increase quantity of ${esc(p.name)}" onclick="qtyPart('${p.id}',1,this)">＋</button></div>`}
    <button class="small-btn" aria-label="Edit part ${esc(p.name)}" onclick="editPart('${p.id}',this)">Edit</button>
    <button class="small-btn danger" aria-label="Delete part ${esc(p.name)}" onclick="delPart('${p.id}',this)">Delete</button>
  </div>`;
}
function viewParts(){
  const q = partsQuery.toLowerCase();
  const match = p => !q || p.name.toLowerCase().includes(q);
  const stock = stockParts().filter(match), needed = parts.filter(p=>p.needed).filter(match);
  return titleRow("Parts", `<span class="pill light">${stockParts().reduce((s,p)=>s+p.quantity,0)} pcs · ${fmt(partsValue())}</span>`) + `
  <div class="card">
    <div class="panel-h"><h3>＋ Add part</h3></div>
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
            <div id="pdropEmpty" style="font-size:14px">📷 <b>Tap to upload photo</b> <small style="color:#8a857d">or drag &amp; drop</small></div>
            <div id="pdropPreview" style="display:none;position:relative">
              <img id="pimgPreview" alt="Part photo preview" style="max-height:90px;max-width:100%;border-radius:12px;object-fit:contain">
              <button type="button" id="pimgRemove" aria-label="Remove photo"
                style="position:absolute;top:6px;right:6px;width:32px;height:32px;border:0;border-radius:50%;background:#111;color:#fff;font-size:16px;cursor:pointer">✕</button>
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
  if(parts.some(p=>p.name.toLowerCase()===name.toLowerCase()) &&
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
  const q = Math.max(0, p.quantity+d);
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
    const { error } = await sb.from("parts").update({needed:false, quantity:Math.max(1,p.quantity)}).eq("id",id);
    if(error) return fail(error);
    p.needed=false; p.quantity=Math.max(1,p.quantity); toast("Moved to stock"); render();
  } finally { done(); }
};
window.editPart = async (id, btn) => {
  const p = parts.find(x=>x.id===id); if(!p) return;
  await editDialog({
    title: "Edit part",
    hint: p.needed ? "On your needed / wishlist" : p.quantity + " in stock",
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
  .reduce((s,pp)=>s+pp.quantity*Number(pp.price),0); }
function viewProjects(){
  const options = stockParts().map(p=>`<option value="${p.id}">${esc(p.name)} (${p.quantity} in stock)</option>`).join("");
  return titleRow("Ongoing Projects") + `
  <div class="card"><div class="panel-h"><h3>＋ Add project</h3></div>
    <form class="form" onsubmit="addProject(event)"><div class="row">
      <label style="flex:1;min-width:200px">Project name<input type="text" id="prname" required autocomplete="off" placeholder="Otto robot, Pocket AI…"></label>
      <button class="pill" style="align-self:end">Add project</button>
    </div></form></div>
  <div class="list" style="margin-top:20px">${projects.length ? projects.map(pr=>{
    const used = projectParts.filter(pp=>pp.project_id===pr.id&&!pp.needed);
    const need = projectParts.filter(pp=>pp.project_id===pr.id&&pp.needed);
    return `<div class="card">
      <div class="panel-h"><h3>${esc(pr.name)}</h3><span class="muted">${esc(pr.status)} · cost ${fmt(projectCost(pr.id))}</span></div>
      <label>Progress · ${pr.progress}%
        <input type="range" min="0" max="100" value="${pr.progress}" aria-label="Progress of ${esc(pr.name)}" onchange="setProgress('${pr.id}',this.value,this)"></label>
      <div class="bar purple"><i style="--p:${Math.min(100,Math.max(0,pr.progress))/100}"></i></div>
      <div class="row" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">
        <button class="small-btn" aria-label="Mark ${esc(pr.name)} ongoing" onclick="setStatus('${pr.id}','ongoing',this)">Ongoing</button>
        <button class="small-btn" aria-label="Pause ${esc(pr.name)}" onclick="setStatus('${pr.id}','paused',this)">Paused</button>
        <button class="small-btn dark" aria-label="Mark ${esc(pr.name)} done" onclick="setStatus('${pr.id}','done',this)">Done ✓</button>
        <button class="small-btn danger" aria-label="Delete project ${esc(pr.name)}" onclick="delProject('${pr.id}',this)">Delete</button>
      </div>
      <h4 style="margin:18px 0 8px">Parts used</h4>
      ${used.length?used.map(pp=>`<div class="item" style="box-shadow:none;background:#f8f6f1">
        <div class="grow"><span class="name">${esc(pp.name)}</span> <span class="muted">× ${pp.quantity} · ${fmt(pp.price*pp.quantity)}</span></div>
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
        <div class="grow"><span class="name">${esc(pp.name)}</span> <span class="muted">× ${pp.quantity}</span></div>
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
  if(part.quantity<qty) return toast("Only "+part.quantity+" in stock");
  const done=beginBusy(e.submitter,"Adding…");
  try {
    const {data,error}=await sb.from("project_parts").insert(
      {project_id:projectId,part_id:part.id,name:part.name,quantity:qty,price:part.price,needed:false}).select().single();
    if(error) return fail(error);
    const up=await sb.from("parts").update({quantity:part.quantity-qty}).eq("id",part.id);
    if(up.error) return fail(up.error);
    part.quantity-=qty; projectParts.push(data); toast("Part added, stock updated"); render();
  } finally { done(); } };
window.returnPart = async (id,btn) => { const pp=projectParts.find(x=>x.id===id); if(!pp) return;
  const done=beginBusy(btn,"Returning…");
  try {
    const {error}=await sb.from("project_parts").delete().eq("id",id);
    if(error) return fail(error);
    const part=parts.find(p=>p.id===pp.part_id);
    if(part){ await sb.from("parts").update({quantity:part.quantity+pp.quantity}).eq("id",part.id); part.quantity+=pp.quantity; }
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
  const row={log_date:d,water_ml:cur.water_ml,exercise:cur.exercise,exercise_minutes:cur.exercise_minutes,...patch};
  const {data,error}=await sb.from("fitness_logs").upsert(row,{onConflict:"user_id,log_date"}).select().single();
  if(error){ fail(error); return false; }
  const i=fitness.findIndex(f=>f.log_date===d);
  if(i>=0) fitness[i]=data; else fitness.unshift(data);
  return true;
}
function viewFitness(){
  const t=fitOn(todayStr()); const goal=profile.water_goal_ml||2000;
  const waterPct=Math.round(t.water_ml/goal*100);
  const days=last7();
  const weekCount=days.filter(d=>fitOn(d).exercise).length;
  const monthPrefix=todayStr().slice(0,7);
  const monthCount=fitness.filter(f=>f.exercise&&f.log_date.startsWith(monthPrefix)).length;
  const totalCount=fitness.filter(f=>f.exercise).length;
  const yearPrefix=todayStr().slice(0,4);
  const yearMinutes=fitness.filter(f=>f.log_date.startsWith(yearPrefix)).reduce((sum,f)=>sum+(f.exercise_minutes||0),0);
  const yearHours=(yearMinutes/60).toFixed(1).replace(/\.0$/,"");
  return titleRow("Fitness", `<span class="pill light">${weekCount} / 7 days</span>`) +
  (fitness.length ? "" : emptyState("fitness","No fitness logged yet",
    "Tap “I did exercise today” or add a glass of water below to start your streak.")) + `
  <div class="grid2" ${fitness.length ? "" : 'style="margin-top:18px"'}>
    <div>
      <div class="panel-h"><h3>Exercise</h3><span class="muted">Last 7 days</span></div>
      <div class="card sage">
        <div class="big"><span data-count="${t.exercise_minutes}" data-count-key="fit-minutes">${t.exercise_minutes}</span> <small>minutes today</small></div>
        ${barChart(days.map(d=>({label:new Date(d+"T12:00:00").toLocaleDateString(undefined,{weekday:"narrow"}),
          value:fitOn(d).exercise_minutes||(fitOn(d).exercise?10:0),
          tip:relDateLabel(d)+" · "+(fitOn(d).exercise?fitOn(d).exercise_minutes+" min":"no exercise")})), "fitness-chart")}
        <div class="week-row" style="margin-top:16px">${days.map(d=>`
          <div class="day ${fitOn(d).exercise?"done":""} ${d===todayStr()?"today":""}">
            ${new Date(d+"T12:00:00").toLocaleDateString(undefined,{weekday:"narrow"})}<br>${fitOn(d).exercise?"✓":"·"}</div>`).join("")}
        </div>
        <button class="pill ${t.exercise?"light":""}" style="width:100%;justify-content:center;margin-top:18px;min-height:56px;font-size:16px"
          aria-pressed="${t.exercise}" onclick="toggleExercise(this)">${t.exercise?"✓ I did exercise today (tap to undo)":"I did exercise today"}</button>
        <form class="form" style="margin-top:12px" onsubmit="saveMinutes(event)">
          <div class="row">
            <label style="flex:1">Exercise minutes today
              <input type="number" id="exmin" min="0" inputmode="numeric" autocomplete="off" value="${t.exercise_minutes}"></label>
            <button class="pill light" style="align-self:end;border:1px solid var(--line)">Save minutes</button>
          </div></form>
      </div>
      <div class="strip">
        <div><div class="muted">This week</div><div class="n">${weekCount} times</div></div>
        <div><div class="muted">This month</div><div class="n">${monthCount} times</div></div>
        <div><div class="muted">Total · streak</div><div class="n">${totalCount} · 🔥${streak()}</div></div>
        <div><div class="muted">Workout this year</div><div class="n">${yearHours} hours</div></div>
      </div>
    </div>
    <div>
      <div class="panel-h"><h3>Water</h3><span class="muted">Goal ${goal} ml</span></div>
      <div class="info-grid">
        <div class="hero-dark" style="grid-row:span 2;min-height:252px">
          <span class="water-level" style="--p:${Math.min(100,waterPct)/100}" aria-hidden="true"></span>
          <span class="top"><span class="chip" aria-hidden="true">💧</span>Water today</span>
          <span class="val" data-count="${waterPct}" data-count-key="fit-water-pct" data-count-format="pct">${waterPct}%</span>
          <span style="position:relative;z-index:1" class="muted">${t.water_ml} / ${goal} ml</span></div>
        ${infoCard("🏃","Exercise today",t.exercise?"Done ✓":"Not yet",t.exercise?100:0,"fitness")}
        ${infoCard("🔥","Streak",streak()+" days",Math.min(100,streak()*14),"fitness",{v:streak(),key:"fit-streak",suffix:" days"})}
        ${infoCard("📅","This week",weekCount+" times",weekCount/7*100,"fitness",{v:weekCount,key:"fit-week",suffix:" times"})}
        ${infoCard("🏆","Total",totalCount+" times",Math.min(100,totalCount*4),"fitness",{v:totalCount,key:"fit-total",suffix:" times"})}
      </div>
      <div class="card" style="margin-top:16px">
        <div class="panel-h"><h3>Add water</h3></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${[100,250,500].map(ml=>`<button class="pill" aria-label="Add ${ml} ml of water" onclick="addWater(${ml},this)">＋ ${ml} ml</button>`).join("")}
          <button class="pill light" style="border:1px solid var(--line)" aria-label="Remove 250 ml of water" onclick="addWater(-250,this)">− 250 ml</button>
        </div>
        <form class="form" style="margin-top:14px" onsubmit="saveGoal(event)">
          <div class="row">
            <label style="flex:1">Daily goal (ml)<input type="number" id="goal" min="100" step="50" inputmode="numeric" autocomplete="off" value="${goal}"></label>
            <button class="pill light" style="align-self:end;border:1px solid var(--line)">Save goal</button>
          </div></form>
      </div>
    </div>
  </div>`;
}
window.addWater = async (ml,btn) => { const t=fitOn(todayStr());
  const done=beginBusy(btn,"Saving…");
  try { if(await saveFitness({water_ml:Math.max(0,t.water_ml+ml)})) render(); }
  finally { done(); } };
window.toggleExercise = async btn => { const t=fitOn(todayStr());
  if(!t.exercise){
    const m = Math.max(0, Number((document.querySelector("#exmin")||{}).value)||0);
    if(m <= 0){ toast("Add exercise minutes first — the graph is made from time.", "error");
      const el = document.querySelector("#exmin"); if(el){ el.focus(); el.select(); } return; }
    const done0=beginBusy(btn,"Saving…");
    try { if(await saveFitness({exercise:true, exercise_minutes:m})) { toast("Exercise saved"); render(); } }
    finally { done0(); } return; }
  if(t.exercise && !await confirmDialog({ title:"Undo today's exercise?",
    message:"Logged minutes for today will be removed.",
    confirmText:"Undo exercise", danger:true })) return;
  const done=beginBusy(btn,"Saving…");
  try { if(await saveFitness(t.exercise?{exercise:false,exercise_minutes:0}:{exercise:true})) render(); }
  finally { done(); } };
window.saveMinutes = async e => { e.preventDefault();
  const m=Math.max(0,Number($("#exmin").value)||0);
  const done=beginBusy(e.submitter,"Saving…");
  try {
    if(m<=0){ toast("Add minutes — exercise without time is not saved.", "error"); return; }
    if(await saveFitness({exercise_minutes:m, exercise:true})) { toast("Saved"); render(); }
  } finally { done(); } };
window.saveGoal = async e => { e.preventDefault();
  const g=Math.max(100,Number($("#goal").value)||2000);
  const done=beginBusy(e.submitter,"Saving…");
  try {
    const {error}=await sb.from("profiles").update({water_goal_ml:g}).eq("id",user.id);
    if(error) return fail(error); profile.water_goal_ml=g; toast("Goal saved"); render();
  } finally { done(); } };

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
        <label>Age<input type="number" id="sage" min="5" max="120" inputmode="numeric" autocomplete="off" value="${profile.age??""}" placeholder="Your age"></label>
        <label>Money currency symbol<input type="text" id="scur" autocomplete="off" value="${esc(profile.currency||"$")}" maxlength="4"></label>
        <label>Hackatime ID or API key
          <input type="password" id="shack" autocomplete="off" value="${esc(profile.hackatime_key||"")}" placeholder="Paste ID or key (stays private)">
        </label>
        <p class="muted">Your Hackatime key is stored in your own database row and is never included in backups.</p>
        <button class="pill" style="justify-content:center">Save settings</button>
      </form></div>
    <div style="display:grid;gap:18px">
      <div class="card"><div class="panel-h"><h3>Database</h3></div>
        <p class="ok">✓ Connected to Supabase</p>
        <p class="muted" style="margin-top:10px">Signed in as ${esc(user.email||"")}. Your data syncs between the website and the Android app.</p></div>
      <div class="card"><div class="panel-h"><h3>Backup</h3></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="pill" onclick="exportBackup()">Download backup</button>
          <label class="pill light" style="border:1px solid var(--line);cursor:pointer">Import backup
            <input type="file" accept="application/json" hidden onchange="importBackup(event)"></label>
        </div>
        <p class="muted" style="margin-top:10px">Backup includes bank, parts, projects and fitness. It never includes keys.</p></div>
      <div class="card"><div class="panel-h"><h3>App</h3></div>
        <p class="ok" id="installState" ${standalone ? "" : "hidden"}>✓ Installed — you're using the app version.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;${standalone ? "margin-top:12px" : ""}">
          ${standalone || native ? "" : `<button class="pill" id="installAppBtn" onclick="installApp(this)" ${deferredInstall ? "" : "hidden"}>Install app</button>`}
          <button class="pill light" style="border:1px solid var(--line)" onclick="shareApp()">Share app</button>
        </div>
        <p class="muted" id="installHint" style="margin-top:10px" ${installHint ? "" : "hidden"}>${installHint}</p>
        <p class="muted" style="margin-top:10px">devhub.seyam.me — share the link; your data stays private to your account.</p></div>
      <div class="card"><div class="panel-h"><h3>Keyboard shortcuts</h3></div>
        <ul class="shortcut-list">
          ${SECTIONS.map(([id,label],i)=>`<li><kbd>${i+1}</kbd><span>${label}</span></li>`).join("")}
        </ul>
        <p class="muted" style="margin-top:10px">Press a number key to switch sections. Shortcuts pause while you are typing.</p></div>
      <div class="card"><div class="panel-h"><h3>Account</h3></div>
        <button class="pill light" style="border:1px solid var(--line)" onclick="signOut(this)">Sign out</button>
        <p class="muted" style="margin-top:12px">My Developer Hub · Dashboard, Bank, Parts, Ongoing Projects, Fitness, Games, Settings.</p>
        <p class="muted" style="margin-top:8px"><a href="privacy.html">Privacy Policy</a> · <a href="terms.html">Terms &amp; Conditions</a></p>
        <p class="muted" style="margin-top:8px">Delete your data: delete entries in the app, or contact the operator via <a href="https://seyam.me" target="_blank" rel="noopener">seyam.me</a> from your account email to delete your whole account and data.</p></div>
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
    if(error) return fail(error); Object.assign(profile,patch); toast("Settings saved");
    hacka=null; if(profile.hackatime_key) loadHackatime(); render();
  } finally { done(); } };
window.signOut = async btn => { stopSnake();
  const done=beginBusy(btn,"Signing out…");
  try { await sb.auth.signOut(); } finally { done(); } };
window.exportBackup = () => {
  const data={version:1,exported_at:new Date().toISOString(),
    profile:{name:profile.name,currency:profile.currency,water_goal_ml:profile.water_goal_ml},
    bank,parts,projects,project_parts:projectParts,fitness,scores};
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));
  a.download="developer-hub-backup.json"; a.click(); URL.revokeObjectURL(a.href); };
window.importBackup = async e => {
  const file=e.target.files[0]; if(!file) return;
  try{
    const d=JSON.parse(await file.text());
    if(!await confirmDialog({ title:"Import this backup?",
      message:"It adds rows to your current data. Nothing you have now is deleted.",
      confirmText:"Import" })){ e.target.value=""; return; }
    const strip=rows=>(rows||[]).map(({id,user_id,created_at,...r})=>r);
    if(d.bank?.length) await sb.from("bank_transactions").insert(strip(d.bank));
    if(d.parts?.length) await sb.from("parts").insert(strip(d.parts));
    if(d.fitness?.length) await sb.from("fitness_logs").upsert(strip(d.fitness),{onConflict:"user_id,log_date"});
    toast("Backup imported"); loadAll();
  }catch(err){ fail(err); } finally { e.target.value=""; } };

/* ---------------- Games ---------------- */
const GAMES=[["memory","🃏","Memory"],["tictactoe","⭕","Tic-Tac-Toe"],["snake","🐍","Snake"],
  ["2048","🔢","2048"],["mines","💣","Minesweeper"],["math","➗","Math Sprint"]];
async function saveScore(name,value,lowerBetter){
  const cur=scores[name];
  if(cur===undefined || (lowerBetter?value<cur:value>cur)){
    scores[name]=value;
    await sb.from("game_scores").upsert({game:name,best:value},{onConflict:"user_id,game"});
  }
}
function viewGames(){
  if(!game) return titleRow("Games") +
    (Object.keys(scores).length ? "" :
      emptyState("games","No best scores yet","Pick a game below — your best score will be saved here.")) +
    `<div class="games-grid" ${Object.keys(scores).length ? "" : 'style="margin-top:18px"'}>${GAMES.map(([id,ic,name])=>`
    <button class="game-card" onclick="openGame('${id}')" aria-label="Play ${name}${scores[id]!==undefined?", best score "+scores[id]:""}"><div class="ic" aria-hidden="true">${ic}</div>
    <div class="name">${name}</div><div class="muted">${scores[id]!==undefined?"Best: "+scores[id]:"No score yet"}</div></button>`).join("")}</div>`;
  const name=GAMES.find(g=>g[0]===game)[2];
  const body={memory:gameMemory,tictactoe:gameTTT,snake:gameSnake,"2048":game2048,mines:gameMines,math:gameMath}[game]();
  return titleRow(name,`<button class="pill light" onclick="openGame(null)">← All games</button>`) +
    `<div class="card" style="max-width:640px;margin:0 auto">${body}</div>`;
}
window.openGame = id => { stopSnake(); game=id; resetGameState(); render();
  window.scrollTo({ top:0, behavior: reducedMotion() ? "auto" : "smooth" }); };

/* game state */
let G={};
function resetGameState(){
  G={};
  if(game==="memory"){ const icons=["🍎","🚀","🎧","🐱","⚡","🎮","🌙","🔥"];
    G.cards=[...icons,...icons].sort(()=>Math.random()-.5).map(ic=>({ic,open:false,done:false}));
    G.first=null;G.moves=0;G.lock=false; }
  if(game==="tictactoe"){ G.board=Array(9).fill(""); G.over=false; }
  if(game==="snake"){ G.snake=[[8,8],[7,8],[6,8]]; G.dir=[1,0]; G.food=[12,8]; G.score=0; G.dead=false; }
  if(game==="2048"){ G.grid=Array(16).fill(0); addTile(); addTile(); G.score=0; }
  if(game==="mines"){ G.mines=new Set(); while(G.mines.size<10) G.mines.add(Math.floor(Math.random()*81));
    G.open=new Set(); G.flags=new Set(); G.over=false; G.won=false; }
  if(game==="math"){ G.score=0; G.time=30; G.q=null; G.started=false; }
}
/* Memory */
function gameMemory(){
  return `<p class="muted" style="text-align:center">Find all pairs · Moves: <b>${G.moves||0}</b>${scores.memory!==undefined?" · Best: "+scores.memory:""}</p>
  <div class="board" style="grid-template-columns:repeat(4,minmax(0,52px));width:min(100%,232px)">${(G.cards||[]).map((c,i)=>
    `<button class="cell ${c.done?"dark":""}" aria-label="Card ${i+1}${c.open||c.done?", "+c.ic:""}" onclick="flipCard(${i})">${c.open||c.done?c.ic:"?"}</button>`).join("")}</div>
  <div style="text-align:center"><button class="pill" onclick="openGame('memory')">New game</button></div>`;
}
function mountMemory(){}
window.flipCard = i => { const c=G.cards[i]; if(G.lock||c.open||c.done) return;
  c.open=true;
  if(G.first===null){ G.first=i; render(); return; }
  G.moves++; const f=G.cards[G.first];
  if(f.ic===c.ic){ f.done=c.done=true; G.first=null;
    if(G.cards.every(x=>x.done)){ saveScore("memory",G.moves,true); toast("You win in "+G.moves+" moves!"); }
    render();
  } else { G.lock=true; render();
    setTimeout(()=>{ f.open=c.open=false; G.first=null; G.lock=false; render(); },650); } };
/* Tic-Tac-Toe (you are X, computer is O) */
function tttWinner(b){ const L=[[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
  for(const l of L) if(b[l[0]]&&b[l[0]]===b[l[1]]&&b[l[1]]===b[l[2]]) return b[l[0]];
  return b.every(x=>x)?"draw":null; }
function gameTTT(){
  const w=tttWinner(G.board||[]);
  return `<p class="muted" style="text-align:center">${w?(w==="draw"?"Draw!":w==="X"?"You win! 🎉":"Computer wins"):"Your turn — you are X"}</p>
  <div class="board" style="grid-template-columns:repeat(3,minmax(0,64px));width:min(100%,204px)">${(G.board||[]).map((c,i)=>
    `<button class="cell" style="width:100%;height:auto;aspect-ratio:1;font-size:28px" aria-label="Cell ${i+1}${c?", "+c:""}" onclick="tttPlay(${i})">${c}</button>`).join("")}</div>
  <div style="text-align:center"><button class="pill" onclick="openGame('tictactoe')">New game</button></div>`;
}
window.tttPlay = i => { if(G.board[i]||tttWinner(G.board)) return;
  G.board[i]="X";
  if(tttWinner(G.board)==="X") saveScore("tictactoe",(scores.tictactoe||0)+1);
  if(!tttWinner(G.board)){
    const empty=G.board.map((c,j)=>c?"":j).filter(j=>j!=="");
    const win=empty.find(j=>{const b=[...G.board];b[j]="O";return tttWinner(b)==="O";});
    const block=empty.find(j=>{const b=[...G.board];b[j]="X";return tttWinner(b)==="X";});
    G.board[win??block??(empty.includes(4)?4:empty[Math.floor(Math.random()*empty.length)])]="O";
  }
  render(); };
/* Snake */
let snakeTimer=null;
function stopSnake(){ if(snakeTimer){ clearInterval(snakeTimer); snakeTimer=null; } }
function gameSnake(){
  return `<p class="muted" style="text-align:center">Score: <b>${G.score||0}</b>${scores.snake!==undefined?" · Best: "+scores.snake:""} · Arrow keys / WASD / swipe</p>
  <div style="text-align:center;margin-top:12px"><canvas id="snakeCanvas" class="game" width="360" height="360" role="img" aria-label="Snake game board"></canvas></div>
  <div style="text-align:center;margin-top:14px;display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
    <button class="pill" onclick="openGame('snake')">Restart</button>
    ${[["⬆",0,-1],["⬅",-1,0],["⬇",0,1],["➡",1,0]].map(([a,x,y])=>
      `<button class="round" aria-label="Move ${a}" onclick="snakeDir(${x},${y})">${a}</button>`).join("")}
  </div>`;
}
window.snakeDir=(x,y)=>{ if(G.dir && G.dir[0]===-x && G.dir[1]===-y) return; G.next=[x,y]; };
function mountSnake(){
  const cv=$("#snakeCanvas"); if(!cv) return; const ctx=cv.getContext("2d"); const N=18,S=20;
  const draw=()=>{ ctx.fillStyle="#17121f"; ctx.fillRect(0,0,360,360);
    ctx.fillStyle="#e9b8d8"; ctx.fillRect(G.food[0]*S+3,G.food[1]*S+3,S-6,S-6);
    G.snake.forEach((p,i)=>{ ctx.fillStyle=i?"#8b5cf6":"#c4b5fd"; ctx.fillRect(p[0]*S+1,p[1]*S+1,S-2,S-2); });
    if(G.dead){ ctx.fillStyle="#fff"; ctx.font="bold 26px sans-serif"; ctx.textAlign="center";
      ctx.fillText("Game over · "+G.score,180,180); } };
  draw(); stopSnake();
  snakeTimer=setInterval(()=>{ if(G.dead||section!=="games"||game!=="snake"){stopSnake();return;}
    if(G.next){ G.dir=G.next; G.next=null; }
    const head=[G.snake[0][0]+G.dir[0],G.snake[0][1]+G.dir[1]];
    if(head[0]<0||head[1]<0||head[0]>=N||head[1]>=N||G.snake.some(p=>p[0]===head[0]&&p[1]===head[1])){
      G.dead=true; saveScore("snake",G.score); draw(); stopSnake(); return; }
    G.snake.unshift(head);
    if(head[0]===G.food[0]&&head[1]===G.food[1]){ G.score++;
      do{ G.food=[Math.floor(Math.random()*N),Math.floor(Math.random()*N)]; }
      while(G.snake.some(p=>p[0]===G.food[0]&&p[1]===G.food[1]));
      const el=document.querySelector(".card .muted"); if(el) el.innerHTML="Score: <b>"+G.score+"</b>";
    } else G.snake.pop();
    draw(); },150);
  let tx=0,ty=0;
  cv.ontouchstart=e=>{tx=e.touches[0].clientX;ty=e.touches[0].clientY;};
  cv.ontouchend=e=>{ const dx=e.changedTouches[0].clientX-tx, dy=e.changedTouches[0].clientY-ty;
    if(Math.abs(dx)>Math.abs(dy)) snakeDir(Math.sign(dx),0); else snakeDir(0,Math.sign(dy)); };
}
document.addEventListener("keydown",e=>{
  if(section!=="games") return;
  if(game==="snake"){ const m={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0],
    w:[0,-1],s:[0,1],a:[-1,0],d:[1,0]}[e.key];
    if(m){ e.preventDefault(); snakeDir(m[0],m[1]); } }
  if(game==="2048"){ const m={ArrowUp:"up",ArrowDown:"down",ArrowLeft:"left",ArrowRight:"right"}[e.key];
    if(m){ e.preventDefault(); move2048(m); } }
});
/* 2048 */
function addTile(){ const empty=G.grid.map((v,i)=>v?null:i).filter(i=>i!==null);
  if(empty.length) G.grid[empty[Math.floor(Math.random()*empty.length)]]=Math.random()<.9?2:4; }
function game2048(){
  const colors={0:"#f1efe9",2:"#ede9fe",4:"#ddd6fe",8:"#c4b5fd",16:"#a78bfa",32:"#8b5cf6",64:"#7c3aed",128:"#6d28d9",256:"#5b21b6",512:"#4c1d95",1024:"#111",2048:"#111"};
  return `<p class="muted" style="text-align:center">Score: <b>${G.score||0}</b>${scores["2048"]!==undefined?" · Best: "+scores["2048"]:""} · Arrow keys or buttons</p>
  <div class="board" style="grid-template-columns:repeat(4,minmax(0,64px));width:min(100%,277px)">${(G.grid||[]).map(v=>
    `<div class="cell" style="width:100%;height:auto;aspect-ratio:1;background:${colors[v]||"#111"};color:${v>=32?"#fff":"#141414"};font-size:${v>=1000?17:22}px">${v||""}</div>`).join("")}</div>
  <div style="text-align:center;display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
    <button class="pill" onclick="openGame('2048')">New game</button>
    ${[["⬆","up"],["⬅","left"],["⬇","down"],["➡","right"]].map(([a,d])=>
      `<button class="round" aria-label="Move ${d}" onclick="move2048('${d}')">${a}</button>`).join("")}
  </div>`;
}
window.move2048 = dir => {
  const idx=(r,c)=>r*4+c; let moved=false;
  const lines=[];
  for(let i=0;i<4;i++){ const line=[];
    for(let j=0;j<4;j++){ const r=dir==="up"?j:dir==="down"?3-j:i;
      const c=dir==="left"?j:dir==="right"?3-j:i; line.push(idx(r,c)); }
    lines.push(line); }
  for(const line of lines){
    let vals=line.map(i=>G.grid[i]).filter(v=>v);
    for(let i=0;i<vals.length-1;i++) if(vals[i]===vals[i+1]){ vals[i]*=2; G.score+=vals[i]; vals.splice(i+1,1); }
    while(vals.length<4) vals.push(0);
    line.forEach((cell,i)=>{ if(G.grid[cell]!==vals[i]) moved=true; G.grid[cell]=vals[i]; });
  }
  if(moved){ addTile(); saveScore("2048",G.score); render(); }
};
/* Minesweeper 9x9, 10 mines */
function mineCount(i){ const r=Math.floor(i/9),c=i%9; let n=0;
  for(let dr=-1;dr<=1;dr++)for(let dc=-1;dc<=1;dc++){ const rr=r+dr,cc=c+dc;
    if(rr>=0&&rr<9&&cc>=0&&cc<9&&G.mines.has(rr*9+cc)) n++; } return n; }
function gameMines(){
  return `<p class="muted" style="text-align:center">${G.over?(G.won?"You win! 🎉":"Boom! Game over"):"Tap to open · Long-press / right-click to flag 🚩"}</p>
  <div class="board" style="grid-template-columns:repeat(9,minmax(0,38px));gap:4px;width:min(100%,374px)">${Array.from({length:81},(_,i)=>{
    const open=G.open&&G.open.has(i), flag=G.flags&&G.flags.has(i);
    const label=open?(G.mines.has(i)?"💣":(mineCount(i)||"")):(flag?"🚩":"");
    return `<button class="cell" style="width:100%;height:auto;aspect-ratio:1;font-size:15px;border-radius:9px;${open?"background:#fff;border:1px solid var(--line)":""}"
      aria-label="Cell ${i+1}${open?", open"+(label?" "+label:""):(flag?", flagged":"")}"
      onclick="mineOpen(${i})" oncontextmenu="event.preventDefault();mineFlag(${i})">${label}</button>`;}).join("")}</div>
  <div style="text-align:center"><button class="pill" onclick="openGame('mines')">New game</button></div>`;
}
window.mineFlag=i=>{ if(G.over||G.open.has(i))return;
  G.flags.has(i)?G.flags.delete(i):G.flags.add(i); render(); };
window.mineOpen=i=>{ if(G.over||G.flags.has(i))return;
  if(G.mines.has(i)){ G.over=true; G.mines.forEach(m=>G.open.add(m)); render(); return; }
  const stack=[i];
  while(stack.length){ const cur=stack.pop(); if(G.open.has(cur))continue; G.open.add(cur);
    if(mineCount(cur)===0){ const r=Math.floor(cur/9),c=cur%9;
      for(let dr=-1;dr<=1;dr++)for(let dc=-1;dc<=1;dc++){ const rr=r+dr,cc=c+dc;
        if(rr>=0&&rr<9&&cc>=0&&cc<9) stack.push(rr*9+cc); } } }
  if(G.open.size===71){ G.over=true; G.won=true; saveScore("mines",(scores.mines||0)+1); }
  render(); };
/* Math Sprint */
function newQuestion(){ const a=2+Math.floor(Math.random()*11), b=2+Math.floor(Math.random()*11);
  const op=["+","−","×"][Math.floor(Math.random()*3)];
  G.q={text:a+" "+op+" "+b, ans:op==="+"?a+b:op==="−"?a-b:a*b}; }
function gameMath(){
  if(!G.started) return `<p class="muted" style="text-align:center">Answer as many as you can in 30 seconds.${scores.math!==undefined?" Best: "+scores.math:""}</p>
    <div style="text-align:center;margin-top:16px"><button class="pill" onclick="startMath()">Start</button></div>`;
  if(G.time<=0) return `<div class="big" style="text-align:center">${G.score}</div>
    <p class="muted" style="text-align:center">correct answers${scores.math!==undefined?" · Best: "+scores.math:""}</p>
    <div style="text-align:center;margin-top:16px"><button class="pill" onclick="openGame('math')">Play again</button></div>`;
  return `<p class="muted" style="text-align:center">⏱ ${G.time}s · Score: <b>${G.score}</b></p>
    <div class="big" style="text-align:center;margin:18px 0">${G.q?G.q.text:""} = ?</div>
    <form class="form" onsubmit="answerMath(event)" style="max-width:260px;margin:0 auto">
      <input type="number" id="mathAns" autocomplete="off" inputmode="numeric" aria-label="Your answer" placeholder="Your answer">
      <button class="pill" style="justify-content:center">Answer</button></form>`;
}
window.startMath=()=>{ G.started=true; G.score=0; G.time=30; newQuestion(); render();
  setTimeout(()=>{ const el=$("#mathAns"); if(el) el.focus(); },50);
  const iv=setInterval(()=>{ if(game!=="math"||section!=="games"){clearInterval(iv);return;}
    G.time--; if(G.time<=0){ clearInterval(iv); saveScore("math",G.score); } render();
    const el=$("#mathAns"); if(el){ el.focus(); } },1000); };
window.answerMath=e=>{ e.preventDefault();
  if(Number($("#mathAns").value)===G.q.ans) G.score++;
  newQuestion(); render(); setTimeout(()=>{const el=$("#mathAns");if(el)el.focus();},30); };

boot();
