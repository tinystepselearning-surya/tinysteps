<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Tiny Steps — Admin</title>

  <!-- Keep admin pages out of search results -->
  <meta name="robots" content="noindex, nofollow" />
  <!-- Avoid caching sensitive admin UI -->
  <meta http-equiv="Cache-Control" content="no-store" />
  <meta name="color-scheme" content="light dark" />

  <link rel="stylesheet" href="/admin/admin.css" />
  <link rel="icon" href="/favicon.ico"/>
</head>
<body>

  <noscript>
    <div style="padding:12px;background:#fee;border:1px solid #fbb;color:#900;margin:12px;border-radius:8px;">
      JavaScript is required for the Tiny Steps admin.
    </div>
  </noscript>

  <header class="topbar">
    <div class="brand">
      <div class="logo-circle">TS</div>
      <strong>Tiny Steps Admin</strong>
    </div>
    <div class="row gap">
      <!-- Light mode toggle (optional; JS handles if present) -->
      <button id="darkToggle" class="btn ghost" aria-pressed="false" title="Toggle light mode">☀︎</button>
      <!-- Inline fallback so sign-out still works even if listeners fail -->
<button id="signOutBtn" class="btn ghost">Sign out</button>
    </div>
  </header>

  <main class="wrap">
    <!-- Quick stats -->
    <section class="grid-3">
      <div class="card stat">
        <div class="muted">Total users</div>
        <div id="statTotal" class="stat-num">0</div>
      </div>
      <div class="card stat">
        <div class="muted">Teachers</div>
        <div id="statTeachers" class="stat-num">0</div>
      </div>
      <div class="card stat">
        <div class="muted">Parents</div>
        <div id="statParents" class="stat-num">0</div>
      </div>
    </section>

    <!-- Create user -->
    <section class="card">
      <div class="card-head">
        <h2 style="margin:0;">Create user</h2>
      </div>
      <form id="createUserForm" class="form-grid" autocomplete="off">
        <label>Name
  <input name="displayName" class="input" autocomplete="name" required />
</label>

<label>Email
  <input name="email" type="email" class="input" autocomplete="email" required />
</label>

<label>Username (optional)
  <input
    name="username"
    class="input"
    placeholder="e.g. ved.r"
    pattern="^(?!.*\.\.)[a-z0-9](?:[a-z0-9._]{1,18})[a-z0-9]$"
    title="3–20 characters. Use lowercase letters, numbers, dot, or underscore. No leading/trailing dot and no double dots."
    inputmode="latin"
    autocapitalize="none"
    spellcheck="false"
  />
</label>

<label>Password
  <input name="password" type="password" class="input" autocomplete="new-password" required />
</label>

<label>Role
  <select name="role" class="input" required>
    <option>admin</option>
    <option>rm</option>
    <option>teacher</option>
    <option>parent</option>
    <option>kid</option>
  </select>
</label>

<label>Phone
  <input name="phone" class="input" placeholder="+91..." autocomplete="tel" inputmode="tel" />
</label>

<label>Date of Birth
  <input name="dob" class="input" type="date" autocomplete="bday" />
</label>


        <div style="grid-column:1 / -1" class="row gap">
          <button class="btn primary" type="submit">Create user</button>
          <span id="createStatus" class="muted" aria-live="polite"></span>
        </div>
      </form>
    </section>

    <!-- Users list -->
    <section class="card">
      <div class="card-head">
        <h2 style="margin:0;">Users</h2>
      </div>

      <div class="row gap" style="margin-bottom:12px;">
        <input id="searchInput" class="input" placeholder="Search name or email…" />
        <select id="roleFilter" class="input" style="max-width:220px;">
          <option value="">All roles</option>
          <option>admin</option>
          <option>rm</option>
          <option>teacher</option>
          <option>parent</option>
          <option>kid</option>
        </select>
        <button id="refreshBtn" class="btn ghost">Refresh</button>
      </div>

      <div class="table-wrap">
        <table class="table" id="usersTable" aria-live="polite">
          <thead>
  <tr>
    <th>Name</th>
    <th>Email</th>
    <th>Username</th> <!-- NEW -->
    <th>Role</th>
    <th>Phone</th>
    <th>DOB</th>
    <th>Status</th>
    <th>Actions</th>
  </tr>
</thead>
<tbody id="usersTbody">
  <tr><td colspan="8" class="muted">Loading…</td></tr> <!-- 7 → 8 -->
</tbody>

        </table>
      </div>

      <footer class="table-foot">
        <button id="prevPage" class="btn ghost" disabled>Prev</button>
        <span id="pageInfo" class="muted">Page 1</span>
        <button id="nextPage" class="btn ghost" disabled>Next</button>
      </footer>
    </section>
  </main>

  <!-- Modal: Set role -->
  <dialog id="roleModal" class="modal">
    <form method="dialog" class="modal-card" id="roleForm">
      <h3 style="margin-top:0;">Set role</h3>
      <p id="roleUserEmail" class="muted"></p>
      <select id="roleSelect" class="input" required>
        <option>admin</option>
        <option>rm</option>
        <option>teacher</option>
        <option>parent</option>
        <option>kid</option>
      </select>
      <menu class="row gap" style="margin-top:12px;">
        <button value="cancel" class="btn ghost">Cancel</button>
        <button id="roleSave" value="default" class="btn primary">Save</button>
      </menu>
    </form>
  </dialog>

  <!-- Modal: Edit profile (displayName, phone, dob) -->
  <dialog id="editModal" class="modal">
    <form method="dialog" class="modal-card" id="editForm">
      <h3 style="margin-top:0;">Edit profile</h3>
      <p id="editUserEmail" class="muted"></p>
      <label>Name
        <input id="editName" class="input" />
      </label>
      <label>Phone
        <input id="editPhone" class="input" placeholder="+91..." />
      </label>
      <label>Date of Birth
        <input id="editDob" class="input" type="date" />
      </label>
      <menu class="row gap" style="margin-top:12px;">
        <button value="cancel" class="btn ghost">Cancel</button>
        <button id="editSave" value="default" class="btn primary">Save</button>
      </menu>
    </form>
  </dialog>

  <!-- Toast -->
  <div id="toast" class="toast" role="status" aria-live="polite"></div>

  <!-- IMPORTANT: load only admin.js (no legacy service.js) -->
  <script type="module" src="/admin/admin.js"></script>
</body>
</html>
