import * as functions from "firebase-functions";
import admin from "firebase-admin";

if (!admin.apps.length) admin.initializeApp();

// Guard: only signed-in users with custom claim role === 'admin'
function assertAdmin(context) {
  if (!context.auth || context.auth.token.role !== "admin") {
    throw new functions.https.HttpsError("permission-denied", "Admins only.");
  }
}

/**
 * adminCreateUser({ email, password, displayName, role })
 * Creates an Auth user, sets custom claim, writes /users/{uid}
 */
export const adminCreateUser = functions.https.onCall(async (data, context) => {
  assertAdmin(context);
  const { email, password, displayName = "", role } = data || {};
  if (!email || !password || !role) {
    throw new functions.https.HttpsError("invalid-argument", "email, password, role required");
  }

  const user = await admin.auth().createUser({ email, password, displayName });
  await admin.auth().setCustomUserClaims(user.uid, { role });

  await admin.firestore().doc(`users/${user.uid}`).set({
    email,
    displayName,
    role,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    createdBy: context.auth.uid
  }, { merge: true });

  return { uid: user.uid, email, role };
});

/**
 * adminListUsers({ pageToken })
 * Returns { users:[{uid,email,displayName,role,disabled}], nextPageToken }
 */
export const adminListUsers = functions.https.onCall(async (data, context) => {
  assertAdmin(context);
  const pageToken = data?.pageToken || undefined;

  const res = await admin.auth().listUsers(1000, pageToken);
  const users = await Promise.all(res.users.map(async (u) => {
    const claimsRole = (u.customClaims && u.customClaims.role) || "";
    let displayName = u.displayName || "";
    try {
      const snap = await admin.firestore().doc(`users/${u.uid}`).get();
      if (snap.exists) displayName = snap.data().displayName || displayName;
    } catch {}
    return {
      uid: u.uid,
      email: u.email || "",
      displayName,
      role: claimsRole,
      disabled: !!u.disabled
    };
  }));

  return { users, nextPageToken: res.pageToken || null };
});

/** adminSetRole({ uid, role }) */
export const adminSetRole = functions.https.onCall(async (data, context) => {
  assertAdmin(context);
  const { uid, role } = data || {};
  if (!uid || !role) {
    throw new functions.https.HttpsError("invalid-argument", "uid, role required");
  }
  await admin.auth().setCustomUserClaims(uid, { role });
  await admin.firestore().doc(`users/${uid}`).set({ role }, { merge: true });
  return { ok: true };
});

/** adminDisableUser({ uid, disabled }) */
export const adminDisableUser = functions.https.onCall(async (data, context) => {
  assertAdmin(context);
  const { uid, disabled } = data || {};
  if (!uid || typeof disabled !== "boolean") {
    throw new functions.https.HttpsError("invalid-argument", "uid, disabled(boolean) required");
  }
  await admin.auth().updateUser(uid, { disabled });
  return { ok: true };
});

/* --- TEMP ONE-TIME PROMOTION (delete after use) ---
   Call this once to give YOUR account the admin claim.
----------------------------------------------------- */
export const promoteMeOnce = functions.https.onCall(async (data, context) => {
  const { uid, key } = data || {};
  if (!context.auth) throw new functions.https.HttpsError("permission-denied", "Sign in first.");
  if (key !== "CHANGE_THIS_AND_DELETE_FUNCTION_AFTER") {
    throw new functions.https.HttpsError("permission-denied", "Bad key.");
  }
  await admin.auth().setCustomUserClaims(uid || context.auth.uid, { role: "admin" });
  return { ok: true };
});
