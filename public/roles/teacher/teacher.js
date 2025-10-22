import { auth } from "/shared/firebase-init.js";
import { signOut } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js";
import { mountRoleGuard } from "/shared/guard.js";

const $ = (s, r=document)=>r.querySelector(s);
$('#signOutBtn')?.addEventListener('click', async ()=> { await signOut(auth); location.href="/admin/login.html"; });

const welcome = $('#welcome');
const classesList = $('#classesList');
const reviewsList = $('#reviewsList');

function setList(el, items){ el.textContent=""; items.forEach(x=>{ const li=document.createElement('li'); li.textContent=x; el.appendChild(li);}); if(!items.length) el.textContent="Nothing yet."; }

mountRoleGuard({
  allow: ["teacher", "admin"],
  onReady: ({ user, role }) => {
    welcome.textContent = `Welcome ${user.displayName || user.email} (${role})`;
    setList(classesList, ["3:00–3:35 SATPIN (Aadya)", "4:00–4:40 Blends (Ved)"]);
    setList(reviewsList, ["Worksheet: DIGRAPHS (Riya)", "Pronunciation Day 7 (Nish)"]);
  },
  onBlocked: () => { location.href="/admin/login.html"; }
});

