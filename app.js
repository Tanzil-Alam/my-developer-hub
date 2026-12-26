"use strict";
/* My Developer Hub — vanilla JS + Supabase */
const $ = (s, el) => (el || document).querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const cfg = window.APP_CONFIG || {};
const configured = cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY &&
  !cfg.SUPABASE_URL.includes("PASTE_") && !cfg.SUPABASE_ANON_KEY.includes("PASTE_");
const sb = configured && window.supabase ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY) : null;

let user = null, section = "dashboard", drawerOpen = false;
let profile = { name:"", age:null, hackatime_key:"", currency:"$", water_goal_ml:2000 };
let authTab = "signin", lastSection = null, navThumbPos = null;
let bank = [], parts = [], projects = [], projectParts = [], fitness = [], scores = {};
let hacka = null; // {todaySec, days:[{date,sec}]}
let bankQuery = "", partsQuery = "", game = null;

const SECTIONS = [["dashboard","Dashboard"],["bank","Bank"],["parts","Parts"],
  ["projects","Ongoing Projects"],["fitness","Fitness"],["games","Games"],["settings","Settings"]];
const todayStr = () => { const d=new Date(); return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0"); };
const fmt = n => (profile.currency || "$") + Number(n||0).toLocaleString(undefined,{maximumFractionDigits:2});
const toast = m => { const t=$("#toast"); t.textContent=m; t.classList.add("show"); clearTimeout(t._h); t._h=setTimeout(()=>t.classList.remove("show"),2600); };
const balance = () => bank.reduce((s,t)=>s+Number(t.amount),0);
const stockParts = () => parts.filter(p=>!p.needed);
const partsValue = () => stockParts().reduce((s,p)=>s+p.quantity*Number(p.price),0);
const fitOn = d => fitness.find(f=>f.log_date===d) || {water_ml:0,exercise:false,exercise_minutes:0};
const dateLabel = d => new Date(d+"T12:00:00").toLocaleDateString(undefined,{weekday:"short",day:"numeric",month:"short"});

function fail(e){ console.error(e); toast("Something went wrong. " + (e.message||"Please try again.")); }

/* ---------------- boot / auth ---------------- */
async function boot(){
  if(!configured || !sb) return renderSetup();
  const { data } = await sb.auth.getSession();
  user = data.session ? data.session.user : null;
  sb.auth.onAuthStateChange((_e, session)=>{ user = session ? session.user : null; if(user) loadAll(); else renderAuth(); });
  if(user) loadAll(); else renderAuth();
}
function renderSetup(){
  $("#app").innerHTML = `<div class="center"><div class="auth-card">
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
function renderAuth(msg, ok, tab){
  if(tab) authTab = tab;
  const signup = authTab === "signup";
  $("#app").innerHTML = `<div class="center"><div class="auth-card" id="authCard">
    <div class="logo"><i></i> My Developer Hub</div>
    <h1 id="authTitle">${signup ? "Create account" : "Welcome back"}</h1>
    <p class="muted" id="authSub" style="margin-bottom:16px">${signup
      ? "Make your free account. Just the simple things — no phone number."
      : "Log in to your dashboard, bank, parts, projects and fitness."}</p>
    <div class="auth-tabs" role="tablist" aria-label="Sign in or sign up">
      <span class="auth-tab-thumb ${signup?"right":""}"></span>
      <button type="button" role="tab" aria-selected="${!signup}" class="${!signup?"active":""}" data-authtab="signin">Sign in</button>
      <button type="button" role="tab" aria-selected="${signup}" class="${signup?"active":""}" data-authtab="signup">Sign up</button>
    </div>
    <div id="authMsg">${msg?`<div class="${ok?"ok":"err"}" style="margin:14px 0">${esc(msg)}</div>`:""}</div>
    <div class="auth-panels"><div class="auth-track ${signup?"show-signup":""}">
      <form class="form auth-panel" id="signinForm" novalidate>
        <label>Email<input type="email" id="siEmail" autocomplete="email" placeholder="you@example.com"></label>
        <label>Password<input type="password" id="siPassword" autocomplete="current-password" placeholder="Your password"></label>
        <button type="button" id="forgot" style="align-self:flex-end;background:none;border:0;padding:2px 2px 6px;margin-top:-6px;font-size:13px;font-weight:600;color:#7c3aed;cursor:pointer">Forgot password?</button>
        <button class="pill" type="submit" style="justify-content:center">Log in</button>
        <button class="pill light" type="button" id="resend" style="justify-content:center">Resend confirmation email</button>
      </form>
      <form class="form auth-panel" id="signupForm" novalidate>
        <label>Your name<input type="text" id="suName" autocomplete="name" placeholder="e.g. Tanzil"></label>
        <label>Age<input type="number" id="suAge" min="5" max="120" inputmode="numeric" placeholder="e.g. 16"></label>
        <label>Email<input type="email" id="suEmail" autocomplete="email" placeholder="you@example.com"></label>
        <label>Password<input type="password" id="suPassword" autocomplete="new-password" placeholder="At least 6 characters"></label>
        <label>Confirm password<input type="password" id="suConfirm" autocomplete="new-password" placeholder="Type the password again"></label>
        <button class="pill" type="submit" style="justify-content:center">Create account</button>
      </form>
    </div></div>
    <p class="muted" style="text-align:center;margin-top:16px">By using My Developer Hub you agree to our
      <a href="terms.html">Terms &amp; Conditions</a> and <a href="privacy.html">Privacy Policy</a>.</p>
    </div></div>`;
  const setMsg = (m, good) => { $("#authMsg").innerHTML =
    m ? `<div class="${good?"ok":"err"}" style="margin:14px 0">${esc(m)}</div>` : ""; };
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
    $("#authTitle").textContent = su ? "Create account" : "Welcome back";
    $("#authSub").textContent = su
      ? "Make your free account. Just the simple things — no phone number."
      : "Log in to your dashboard, bank, parts, projects and fitness.";
    setMsg("");
  };
  document.querySelectorAll("[data-authtab]").forEach(b =>
    b.onclick = () => switchTab(b.dataset.authtab));
  // swipe left/right on the card switches Sign in <-> Sign up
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
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if(error) setMsg(error.message); };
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
    const { data, error } = await sb.auth.signUp({ email, password,
      options:{ emailRedirectTo: location.origin + location.pathname, data:{ name, age } } });
    if(error) return setMsg(error.message);
    if(!data.session) renderAuth("Account created. Check your email to confirm, then sign in.", true, "signin"); };
  $("#resend").onclick = async () => {
    const email = $("#siEmail").value.trim();
    if(!emailOk(email)) return setMsg("Type your email first, then tap resend.");
    const { error } = await sb.auth.resend({ type:"signup", email, options:{ emailRedirectTo: location.origin + location.pathname } });
    setMsg(error ? error.message : "Confirmation email sent again. Check your inbox and spam.", !error); };
  $("#forgot").onclick = async () => {
    const email = $("#siEmail").value.trim();
    if(!emailOk(email)) return setMsg("Type your email first, then tap Forgot password.");
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
    setMsg(error ? error.message : "Password reset email sent. Open the link in your inbox to set a new password.", !error); };
  initTilt();
}
/* password recovery: user arrives from reset email link */
if (location.hash.includes("type=recovery")) {
  setTimeout(async () => {
    const np = prompt("Set your new password (at least 6 characters):");
    if (np && np.length >= 6) {
      const { error } = await sb.auth.updateUser({ password: np });
      alert(error ? error.message : "Password updated. You are logged in.");
      history.replaceState(null, "", location.pathname);
    }
  }, 800);
}

/* ---------------- data ---------------- */
async function loadAll(){
  $("#app").innerHTML = `<div class="boot">Loading your hub…</div>`;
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
      if(!profile.name && meta.name) fill.name = meta.name;
      if((profile.age === null || profile.age === undefined) && meta.age) fill.age = Number(meta.age);
      if(Object.keys(fill).length){
        let up = await sb.from("profiles").update(fill).eq("id",user.id);
        if(up.error && "age" in fill){ delete fill.age;
          if(Object.keys(fill).length) up = await sb.from("profiles").update(fill).eq("id",user.id); }
        if(!up.error) Object.assign(profile, fill);
      }
    } else {
      const row = { id:user.id, user_id:user.id, name:meta.name||"", age:meta.age?Number(meta.age):null };
      let ins = await sb.from("profiles").insert(row).select().single();
      if(ins.error){ delete row.age; ins = await sb.from("profiles").insert(row).select().single(); }
      if(!ins.error) profile = Object.assign(profile,ins.data);
    }
    bank=b.data; parts=pa.data; projects=pr.data; projectParts=pp.data; fitness=f.data;
    scores={}; g.data.forEach(s=>scores[s.game]=Number(s.best));
    render();
    if(profile.hackatime_key) loadHackatime();
  }catch(e){ fail(e); $("#app").innerHTML=`<div class="center"><div class="auth-card">
    <h1>Could not load</h1><p class="muted">Check that you ran <code>supabase/schema.sql</code> in your Supabase project, then reload.</p>
    <p class="err" style="margin-top:14px">${esc(e.message||e)}</p></div></div>`; }
}
async function loadHackatime(){
  const key = (profile.hackatime_key||"").trim(); if(!key) return;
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
  if(section==="dashboard") render();
}
const hrs = sec => { const h=sec/3600; return h>=1 ? h.toFixed(1)+"h" : Math.round(sec/60)+"m"; };

/* ---------------- shell ---------------- */
function render(){
  const navBtns = SECTIONS.map(([id,label]) =>
    `<button class="${section===id?"active":""}" data-nav="${id}" onclick="go('${id}')">${label}</button>`).join("");
  const nav = `<span class="nav-thumb" aria-hidden="true" ${navThumbPos?
    `style="width:${navThumbPos.width}px;transform:translateX(${navThumbPos.left}px);opacity:1"`:""}></span>` + navBtns;
  const drawerNav = navBtns;
  const body = {dashboard:viewDashboard,bank:viewBank,parts:viewParts,projects:viewProjects,
    fitness:viewFitness,games:viewGames,settings:viewSettings}[section]();
  $("#app").innerHTML = `
    <div class="drawer ${drawerOpen?"open":""}" onclick="if(event.target===this)toggleDrawer(false)">
      <div class="drawer-panel"><div class="logo" style="margin-bottom:14px"><i></i> My Developer Hub</div>${drawerNav}</div>
    </div>
    <div class="wrap">
      <header class="topbar">
        <button class="burger" aria-label="Open menu" onclick="toggleDrawer(true)">☰</button>
        <div class="logo"><i></i> My Developer Hub</div>
        <nav class="nav">${nav}</nav>
      </header>
      <div class="${section!==lastSection?"section-anim":""}">${body}</div>
    </div>`;
  lastSection = section;
  positionNavThumb(); initTilt();
  const mount = {snake:mountSnake,memory:mountMemory}[game];
  if(section==="games" && mount) mount();
}
window.go = id => { section=id; drawerOpen=false; if(id!=="games") stopSnake(); render(); window.scrollTo(0,0); };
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
/* subtle 3D tilt + brightness on cards (desktop mouse only) */
function initTilt(){
  if(!matchMedia("(pointer:fine)").matches ||
     matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  document.querySelectorAll(".card,.info,.hero-dark,.item,.game-card,.auth-card,.strip").forEach(el => {
    if(el._tilt) return; el._tilt = true; el.classList.add("tilt");
    const max = el.classList.contains("auth-card") ? 2.5 : 4;
    el.addEventListener("pointermove", e => {
      if(e.pointerType !== "mouse") return;
      if(el.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
      const r = el.getBoundingClientRect();
      const x = (e.clientX-r.left)/r.width - .5, y = (e.clientY-r.top)/r.height - .5;
      el.style.transform = `perspective(900px) rotateX(${(-y*max).toFixed(2)}deg) rotateY(${(x*max).toFixed(2)}deg) translateY(-2px)`;
      el.style.filter = "brightness(1.03)";
    });
    el.addEventListener("pointerleave", () => { el.style.transform=""; el.style.filter=""; });
  });
}
/* edge swipe (touch) moves between sections; games keep their own swipes */
(function(){
  let sx=null, sy=null;
  addEventListener("touchstart", e => {
    if(!user || section==="games" || drawerOpen){ sx=null; return; }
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
function barChart(days){ // days: [{label, value, tip}]
  const max = Math.max(...days.map(d=>d.value), 1);
  return `<div class="chart">${days.map(d=>`
    <button class="col" aria-label="${esc(d.tip)}"><span class="tip">${esc(d.tip)}</span>
    <span class="b ${d.value?"":"empty"}" style="height:${Math.max(3,Math.round(d.value/max*100))}%"></span></button>`).join("")}</div>
    <div class="chart-x">${days.map(d=>`<span>${esc(d.label)}</span>`).join("")}</div>`;
}
function infoCard(icon,label,val,pct,goTo){
  return `<button class="info" onclick="go('${goTo}')">
    <span class="top"><span class="chip">${icon}</span>${label}<span class="dots">•••</span></span>
    <span class="val">${val}</span>
    <span class="bar"><i style="width:${Math.min(100,Math.max(0,pct||0))}%"></i></span></button>`;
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
    chart = `<div class="big">…</div><p class="muted" style="margin-top:10px">Loading Hackatime…</p>`;
  } else if(hacka.error || !hacka.days.length){
    chart = `<div class="big">—</div><p class="muted" style="margin-top:10px">Could not load Hackatime. Check your ID/key in Settings.</p>
      <button class="pill" style="margin-top:16px" onclick="loadHackatime()">Try again</button>`;
  } else {
    chart = `<div class="big">${hrs(hacka.todaySec)} <small>coded today</small></div>` +
      barChart(hacka.days.map(d=>({label:new Date(d.date+"T12:00:00").toLocaleDateString(undefined,{weekday:"narrow"}),
        value:d.sec, tip:dateLabel(d.date)+" · "+hrs(d.sec)})));
  }
  return titleRow(profile.name ? "Hello, "+profile.name : "Dashboard",
      profile.hackatime_key ? `<button class="round purple" title="Refresh Hackatime" onclick="loadHackatime()">↻</button>` : "") + `
  <div class="grid2">
    <div>
      <div class="panel-h"><h3>Coding · Hackatime</h3><span class="muted">Last 7 days</span></div>
      <div class="card sage">${chart}</div>
      <div class="strip">
        <div><div class="muted">💧 Water today</div><div class="n">${waterPct}%</div>
          <div class="bar purple"><i style="width:${Math.min(100,waterPct)}%"></i></div></div>
        <div><div class="muted">🏃 Exercise</div><div class="n">${t.exercise?"Done":"Not yet"}</div>
          <div class="muted">${t.exercise_minutes} minutes today</div></div>
        <div><div class="muted">🔥 Streak</div><div class="n">${streak()} days</div>
          <div class="muted">exercise streak</div></div>
      </div>
    </div>
    <div>
      <div class="panel-h"><h3>Overview</h3><span class="muted">${SECTIONS.length-1} sections</span></div>
      <div class="info-grid">
        <button class="hero-dark" onclick="go('bank')" style="grid-row:span 2">
          <span class="top"><span class="chip">🏦</span>Balance</span>
          <span class="val">${fmt(balance())}</span></button>
        ${infoCard("🧩","Parts",stockParts().reduce((s,p)=>s+p.quantity,0)+" pcs",Math.min(100,stockParts().length*10),"parts")}
        ${infoCard("🛠️","Projects",ongoing.length+" ongoing",avgProgress,"projects")}
        ${infoCard("💧","Water",t.water_ml+" ml",waterPct,"fitness")}
        ${infoCard("🎮","Games",Object.keys(scores).length+" best scores",Object.keys(scores).length*16,"games")}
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
    chart = `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto" role="img" aria-label="Balance chart">
      <polyline fill="none" stroke="#111" stroke-width="3" stroke-linejoin="round" points="${xy.map(p=>p.join(",")).join(" ")}"/>
      ${xy.map((p,i)=>`<circle cx="${p[0]}" cy="${p[1]}" r="4" fill="#8b5cf6"><title>${esc(dateLabel(pts[i].date))} · ${esc(fmt(pts[i].v))}</title></circle>`).join("")}
    </svg><div style="display:flex;justify-content:space-between" class="muted"><span>Low ${fmt(min)}</span><span>High ${fmt(max)}</span></div>`;
  }
  return titleRow("Bank") + `
  <div class="grid2">
    <div>
      <button class="hero-dark" style="min-height:190px;width:100%" onclick="document.getElementById('amt').focus()">
        <span class="top"><span class="chip">🏦</span>Total balance</span><span class="val">${fmt(bal)}</span></button>
      <div class="card sage" style="margin-top:18px"><div class="panel-h"><h3>Balance chart</h3></div>${chart}</div>
    </div>
    <div class="card">
      <div class="panel-h"><h3>Add money</h3></div>
      <form class="form" id="bankForm" onsubmit="addTxn(event)">
        <label>Amount<input type="number" id="amt" step="any" min="0" required placeholder="500"></label>
        <label>Note<input type="text" id="note" placeholder="Pocket money, part, food…"></label>
        <label>Date<input type="date" id="bdate" value="${todayStr()}"></label>
        <div class="row">
          <button class="pill" type="submit" data-dir="1" style="flex:1;justify-content:center">＋ Deposit in</button>
          <button class="pill light" type="submit" data-dir="-1" style="flex:1;justify-content:center;border:1px solid var(--line)">－ Money out</button>
        </div>
      </form>
    </div>
  </div>
  <h2 class="section-h">Transactions</h2>
  <input type="text" class="search" placeholder="Search transactions…" value="${esc(bankQuery)}"
    oninput="bankQuery=this.value;render();const s=document.querySelector('.search');s.focus();s.setSelectionRange(s.value.length,s.value.length)">
  <div class="list">${rows.length ? rows.map(t=>`
    <div class="item"><span class="chip">${Number(t.amount)>=0?"⬇️":"⬆️"}</span>
      <div class="grow"><div class="name">${esc(t.note||(Number(t.amount)>=0?"Deposit":"Money out"))}</div>
      <div class="muted">${dateLabel(t.txn_date)}</div></div>
      <b style="color:${Number(t.amount)>=0?"var(--green)":"var(--red)"}">${Number(t.amount)>=0?"+":"−"}${fmt(Math.abs(t.amount))}</b>
      <button class="small-btn" onclick="editTxn('${t.id}')">Edit</button>
      <button class="small-btn danger" onclick="delTxn('${t.id}')">Delete</button>
    </div>`).join("") : `<div class="empty">No transactions yet.</div>`}
  </div>`;
}
window.addTxn = async e => {
  e.preventDefault();
  const dir = Number(e.submitter?.dataset.dir || 1);
  const amt = Math.abs(Number($("#amt").value));
  if(!amt) return toast("Enter an amount");
  const { data, error } = await sb.from("bank_transactions")
    .insert({amount:dir*amt, note:$("#note").value.trim(), txn_date:$("#bdate").value||todayStr()}).select().single();
  if(error) return fail(error);
  bank.unshift(data); bank.sort((a,b)=>b.txn_date.localeCompare(a.txn_date)); toast("Saved"); render();
};
window.editTxn = async id => {
  const t = bank.find(x=>x.id===id); if(!t) return;
  const note = prompt("Note:", t.note||""); if(note===null) return;
  const amt = prompt("Amount (use - for money out):", t.amount); if(amt===null) return;
  const v = Number(amt); if(!v) return toast("Enter a valid amount");
  const { data, error } = await sb.from("bank_transactions").update({note, amount:v}).eq("id",id).select().single();
  if(error) return fail(error);
  Object.assign(t,data); toast("Updated"); render();
};
window.delTxn = async id => {
  if(!confirm("Delete this transaction?")) return;
  const { error } = await sb.from("bank_transactions").delete().eq("id",id);
  if(error) return fail(error);
  bank = bank.filter(t=>t.id!==id); toast("Deleted"); render();
};

