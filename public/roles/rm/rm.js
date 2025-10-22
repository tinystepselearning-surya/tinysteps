import { auth } from "/shared/firebase-init.js";
import { signOut } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js";
import { mountRoleGuard } from "/shared/guard.js";

const $ = (s, r=document)=>r.querySelector(s);
const welcome = $('#welcome');
const leadsList = $('#leadsList');
const followupsList = $('#followupsList');

$('#signOutBtn')?.addEventListener('click', async ()=> { await signOut(auth); location.href="/admin/login.html"; });

function setList(ul, items){
  ul.textContent = "";
  if (!items.length) { ul.textContent = "Nothing yet."; return; }
  items.forEach(t=>{
    const li = document.createElement('li');
    li.textContent = t;
    ul.appendChild(li);
  });
}

mountRoleGuard({
  allow: ["rm", "admin"], // admins can see everything
  onReady: ({ user, role }) => {
    welcome.textContent = `Welcome ${user.displayName || user.email} (${role})`;
    // TODO: Replace with Firestore reads for real data
    setList(leadsList, ["Akhil — Demo booked", "Richa — Call back 6pm", "Suresh — Needs fee details"]);
    setList(followupsList, ["Nikita (Parent)", "Vedaaryan (Lead)", "Zoya (Parent)"]);
  },
  onBlocked: (why) => {
    welcome.textContent = why === "unauthenticated" ? "Please sign in." : "Access denied.";
    setTimeout(()=> location.href="/admin/login.html", 800);
  }
});

