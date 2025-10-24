// functions/src/index.ts
import * as admin from "firebase-admin";
import { onCall, HttpsError } from "firebase-functions/v2/https";

if (!admin.apps.length) admin.initializeApp();

const REGION = "asia-south1";
const USERS_COLLECTION = "users";
const USERNAMES_COLLECTION = "usernames";
const db = admin.firestore();

/* ============================== Helpers ============================== */

async function ensureIsAdmin(uid?: string | null) {
  if (!uid) throw new HttpsError("unauthenticated", "Sign in required.");
  const u = await admin.auth().getUser(uid);
  const role = (u.customClaims as any)?.role;
  if (role !== "admin") throw new HttpsError("permission-denied", "Admins only.");
}

function normalizeEmail(email?: string | null) {
  if (!email) return null;
  return String(email).trim().toLowerCase();
}

function validateUsername(username?: string | null) {
  if (!username) return null;
  const u = String(username).trim().toLowerCase();
  // 3–20 chars; letters, numbers, underscore, dot; first/last alnum; no consecutive dots
  const re = /^(?!.*\.\.)[a-z0-9](?:[a-z0-9._]{1,18})[a-z0-9]$/;
  if (!re.test(u)) {
    throw new HttpsError(
      "invalid-argument",
      "Invalid username. Use 3–20 chars: a–z, 0–9, dot, underscore. No leading/trailing dots, no double dots."
    );
  }
  const reserved = new Set(["admin", "support", "help", "teacher", "parent", "kid", "rm", "system", "api"]);
  if (reserved.has(u)) {
    throw new HttpsError("already-exists", "That username is reserved.");
  }
  return u;
}

async function userToDTO(u: admin.auth.UserRecord) {
  const snap = await db.doc(`${USERS_COLLECTION}/${u.uid}`).get();
  const data = snap.exists ? (snap.data() || {}) : {};
  const claims = (u.customClaims as any) || {};
  return {
    uid: u.uid,
    email: u.email ?? null,
    displayName: u.displayName ?? null,
    role: claims.role ?? data.role ?? null,
    phone: data.phone ?? u.phoneNumber ?? null,
    dob: data.dob ?? null,
    disabled: !!u.disabled,
    username: data.username ?? null,
  };
}

/* ============================== Admin: Create User (with optional username) ============================== */