/* ---------------- Parts ---------------- */
function partItem(p){
  return `<div class="item">
    ${p.image_url?`<img src="${esc(p.image_url)}" alt="" onerror="this.remove()">`:`<span class="chip">🧩</span>`}
    <div class="grow"><div class="name">${esc(p.name)}</div>
    <div class="muted">${fmt(p.price)} each · total ${fmt(p.price*p.quantity)}${!p.needed&&p.quantity===0?' · <b style="color:var(--red)">Out of stock</b>':""}</div></div>
    ${p.needed
      ? `<button class="small-btn dark" onclick="gotPart('${p.id}')">Got it → stock</button>`
      : `<div class="qty"><button aria-label="Minus one" onclick="qtyPart('${p.id}',-1)">−</button>
         <b style="min-width:28px;text-align:center">${p.quantity}</b>
         <button aria-label="Plus one" onclick="qtyPart('${p.id}',1)">＋</button></div>`}
    <button class="small-btn" onclick="editPart('${p.id}')">Edit</button>
    <button class="small-btn danger" onclick="delPart('${p.id}')">Delete</button>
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
        <label style="flex:2;min-width:180px">Name<input type="text" id="pname" required placeholder="ESP32, servo, LED…"></label>
        <label style="flex:1;min-width:100px">Quantity<input type="number" id="pqty" min="0" value="1"></label>
        <label style="flex:1;min-width:100px">Price each<input type="number" id="pprice" min="0" step="any" value="0"></label>
      </div>
      <div class="row">
        <label style="flex:2;min-width:200px">Image link (optional)<input type="url" id="pimg" placeholder="https://…"></label>
        <label style="flex:1;min-width:150px">List<select id="pneeded">
          <option value="0">In stock</option><option value="1">Needed / wishlist</option></select></label>
      </div>
      <button class="pill" style="justify-content:center">Add part</button>
    </form>
  </div>
  <h2 class="section-h">In stock</h2>
  <input type="text" class="search" placeholder="Search parts…" value="${esc(partsQuery)}"
    oninput="partsQuery=this.value;render();const s=document.querySelector('.search');s.focus();s.setSelectionRange(s.value.length,s.value.length)">
  <div class="list">${stock.length?stock.map(partItem).join(""):`<div class="empty">No parts yet. Add your first part above.</div>`}</div>
  <h2 class="section-h">Needed / wishlist</h2>
  <div class="list">${needed.length?needed.map(partItem).join(""):`<div class="empty">Nothing needed right now.</div>`}</div>`;
}
window.addPart = async e => {
  e.preventDefault();
  const name = $("#pname").value.trim(); if(!name) return;
  if(parts.some(p=>p.name.toLowerCase()===name.toLowerCase()) &&
     !confirm("You already have a part with this name. Add another one anyway?")) return;
  const { data, error } = await sb.from("parts").insert({
    name, quantity:Math.max(0,Number($("#pqty").value)||0),
    price:Math.max(0,Number($("#pprice").value)||0),
    image_url:$("#pimg").value.trim(), needed:$("#pneeded").value==="1"}).select().single();
  if(error) return fail(error);
  parts.unshift(data); toast("Part added"); render();
};
window.qtyPart = async (id,d) => {
  const p = parts.find(x=>x.id===id); if(!p) return;
  const q = Math.max(0, p.quantity+d);
  const { error } = await sb.from("parts").update({quantity:q}).eq("id",id);
  if(error) return fail(error);
  p.quantity=q; render();
};
window.gotPart = async id => {
  const p = parts.find(x=>x.id===id); if(!p) return;
  const { error } = await sb.from("parts").update({needed:false, quantity:Math.max(1,p.quantity)}).eq("id",id);
  if(error) return fail(error);
  p.needed=false; p.quantity=Math.max(1,p.quantity); toast("Moved to stock"); render();
};
window.editPart = async id => {
  const p = parts.find(x=>x.id===id); if(!p) return;
  const name = prompt("Name:",p.name); if(name===null||!name.trim()) return;
  const price = prompt("Price each:",p.price); if(price===null) return;
  const { data, error } = await sb.from("parts")
    .update({name:name.trim(), price:Math.max(0,Number(price)||0)}).eq("id",id).select().single();
  if(error) return fail(error);
  Object.assign(p,data); toast("Updated"); render();
};
window.delPart = async id => {
  if(!confirm("Delete this part?")) return;
  const { error } = await sb.from("parts").delete().eq("id",id);
  if(error) return fail(error);
  parts = parts.filter(p=>p.id!==id); toast("Deleted"); render();
};

