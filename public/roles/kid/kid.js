import { auth } from "/shared/firebase-init.js";
import { signOut } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js";
import { mountRoleGuard } from "/shared/guard.js";

const $ = (s, r=document)=>r.querySelector(s);
$('#signOutBtn')?.addEventListener('click', async ()=> {
  await signOut(auth);
  location.href = "/roles/login.html?role=kid&next=%2Froles%2Fkid%2F";
});

const welcome = $('#welcome');
const gamesList = $('#gamesList');
const badge = $('#badge');

function setList(el, items){ el.textContent=""; items.forEach(x=>{ const li=document.createElement('li'); li.textContent=x; el.appendChild(li);}); if(!items.length) el.textContent="Nothing yet."; }

mountRoleGuard({
  allow: ["kid", "admin"],
  onReady: ({ user, role }) => {
    welcome.textContent = `Welcome ${user.displayName || user.email} (${role})`;
    setList(gamesList, ["Balloon Pop 🎈", "Treasure Hunt 🏴‍☠️", "Sound Match 🎧"]);
    badge.textContent = "Sunshine Starter ☀️";
  },
  onBlocked: () => {
    location.href = "/roles/login.html?role=kid&next=%2Froles%2Fkid%2F";
  }
});