export const adminCreateUser = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  await ensureIsAdmin(req.auth?.uid);

  const {
    displayName,
    email,
    password,
    role = "parent",
    phone = null,
    dob = null,
    username, // optional
  } = req.data || {};

  if (!email || !password) {
    throw new HttpsError("invalid-argument", "email and password are required.");
  }

  const normalizedUsername = validateUsername(username);
  const emailLc = normalizeEmail(email);

  // If username provided, do atomic reservation + create in a transaction.
  const newUser = await (async () => {
    if (!normalizedUsername) {
      // No username — simple path
      return await admin.auth().createUser({
        email,
        password,
        displayName: (displayName || "").trim() || undefined,
      });
    }

    const usernameRef = db.doc(`${USERNAMES_COLLECTION}/${normalizedUsername}`);

    return await db.runTransaction(async (tx) => {
      const taken = await tx.get(usernameRef);
      if (taken.exists) throw new HttpsError("already-exists", "Username is taken.");

      // Create user first
      const created = await admin.auth().createUser({
        email,
        password,
        displayName: (displayName || "").trim() || undefined,
      });

      // Reserve mapping
      tx.set(usernameRef, {
        uid: created.uid,
        email: emailLc,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      // Create profile with username mirrored
      tx.set(
        db.doc(`${USERS_COLLECTION}/${created.uid}`),
        {
          phone,
          dob,
          role,
          username: normalizedUsername || null,
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      return created;
    });
  })();

  // Set role and force token refresh so clients see claims immediately
  await admin.auth().setCustomUserClaims(newUser.uid, { role });
  await admin.auth().revokeRefreshTokens(newUser.uid);

  // Ensure profile exists (also mirrors username when none was provided)
  await db.doc(`${USERS_COLLECTION}/${newUser.uid}`).set(
    {
      phone,
      dob,
      role,
      username: normalizedUsername || null,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  return await userToDTO(await admin.auth().getUser(newUser.uid));
});

/* ============================== Login helper: username → email ============================== */

export const resolveUsername = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  const { identifier } = req.data || {};
  if (!identifier) throw new HttpsError("invalid-argument", "identifier required.");

  const looksLikeEmail = String(identifier).includes("@");
  if (looksLikeEmail) return { email: String(identifier).trim() };

  const uname = validateUsername(identifier);
  const doc = await db.doc(`${USERNAMES_COLLECTION}/${uname}`).get();
  if (!doc.exists) throw new HttpsError("not-found", "No such username.");
  const data = doc.data() || {};
  return { email: data.email || null };
});

/* ============================== Parent ↔ Kids ============================== */

export const parentAddKid = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  const caller = req.auth?.uid || null;
  if (!caller) throw new HttpsError("unauthenticated", "Sign in required.");

  const { parentUid, kidId, displayName, dob } = req.data || {};
  if (!parentUid || !displayName) throw new HttpsError("invalid-argument", "parentUid and displayName required.");
  if (caller !== parentUid) await ensureIsAdmin(caller); // only admin can add kids for others

  const id = kidId || admin.firestore().collection("_").doc().id;
  const kidRef = db.doc(`families/${parentUid}/kids/${id}`);
  await kidRef.set(
    {
      displayName: String(displayName).trim(),
      dob: dob || null,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
  return { kidId: id };
});

export const parentListKids = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  const caller = req.auth?.uid || null;
  if (!caller) throw new HttpsError("unauthenticated", "Sign in required.");
  const { parentUid } = req.data || {};
  if (!parentUid) throw new HttpsError("invalid-argument", "parentUid required.");
  if (caller !== parentUid) await ensureIsAdmin(caller);

  const qs = await db.collection(`families/${parentUid}/kids`).orderBy("displayName").get();
  return qs.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
});

/* ============================== Admin: Users (list/role/disable/update) ============================== */

export const adminListUsers = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  await ensureIsAdmin(req.auth?.uid);
  const { pageToken = undefined } = req.data || {};

  const page = await admin.auth().listUsers(1000, pageToken);
  const users = await Promise.all(page.users.map(userToDTO));

  return {
    users,
    nextPageToken: page.pageToken ?? null,
  };
});

export const adminSetRole = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  await ensureIsAdmin(req.auth?.uid);
  const { uid, role } = req.data || {};
  if (!uid || !role) throw new HttpsError("invalid-argument", "uid and role are required.");

  await admin.auth().setCustomUserClaims(uid, { role });
  await admin.auth().revokeRefreshTokens(uid); // force clients to refresh tokens
  await db.doc(`${USERS_COLLECTION}/${uid}`).set(
    { role, updatedAt: admin.firestore.FieldValue.serverTimestamp() },
    { merge: true }
  );

  return await userToDTO(await admin.auth().getUser(uid));
});

export const adminDisableUser = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  await ensureIsAdmin(req.auth?.uid);
  const { uid, disabled } = req.data || {};
  if (!uid || typeof disabled !== "boolean") {
    throw new HttpsError("invalid-argument", "uid and disabled(boolean) are required.");
  }
  await admin.auth().updateUser(uid, { disabled });
  await admin.auth().revokeRefreshTokens(uid); // signs out disabled users eventually

  return await userToDTO(await admin.auth().getUser(uid));
});