/* ---------------- Projects ---------------- */
function projectCost(id){ return projectParts.filter(pp=>pp.project_id===id&&!pp.needed)
  .reduce((s,pp)=>s+pp.quantity*Number(pp.price),0); }
function viewProjects(){
  const options = stockParts().map(p=>`<option value="${p.id}">${esc(p.name)} (${p.quantity} in stock)</option>`).join("");
  return titleRow("Ongoing Projects") + `
  <div class="card"><div class="panel-h"><h3>＋ Add project</h3></div>
    <form class="form" onsubmit="addProject(event)"><div class="row">
      <label style="flex:1;min-width:200px">Project name<input type="text" id="prname" required placeholder="Otto robot, Pocket AI…"></label>
      <button class="pill" style="align-self:end">Add project</button>
    </div></form></div>
  <div class="list" style="margin-top:20px">${projects.length ? projects.map(pr=>{
    const used = projectParts.filter(pp=>pp.project_id===pr.id&&!pp.needed);
    const need = projectParts.filter(pp=>pp.project_id===pr.id&&pp.needed);
    return `<div class="card">
      <div class="panel-h"><h3>${esc(pr.name)}</h3><span class="muted">${esc(pr.status)} · cost ${fmt(projectCost(pr.id))}</span></div>
      <label>Progress · ${pr.progress}%
        <input type="range" min="0" max="100" value="${pr.progress}" onchange="setProgress('${pr.id}',this.value)"></label>
      <div class="bar purple"><i style="width:${pr.progress}%"></i></div>
      <div class="row" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">
        <button class="small-btn" onclick="setStatus('${pr.id}','ongoing')">Ongoing</button>
        <button class="small-btn" onclick="setStatus('${pr.id}','paused')">Paused</button>
        <button class="small-btn dark" onclick="setStatus('${pr.id}','done')">Done ✓</button>
        <button class="small-btn danger" onclick="delProject('${pr.id}')">Delete</button>
      </div>
      <h4 style="margin:18px 0 8px">Parts used</h4>
      ${used.length?used.map(pp=>`<div class="item" style="box-shadow:none;background:#f8f6f1">
        <div class="grow"><span class="name">${esc(pp.name)}</span> <span class="muted">× ${pp.quantity} · ${fmt(pp.price*pp.quantity)}</span></div>
        <button class="small-btn" onclick="returnPart('${pp.id}')">Return to stock</button></div>`).join("")
        :`<p class="muted">No parts used yet.</p>`}
      <form class="form" style="margin-top:12px" onsubmit="usePart(event,'${pr.id}')">
        <div class="row">
          <label style="flex:2;min-width:180px">Add part from Parts<select id="sel-${pr.id}">${options||'<option value="">No parts in stock</option>'}</select></label>
          <label style="flex:1;min-width:90px">Qty<input type="number" id="qty-${pr.id}" min="1" value="1"></label>
          <button class="pill" style="align-self:end">Use part</button>
        </div></form>
      <h4 style="margin:18px 0 8px">Needed parts</h4>
      ${need.length?need.map(pp=>`<div class="item" style="box-shadow:none;background:#f8f6f1">
        <div class="grow"><span class="name">${esc(pp.name)}</span> <span class="muted">× ${pp.quantity}</span></div>
        <button class="small-btn dark" onclick="gotProjectPart('${pp.id}')">Got it</button>
        <button class="small-btn danger" onclick="delProjectPart('${pp.id}')">Remove</button></div>`).join("")
        :`<p class="muted">Nothing needed.</p>`}
      <form class="form" style="margin-top:12px" onsubmit="needPart(event,'${pr.id}')">
        <div class="row">
          <label style="flex:2;min-width:180px">Needed part name<input type="text" id="need-${pr.id}" required placeholder="Battery, motor…"></label>
          <label style="flex:1;min-width:90px">Qty<input type="number" id="needqty-${pr.id}" min="1" value="1"></label>
          <button class="pill light" style="align-self:end;border:1px solid var(--line)">Add needed</button>
        </div></form>
    </div>`;}).join("") : `<div class="empty">No projects yet. Add your first project above.</div>`}
  </div>`;
}
window.addProject = async e => { e.preventDefault();
  const name=$("#prname").value.trim(); if(!name) return;
  const {data,error}=await sb.from("projects").insert({name}).select().single();
  if(error) return fail(error); projects.unshift(data); toast("Project added"); render(); };
