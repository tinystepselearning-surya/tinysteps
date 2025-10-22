import { auth } from "/shared/firebase-init.js";
import { signOut } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js";
import { mountRoleGuard } from "/shared/guard.js";

const $ = (s, r=document)=>r.querySelector(s);
$('#signOutBtn')?.addEventListener('click', async ()=> { await signOut(auth); location.href="/admin/login.html"; });

const welcome = $('#welcome');
const progressList = $('#progressList');
const scheduleList = $('#scheduleList');

function setList(el, items){ el.textContent=""; items.forEach(x=>{ const li=document.createElement('li'); li.textContent=x; el.appendChild(li);}); if(!items.length) el.textContent="Nothing yet."; }

mountRoleGuard({
  allow: ["parent", "admin"],
  onReady: ({ user, role }) => {
    welcome.textContent = `Welcome ${user.displayName || user.email} (${role})`;
    setList(progressList, ["CVC blending ✅", "Digraphs: ch, sh → in progress"]);
    setList(scheduleList, ["Tue 5:00 PM – Phonics", "Thu 6:15 PM – Reading"]);
  },
  onBlocked: () => { location.href="/admin/login.html"; }
});

