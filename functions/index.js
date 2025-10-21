// ===============================
// Tiny Steps — Admin Functions
// ===============================
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { onCall, onRequest } from "firebase-functions/v2/https";

initializeApp();

export const adminListUsers = onCall({ region: "asia-south1" }, async (req) => {
  const { pageToken } = req.data || {};
  const result = await getAuth().listUsers(50, pageToken || undefined);
  return {
    users: result.users.map(u => ({
      uid: u.uid,
      email: u.email || "",
      displayName: u.displayName || "",
      role: u.customClaims?.role || "",
      disabled: !!u.disabled,
    })),
    nextPageToken: result.pageToken || null,
  };
});

export const adminCreateUser = onCall({ region: "asia-south1" }, async (req) => {
  const { email, password, displayName, role } = req.data;
  const user = await getAuth().createUser({ email, password, displayName });
  if (role) await getAuth().setCustomUserClaims(user.uid, { role });
  return { email: user.email, role: role || "" };
});

export const adminSetRole = onCall({ region: "asia-south1" }, async (req) => {
  const { uid, role } = req.data;
  await getAuth().setCustomUserClaims(uid, { role });
  return { ok: true };
});

export const adminDisableUser = onCall({ region: "asia-south1" }, async (req) => {
  const { uid, disabled } = req.data;
  await getAuth().updateUser(uid, { disabled });
  return { ok: true };
});

// (Do NOT include seedAdmin here unless you’re on Blaze; for Spark use the local script)