window.setProgress = async (id,v) => { const pr=projects.find(p=>p.id===id);
  const {error}=await sb.from("projects").update({progress:Number(v)}).eq("id",id);
  if(error) return fail(error); pr.progress=Number(v); render(); };
window.setStatus = async (id,status) => { const pr=projects.find(p=>p.id===id);
  const patch={status}; if(status==="done") patch.progress=100;
  const {error}=await sb.from("projects").update(patch).eq("id",id);
  if(error) return fail(error); Object.assign(pr,patch); render(); };
window.delProject = async id => { if(!confirm("Delete this project?")) return;
  const {error}=await sb.from("projects").delete().eq("id",id);
  if(error) return fail(error);
  projects=projects.filter(p=>p.id!==id); projectParts=projectParts.filter(pp=>pp.project_id!==id);
  toast("Deleted"); render(); };
window.usePart = async (e,projectId) => { e.preventDefault();
  const partId=$("#sel-"+projectId).value; const qty=Math.max(1,Number($("#qty-"+projectId).value)||1);
  const part=parts.find(p=>p.id===partId); if(!part) return toast("Add parts first");
  if(part.quantity<qty) return toast("Only "+part.quantity+" in stock");
  const {data,error}=await sb.from("project_parts").insert(
    {project_id:projectId,part_id:part.id,name:part.name,quantity:qty,price:part.price,needed:false}).select().single();
  if(error) return fail(error);
  const up=await sb.from("parts").update({quantity:part.quantity-qty}).eq("id",part.id);
  if(up.error) return fail(up.error);
  part.quantity-=qty; projectParts.push(data); toast("Part added, stock updated"); render(); };
