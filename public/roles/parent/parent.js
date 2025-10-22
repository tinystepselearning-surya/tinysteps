import { auth } from "/shared/firebase-init.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-functions.js";
import { mountRoleGuard } from "/shared/guard.js";

const functions = getFunctions(undefined, "asia-south1");
const listKids = httpsCallable(functions, "parentListKids");
const addKid   = httpsCallable(functions, "parentAddKid");

const kidsSelect = document.getElementById("kidsSelect");
const addBtn = document.getElementById("addKidBtn");

function renderKids(items){
  kidsSelect.innerHTML = "";
  if (!items.length){
    const opt = document.createElement("option");
    opt.textContent = "No kids yet";
    opt.value = "";
    kidsSelect.appendChild(opt);
    kidsSelect.disabled = true;
    return;
  }
  kidsSelect.disabled = false;
  items.forEach(k=>{
    const opt = document.createElement("option");
    opt.value = k.id;
    opt.textContent = k.displayName;
    kidsSelect.appendChild(opt);
  });
}

mountRoleGuard({
  allow: ["parent","admin"],
  onReady: async ({ user }) => {
    const { data } = await listKids({ parentUid: user.uid });
    renderKids(data || []);
  }
});

// Add kid (simple)
addBtn?.addEventListener("click", async ()=>{
  const name = prompt("Kid name?");
  if (!name) return;
  const parentUid = auth.currentUser?.uid;
  await addKid({ parentUid, displayName: name });
  const { data } = await listKids({ parentUid });
  renderKids(data || []);
});