export const adminUpdateProfile = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  await ensureIsAdmin(req.auth?.uid);
  const { uid, displayName, phone, dob } = req.data || {};
  if (!uid) throw new HttpsError("invalid-argument", "uid required.");

  if (typeof displayName === "string") {
    const safe = displayName.trim();
    await admin.auth().updateUser(uid, { displayName: safe || undefined });
  }

  const patch: Record<string, unknown> = { updatedAt: admin.firestore.FieldValue.serverTimestamp() };
  if (typeof phone === "string") patch.phone = phone.trim() || null;
  if (typeof dob === "string" || dob === null) patch.dob = dob || null;

  await db.doc(`${USERS_COLLECTION}/${uid}`).set(patch, { merge: true });

  return await userToDTO(await admin.auth().getUser(uid));
});

/* ============================== Optional helpers ============================== */

export const adminCheckUsername = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  await ensureIsAdmin(req.auth?.uid);
  const uname = validateUsername(req.data?.username);
  if (!uname) throw new HttpsError("invalid-argument", "username required.");
  const snap = await db.doc(`${USERNAMES_COLLECTION}/${uname}`).get();
  return { available: !snap.exists };
});

export const adminDeleteUser = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  await ensureIsAdmin(req.auth?.uid);
  const { uid } = req.data || {};
  if (!uid) throw new HttpsError("invalid-argument", "uid required.");

  // find mapping
  const mapping = await db.collection(USERNAMES_COLLECTION).where("uid", "==", uid).limit(1).get();

  await db.runTransaction(async (tx) => {
    if (!mapping.empty) tx.delete(mapping.docs[0].ref);
    tx.delete(db.doc(`${USERS_COLLECTION}/${uid}`));
  });

  await admin.auth().deleteUser(uid);
  return { ok: true };
});

/* ============================== Seeder (admin-only) ============================== */

type RoleSeed = "rm" | "teacher" | "parent";
const DEFAULT_PASSWORD = "suryaa";

function emailFor(kind: RoleSeed | "kid", i: number) {
  const pad = (n: number, z = 2) => String(n).padStart(z, "0");
  if (kind === "rm") return `rm${i}@tinystepslearning.com`;
  if (kind === "teacher") return `teacher${pad(i)}@tinystepslearning.com`;
  if (kind === "parent") return `parent${pad(i)}@example.test`;
  return `kid${pad(i)}@example.test`;
}

const FIRST = ["Aarav","Diya","Vivaan","Anaya","Ishaan","Mira","Advika","Kabir","Aanya","Reyansh","Riya","Arjun","Sara","Vihaan","Aadhya","Ayesha","Ayan","Kyra","Rudra","Tara","Nikhil","Myra","Dev","Ira","Aarohi","Naira","Ishan","Esha","Reva","Neil","Rohan","Zara","Samar","Kiara","Ansh","Sia","Dhruv","Anika","Anvit","Pari"];
const LAST  = ["Sharma","Verma","Iyer","Nair","Menon","Kulkarni","Patel","Mehta","Kapoor","Reddy","Rao","Saxena","Chatterjee","Gupta","Bose","Mukherjee","Das","Pillai","Khan","Singh","Kaur","Bhat","Shetty","Naidu","Gowda","Banerjee","Roy","Ghosh","Agarwal","Srivastava"];

function pickName(seed: number) {
  const f = FIRST[seed % FIRST.length];
  const l = LAST[Math.floor(seed / 3) % LAST.length];
  return `${f} ${l}`;
}

async function ensureAuthUser(email: string, displayName: string, role: RoleSeed, password = DEFAULT_PASSWORD) {
  let user: admin.auth.UserRecord | null = null;
  try {
    user = await admin.auth().getUserByEmail(email);
  } catch {
    user = await admin.auth().createUser({ email, password, displayName, emailVerified: true });
  }
  const claims = (await admin.auth().getUser(user.uid)).customClaims || {};
  if (claims["role"] !== role) {
    await admin.auth().setCustomUserClaims(user.uid, { ...claims, role });
    await admin.auth().revokeRefreshTokens(user.uid);
  }
  await db.doc(`${USERS_COLLECTION}/${user.uid}`).set({
    uid: user.uid,
    email,
    displayName,
    role,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  }, { merge: true });
  return user.uid;
}