window.returnPart = async id => { const pp=projectParts.find(x=>x.id===id); if(!pp) return;
  const {error}=await sb.from("project_parts").delete().eq("id",id);
  if(error) return fail(error);
  const part=parts.find(p=>p.id===pp.part_id);
  if(part){ await sb.from("parts").update({quantity:part.quantity+pp.quantity}).eq("id",part.id); part.quantity+=pp.quantity; }
  projectParts=projectParts.filter(x=>x.id!==id); toast("Returned to stock"); render(); };
window.needPart = async (e,projectId) => { e.preventDefault();
  const name=$("#need-"+projectId).value.trim(); if(!name) return;
  const qty=Math.max(1,Number($("#needqty-"+projectId).value)||1);
  const {data,error}=await sb.from("project_parts").insert(
    {project_id:projectId,name,quantity:qty,needed:true}).select().single();
  if(error) return fail(error); projectParts.push(data); render(); };
window.gotProjectPart = async id => { const pp=projectParts.find(x=>x.id===id); if(!pp) return;
  const {error}=await sb.from("project_parts").update({needed:false}).eq("id",id);
  if(error) return fail(error); pp.needed=false; toast("Nice, got it!"); render(); };
window.delProjectPart = async id => {
  const {error}=await sb.from("project_parts").delete().eq("id",id);
  if(error) return fail(error); projectParts=projectParts.filter(x=>x.id!==id); render(); };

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
  return titleRow("Fitness", `<span class="pill light">${weekCount} / 7 days</span>`) + `
  <div class="grid2">
    <div>
      <div class="panel-h"><h3>Exercise</h3><span class="muted">Last 7 days</span></div>
      <div class="card sage">
        <div class="big">${t.exercise_minutes} <small>minutes today</small></div>
        ${barChart(days.map(d=>({label:new Date(d+"T12:00:00").toLocaleDateString(undefined,{weekday:"narrow"}),
          value:fitOn(d).exercise_minutes||(fitOn(d).exercise?10:0),
          tip:dateLabel(d)+" · "+(fitOn(d).exercise?fitOn(d).exercise_minutes+" min":"no exercise")})))}
        <div class="week-row" style="margin-top:16px">${days.map(d=>`
          <div class="day ${fitOn(d).exercise?"done":""} ${d===todayStr()?"today":""}">
            ${new Date(d+"T12:00:00").toLocaleDateString(undefined,{weekday:"narrow"})}<br>${fitOn(d).exercise?"✓":"·"}</div>`).join("")}
        </div>
        <button class="pill ${t.exercise?"light":""}" style="width:100%;justify-content:center;margin-top:18px;min-height:56px;font-size:16px"
          onclick="toggleExercise()">${t.exercise?"✓ I did exercise today (tap to undo)":"I did exercise today"}</button>
        <form class="form" style="margin-top:12px" onsubmit="saveMinutes(event)">
          <div class="row">
            <label style="flex:1">Exercise minutes today
              <input type="number" id="exmin" min="0" value="${t.exercise_minutes}"></label>
            <button class="pill light" style="align-self:end;border:1px solid var(--line)">Save minutes</button>
          </div></form>
      </div>
      <div class="strip">
        <div><div class="muted">This week</div><div class="n">${weekCount} times</div></div>
        <div><div class="muted">This month</div><div class="n">${monthCount} times</div></div>
        <div><div class="muted">Total · streak</div><div class="n">${totalCount} · 🔥${streak()}</div></div>
      </div>
    </div>
    <div>
      <div class="panel-h"><h3>Water</h3><span class="muted">Goal ${goal} ml</span></div>
      <div class="info-grid">
        <div class="hero-dark" style="grid-row:span 2;min-height:252px">
          <span class="top"><span class="chip">💧</span>Water today</span>
          <span class="val">${waterPct}%</span>
          <span style="position:relative;z-index:1" class="muted">${t.water_ml} / ${goal} ml</span></div>
        ${infoCard("🏃","Exercise today",t.exercise?"Done ✓":"Not yet",t.exercise?100:0,"fitness")}
        ${infoCard("🔥","Streak",streak()+" days",Math.min(100,streak()*14),"fitness")}
        ${infoCard("📅","This week",weekCount+" times",weekCount/7*100,"fitness")}
        ${infoCard("🏆","Total",totalCount+" times",Math.min(100,totalCount*4),"fitness")}
      </div>
      <div class="card" style="margin-top:16px">
        <div class="panel-h"><h3>Add water</h3></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${[100,250,500].map(ml=>`<button class="pill" onclick="addWater(${ml})">＋ ${ml} ml</button>`).join("")}
          <button class="pill light" style="border:1px solid var(--line)" onclick="addWater(-250)">− 250 ml</button>
        </div>
        <form class="form" style="margin-top:14px" onsubmit="saveGoal(event)">
          <div class="row">
            <label style="flex:1">Daily goal (ml)<input type="number" id="goal" min="100" step="50" value="${goal}"></label>
            <button class="pill light" style="align-self:end;border:1px solid var(--line)">Save goal</button>
          </div></form>
      </div>
    </div>
  </div>`;
}
window.addWater = async ml => { const t=fitOn(todayStr());
  if(await saveFitness({water_ml:Math.max(0,t.water_ml+ml)})) render(); };
