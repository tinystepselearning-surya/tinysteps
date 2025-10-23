// Parent Glimpse — reads sample dashboards and auto-switches to live when role=parent

import { app, auth } from "/shared/firebase-init.js";
import {
  GoogleAuthProvider, signInWithPopup, signOut,
  onAuthStateChanged, getIdTokenResult, onIdTokenChanged
} from "https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js";
import {
  getFirestore, collection, getDocs
} from "https://www.gstatic.com/firebasejs/11.0.1/firebase-firestore.js";

const db = getFirestore(app);

// ---------- tiny helpers ----------
const $ = (q) => document.querySelector(q);
const li = (t, cls) => { const x=document.createElement("li"); if(cls) x.className=cls; x.textContent=t; return x; };

function renderAuthBox(user){
  const box = $("#authBox");
  box.innerHTML = "";
  const btn = document.createElement("button");
  btn.className = "btn";

  if (user){
    const who = document.createElement("span");
    who.textContent = user.email || user.displayName || "Signed in";
    who.style.marginRight = "8px";
    box.appendChild(who);

    btn.textContent = "Sign out";
    btn.onclick = () => signOut(auth);
  }else{
    btn.textContent = "Continue with Google";
    btn.onclick = async () => { await signInWithPopup(auth, new GoogleAuthProvider()); };
  }
  box.appendChild(btn);
}

async function checkRoleAndMaybeRedirect(user){
  if (!user) return;
  const token = await getIdTokenResult(user, true);
  const role = token.claims.role || null;
  if (role === "parent") window.location.assign("/roles/parent/");
}

$("#btnRefreshRole")?.addEventListener("click", async ()=>{
  if (auth.currentUser) await checkRoleAndMaybeRedirect(auth.currentUser);
});

// ---------- Firestore reads ----------
async function readDocs(path){
  const snap = await getDocs(collection(db, ...path.split("/")));
  const out = [];
  snap.forEach(d => out.push({ id: d.id, ...d.data() }));
  return out;
}

async function loadPhonics(){
  const items = await readDocs("samples/glimpse/phonics");
  const labels = items.map(x=>x.title);
  const values = items.map(x=>Number(x.percent||0));

  // Chart
  const ctx = document.getElementById("chartPhonics").getContext("2d");
  new Chart(ctx, {
    type: "doughnut",
    data: { labels, datasets: [{ data: values }] },
    options: { plugins:{ legend:{ position:"bottom" } }, cutout: "60%" }
  });

  // List
  const ul = $("#listPhonics"); ul.innerHTML = "";
  if (!items.length) ul.appendChild(li("No sample data yet","muted"));
  items.forEach(x => ul.appendChild(li(`${x.title}: ${x.percent}%`)));
}

async function loadGrammar(){
  const items = await readDocs("samples/glimpse/grammar");
  items.sort((a,b)=>Number(b.score||0)-Number(a.score||0));
  const labels = items.map(x=>x.title);
  const values = items.map(x=>Number(x.score||0));

  const ctx = document.getElementById("chartGrammar").getContext("2d");
  new Chart(ctx, {
    type: "bar",
    data: { labels, datasets: [{ label:"Score", data: values }] },
    options: {
      indexAxis: "y",
      scales: { x: { suggestedMin: 0, suggestedMax: 100, ticks: { stepSize: 10 } } },
      plugins: { legend: { display:false } }
    }
  });

  const ul = $("#listGrammar"); ul.innerHTML = "";
  if (!items.length) ul.appendChild(li("No sample data yet","muted"));
  items.forEach(x => ul.appendChild(li(`${x.title}: ${x.score}/100`)));
}

async function loadSpeaking(){
  const items = await readDocs("samples/glimpse/publicSpeaking");
  const labels = items.map(x=>x.title);
  const values = items.map(x=>Number(x.score||0));

  const ctx = document.getElementById("chartSpeaking").getContext("2d");
  new Chart(ctx, {
    type: "radar",
    data: { labels, datasets: [{ label:"Confidence", data: values, pointRadius: 3 }] },
    options: {
      scales: { r: { suggestedMin: 0, suggestedMax: 10, ticks: { stepSize: 2 } } },
      plugins: { legend: { display:false } }
    }
  });

  const ul = $("#listSpeaking"); ul.innerHTML = "";
  if (!items.length) ul.appendChild(li("No sample data yet","muted"));
  items.forEach(x => ul.appendChild(li(`${x.title}: ${x.score}/10`)));
}

// ---------- lifecycle ----------
onAuthStateChanged(auth, async (user)=>{
  renderAuthBox(user);

  if (!user){
    $("#listPhonics").innerHTML = "<li class='muted'>Sign in to preview</li>";
    $("#listGrammar").innerHTML = "<li class='muted'>Sign in to preview</li>";
    $("#listSpeaking").innerHTML = "<li class='muted'>Sign in to preview</li>";
    return;
  }

  await Promise.all([loadPhonics(), loadGrammar(), loadSpeaking()]);
  await checkRoleAndMaybeRedirect(user);
});

onIdTokenChanged(auth, async (user)=>{
  if (user) await checkRoleAndMaybeRedirect(user);
});