export const seedDemoData = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  await ensureIsAdmin(req.auth?.uid);

  const rmCount = 4;
  const teacherCount = 10;    // teacher01..teacher10
  const parentCount = 50;     // parent01..parent50
  const kidCount = 70;        // kid01..kid70

  // 1) Create RMs
  const rmUids: string[] = [];
  for (let i = 1; i <= rmCount; i++) {
    rmUids.push(await ensureAuthUser(
      emailFor("rm", i),
      `RM ${pickName(i)}`,
      "rm"
    ));
  }

  // 2) Create Teachers
  const teacherUids: string[] = [];
  for (let i = 1; i <= teacherCount; i++) {
    teacherUids.push(await ensureAuthUser(
      emailFor("teacher", i),
      `Teacher ${pickName(100 + i)}`,
      "teacher"
    ));
  }

  // 3) Create Parents
  const parentUids: string[] = [];
  for (let i = 1; i <= parentCount; i++) {
    parentUids.push(await ensureAuthUser(
      emailFor("parent", i),
      `Parent ${pickName(200 + i)}`,
      "parent"
    ));
  }

  // 4) Create Kids (Firestore only) and map:
  //    - Parents: 1–4 kids each (pattern cycles)
  //    - Teachers & RMs: round-robin
  const batch = db.batch();
  const assignedCount: Record<string, number> = {};
  parentUids.forEach(p => assignedCount[p] = 0);
  let pIndex = 0;

  const pickParent = () => {
    // parent #0 gets 1 kid, #1 gets 2 kids, #2 gets 3 kids, #3 gets 4 kids, then repeat…
    for (let loops = 0; loops < parentUids.length * 2; loops++) {
      const p = parentUids[pIndex % parentUids.length];
      const cap = (pIndex % 4) + 1; // 1..4
      if (assignedCount[p] < cap) return p;
      pIndex++;
    }
    return parentUids[0]; // fallback
  };

  for (let k = 1; k <= kidCount; k++) {
    const kidId = `kid${String(k).padStart(2, "0")}`;
    const kidName = `Kid ${pickName(400 + k)}`;

    const parentUid = pickParent();
    assignedCount[parentUid] += 1;
    pIndex++;

    const teacherUid = teacherUids[(k - 1) % teacherUids.length];
    const rmUid = rmUids[(k - 1) % rmUids.length];

    // students/{kid}
    const studentRef = db.doc(`students/${kidId}`);
    batch.set(studentRef, {
      name: kidName,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });

    // students/{kid}/links/assignment
    const assignmentRef = db.doc(`students/${kidId}/links/assignment`);
    batch.set(assignmentRef, {
      parentUid,
      teacherId: teacherUid,
      rmId: rmUid,
      status: "active",
      assignedAt: admin.firestore.FieldValue.serverTimestamp(),
      assignedBy: req.auth!.uid,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedBy: req.auth!.uid,
    }, { merge: true });

    // mirrors
    batch.set(db.doc(`parents/${parentUid}/children/${kidId}`), {
      linked: true, teacherId: teacherUid, rmId: rmUid, status: "active",
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });

    batch.set(db.doc(`teachers/${teacherUid}/students/${kidId}`), {
      linked: true, parentUid, rmId: rmUid, status: "active",
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });

    // optional summary seed
    batch.set(db.doc(`students/${kidId}/summary`), {
      phonics:  { masteryPct: Math.floor(Math.random() * 40) },
      grammar:  { masteryPct: Math.floor(Math.random() * 40) },
      speaking: { masteryPct: Math.floor(Math.random() * 40) },
      lastUpdated: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });
  }

  await batch.commit();

  return {
    created: { rms: rmCount, teachers: teacherCount, parents: parentCount, kids: kidCount },
    loginSamples: {
      rm: emailFor("rm", 1),
      teacher: emailFor("teacher", 1),
      parent: emailFor("parent", 1),
      password: DEFAULT_PASSWORD
    }
  };
});
