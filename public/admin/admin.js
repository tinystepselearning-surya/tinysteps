// Tiny Steps — Admin front-end (HTML/JS/CSS only, modular SDK via CDN)


function button(label){ const b=document.createElement('button'); b.className='btn ghost'; b.textContent=label; return b; }
function escapeHtml(s){ return s.replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c])); }


$('#refreshBtn')?.addEventListener('click', refreshUsers);
$('#searchInput')?.addEventListener('input', ()=> renderTable(currUsers));
$('#roleFilter')?.addEventListener('change', ()=> renderTable(currUsers));


$('#prevPage')?.addEventListener('click', async ()=>{ /* Optional: implement server-side paging back */ });
$('#nextPage')?.addEventListener('click', async ()=>{
if (!nextToken) return; pageToken = nextToken; currUsers = await fetchUsers(pageToken); renderTable(currUsers); updatePager();
});


function updatePager(){
$('#prevPage').disabled = true; // keeping simple for now
$('#nextPage').disabled = !nextToken;
$('#pageInfo').textContent = nextToken ? 'More available' : 'End';
}


async function refreshUsers(){
$('#usersTbody').innerHTML = '<tr><td colspan="5" class="muted">Loading…</td></tr>';
pageToken = null; currUsers = await fetchUsers(null); renderTable(currUsers); updatePager();
}


// —— Actions: role, reset PW, disable ——
function openRoleModal(user){
$('#roleUserEmail').textContent = user.email || '';
$('#roleSelect').value = user.role || 'parent';
roleModal._uid = user.uid; roleModal.showModal();
}
$('#roleSave')?.addEventListener('click', async (e)=>{
e.preventDefault();
const uid = roleModal._uid; const role = $('#roleSelect').value;
try{
const callable = httpsCallable(functions, 'adminSetRole');
await callable({ uid, role });
toast('Role updated'); roleModal.close(); await refreshUsers();
}catch(err){ toast(err.message||'Failed'); }
});


async function resetPassword(user){
try{
await sendPasswordResetEmail(auth, user.email);
toast('Password reset email sent');
}catch(err){ toast(err.message||'Failed to send reset'); }
}


async function toggleDisable(user){
try{
const callable = httpsCallable(functions, 'adminDisableUser');
await callable({ uid: user.uid, disabled: !user.disabled });
toast(user.disabled ? 'User enabled' : 'User disabled');
await refreshUsers();
}catch(err){ toast(err.message||'Failed to toggle'); }
}


// Kick things off
refreshUsers().catch(e=> console.error(e));
