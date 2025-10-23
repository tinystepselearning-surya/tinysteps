// ===============================
// Tiny Steps — Cloud Functions
// ===============================
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { onCall, HttpsError } from "firebase-functions/v2/https";

initializeApp();
const db = getFirestore();

/* ------------------------------------------------------------------ */
/* Helpers                                                            */
/* ------------------------------------------------------------------ */
function requireAuth(req) {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign-in required.");
}

function requireAdmin(req) {
  requireAuth(req);
  const role = req.auth?.token?.role;
  if (role !== "admin") {
    throw new HttpsError("permission-denied", "Admin only.");
  }
}

function requireRole(req, allowed = []) {
  requireAuth(req);
  const role = req.auth?.token?.role || "";
  if (!allowed.includes(role)) {
    throw new HttpsError("permission-denied", `Requires role: ${allowed.join(" or ")}`);
  }
}

/* ------------------------------------------------------------------ */
/* Admin callables (your originals, kept as-is with tiny hardening)    */
/* ------------------------------------------------------------------ */

// List users (paged) + join profile (phone/dob) from Firestore
export const adminListUsers = onCall({ region: "asia-south1" }, async (req) => {
  requireAdmin(req);
  const { pageToken } = req.data || {};
  const res = await getAuth().listUsers(50, pageToken || undefined);

  const userDocRefs = res.users.map((u) => db.doc(`users/${u.uid}`));
  const docs = userDocRefs.length ? await db.getAll(...userDocRefs) : [];
  const byUid = {};
  docs.forEach((d) => { if (d.exists) byUid[d.id] = d.data(); });

  return {
    users: res.users.map((u) => ({
      uid: u.uid,
      email: u.email || "",
      displayName: u.displayName || "",
      role: u.customClaims?.role || "",
      disabled: !!u.disabled,
      phone: byUid[u.uid]?.phone || u.phoneNumber || "",
      dob: byUid[u.uid]?.dob || ""
    })),
    nextPageToken: res.pageToken || null
  };
});

// Create user + set role + create profile
export const adminCreateUser = onCall({ region: "asia-south1" }, async (req) => {
  requireAdmin(req);
  const { email, password, displayName, role, phone, dob } = req.data || {};
  if (!email || !password) throw new HttpsError("invalid-argument", "email and password are required");
  if (!role) throw new HttpsError("invalid-argument", "role is required");

  const user = await getAuth().createUser({
    email,
    password,
    displayName: displayName || undefined,
    phoneNumber: phone || undefined
  });

  await getAuth().setCustomUserClaims(user.uid, { role });

  await db.doc(`users/${user.uid}`).set({
    email,
    displayName: displayName || "",
    role,
    phone: phone || "",
    dob: dob || "",
    createdAt: FieldValue.serverTimestamp()
  });

  return { uid: user.uid, email, role };
});

// Change role
export const adminSetRole = onCall({ region: "asia-south1" }, async (req) => {
  requireAdmin(req);
  const { uid, role } = req.data || {};
  if (!uid || !role) throw new HttpsError("invalid-argument", "uid and role required");
  await getAuth().setCustomUserClaims(uid, { role });
  await db.doc(`users/${uid}`).set({ role }, { merge: true });
  return { ok: true };
});

// Enable/disable user
export const adminDisableUser = onCall({ region: "asia-south1" }, async (req) => {
  requireAdmin(req);
  const { uid, disabled } = req.data || {};
  if (typeof disabled !== "boolean" || !uid) {
    throw new HttpsError("invalid-argument", "uid and disabled required");
  }
  await getAuth().updateUser(uid, { disabled });
  return { ok: true };
});

// Update profile fields (displayName/phone/dob)
export const adminUpdateProfile = onCall({ region: "asia-south1" }, async (req) => {
  requireAdmin(req);
  const { uid, phone, dob, displayName } = req.data || {};
  if (!uid) throw new HttpsError("invalid-argument", "uid required");

  const authUpdates = {};
  if (displayName !== undefined) authUpdates.displayName = displayName || undefined;
  if (phone !== undefined)       authUpdates.phoneNumber = phone || undefined;
  if (Object.keys(authUpdates).length) {
    await getAuth().updateUser(uid, authUpdates);
  }

  const profile = {};
  if (displayName !== undefined) profile.displayName = displayName || "";
  if (phone !== undefined)       profile.phone = phone || "";
  if (dob !== undefined)         profile.dob = dob || "";
  if (Object.keys(profile).length) {
    await db.doc(`users/${uid}`).set(profile, { merge: true });
  }

  return { ok: true };
});

/* ------------------------------------------------------------------ */
/* Parent callables (NEW) — used by your parent.js frontend            */
/* ------------------------------------------------------------------ */

// GET list of kids under families/{parentUid}/kids
export const parentListKids = onCall({ region: "asia-south1" }, async (req) => {
  // allow a signed-in parent OR an admin
  requireRole(req, ["parent", "admin"]);

  const callerUid = req.auth.uid;
  const data = req.data || {};
  // admin may request any parentUid; parent can only read their own
  const requestedParentUid = (typeof data.parentUid === "string" && data.parentUid.trim()) ? data.parentUid : callerUid;

  if (req.auth.token.role !== "admin" && requestedParentUid !== callerUid) {
    throw new HttpsError("permission-denied", "Parents can only access their own children.");
  }

  const colRef = db.collection("families").doc(requestedParentUid).collection("kids");
  const snap = await colRef.get();
  const kids = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

  return kids; // client receives { data: [...] }
});

// ADD a kid under families/{parentUid}/kids
export const parentAddKid = onCall({ region: "asia-south1" }, async (req) => {
  requireRole(req, ["parent", "admin"]);

  const callerUid = req.auth.uid;
  const { parentUid, displayName } = req.data || {};

  if (!displayName || typeof displayName !== "string") {
    throw new HttpsError("invalid-argument", "displayName is required.");
  }

  const targetParentUid =
    (req.auth.token.role === "admin" && typeof parentUid === "string" && parentUid.trim())
      ? parentUid
      : callerUid;

  if (req.auth.token.role !== "admin" && targetParentUid !== callerUid) {
    throw new HttpsError("permission-denied", "Parents can only add their own children.");
  }

  const ref = await db
    .collection("families")
    .doc(targetParentUid)
    .collection("kids")
    .add({
      displayName,
      createdAt: FieldValue.serverTimestamp()
    });

  return { id: ref.id };
});