window.toggleExercise = async () => { const t=fitOn(todayStr());
  if(t.exercise && !confirm("Undo today's exercise? Logged minutes will be removed.")) return;
  if(await saveFitness(t.exercise?{exercise:false,exercise_minutes:0}:{exercise:true})) render(); };
window.saveMinutes = async e => { e.preventDefault();
  const m=Math.max(0,Number($("#exmin").value)||0);
  if(await saveFitness({exercise_minutes:m, exercise:m>0||fitOn(todayStr()).exercise})) { toast("Saved"); render(); } };
window.saveGoal = async e => { e.preventDefault();
  const g=Math.max(100,Number($("#goal").value)||2000);
  const {error}=await sb.from("profiles").update({water_goal_ml:g}).eq("id",user.id);
  if(error) return fail(error); profile.water_goal_ml=g; toast("Goal saved"); render(); };

/* ---------------- Settings ---------------- */
function viewSettings(){
  return titleRow("Settings") + `
  <div class="grid2">
    <div class="card"><div class="panel-h"><h3>Profile</h3></div>
      <form class="form" onsubmit="saveSettings(event)">
        <label>Your name<input type="text" id="sname" value="${esc(profile.name||"")}" placeholder="Your name"></label>
        <label>Age<input type="number" id="sage" min="5" max="120" inputmode="numeric" value="${profile.age??""}" placeholder="Your age"></label>
        <label>Money currency symbol<input type="text" id="scur" value="${esc(profile.currency||"$")}" maxlength="4"></label>
        <label>Hackatime ID or API key
          <input type="password" id="shack" value="${esc(profile.hackatime_key||"")}" placeholder="Paste ID or key (stays private)">
        </label>
        <p class="muted">Your Hackatime key is stored in your own database row and is never included in backups.</p>
        <button class="pill" style="justify-content:center">Save settings</button>
      </form></div>
    <div style="display:grid;gap:16px">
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
      <div class="card"><div class="panel-h"><h3>Account</h3></div>
        <button class="pill light" style="border:1px solid var(--line)" onclick="signOut()">Sign out</button>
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
  let {error}=await sb.from("profiles").update(patch).eq("id",user.id);
  if(error){ const noAge={...patch}; delete noAge.age;
    ({error}=await sb.from("profiles").update(noAge).eq("id",user.id)); }
  if(error) return fail(error); Object.assign(profile,patch); toast("Settings saved");
  hacka=null; if(profile.hackatime_key) loadHackatime(); render(); };
window.signOut = async () => { stopSnake(); await sb.auth.signOut(); };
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
    if(!confirm("Import this backup? It adds rows to your current data.")) return;
    const strip=rows=>(rows||[]).map(({id,user_id,created_at,...r})=>r);
    if(d.bank?.length) await sb.from("bank_transactions").insert(strip(d.bank));
    if(d.parts?.length) await sb.from("parts").insert(strip(d.parts));
    if(d.fitness?.length) await sb.from("fitness_logs").upsert(strip(d.fitness),{onConflict:"user_id,log_date"});
    toast("Backup imported"); loadAll();
  }catch(err){ fail(err); } };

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
  if(!game) return titleRow("Games") + `<div class="games-grid">${GAMES.map(([id,ic,name])=>`
    <button class="game-card" onclick="openGame('${id}')"><div class="ic">${ic}</div>
    <div class="name">${name}</div><div class="muted">${scores[id]!==undefined?"Best: "+scores[id]:"No score yet"}</div></button>`).join("")}</div>`;
  const name=GAMES.find(g=>g[0]===game)[2];
  const body={memory:gameMemory,tictactoe:gameTTT,snake:gameSnake,"2048":game2048,mines:gameMines,math:gameMath}[game]();
  return titleRow(name,`<button class="pill light" onclick="openGame(null)">← All games</button>`) +
    `<div class="card" style="max-width:640px;margin:0 auto">${body}</div>`;
}
window.openGame = id => { stopSnake(); game=id; resetGameState(); render(); };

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
  <div class="board" style="grid-template-columns:repeat(4,52px)">${(G.cards||[]).map((c,i)=>
    `<button class="cell ${c.done?"dark":""}" onclick="flipCard(${i})">${c.open||c.done?c.ic:"?"}</button>`).join("")}</div>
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
  <div class="board" style="grid-template-columns:repeat(3,64px)">${(G.board||[]).map((c,i)=>
    `<button class="cell" style="width:64px;height:64px;font-size:28px" onclick="tttPlay(${i})">${c}</button>`).join("")}</div>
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
  <div style="text-align:center;margin-top:12px"><canvas id="snakeCanvas" class="game" width="360" height="360"></canvas></div>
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
  <div class="board" style="grid-template-columns:repeat(4,64px)">${(G.grid||[]).map(v=>
    `<div class="cell" style="width:64px;height:64px;background:${colors[v]||"#111"};color:${v>=32?"#fff":"#141414"};font-size:${v>=1000?17:22}px">${v||""}</div>`).join("")}</div>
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
  <div class="board" style="grid-template-columns:repeat(9,38px);gap:4px">${Array.from({length:81},(_,i)=>{
    const open=G.open&&G.open.has(i), flag=G.flags&&G.flags.has(i);
    const label=open?(G.mines.has(i)?"💣":(mineCount(i)||"")):(flag?"🚩":"");
    return `<button class="cell" style="width:38px;height:38px;font-size:15px;border-radius:9px;${open?"background:#fff;border:1px solid var(--line)":""}"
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
      <input type="number" id="mathAns" autocomplete="off" placeholder="Your answer">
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
