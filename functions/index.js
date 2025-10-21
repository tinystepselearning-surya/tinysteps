// ===============================
// Tiny Steps — Admin Functions
// ===============================
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { onCall } from "firebase-functions/v2/https";

initializeApp();

// List users (paged)
export const adminListUsers = onCall({ region: "asia-south1" }, async (req) => {
  const { pageToken } = req.data || {};
  const result = await getAuth().listUsers(50, pageToken || undefined);
  return {
    users: result.users.map(u => ({
      uid: u.uid,
      email: u.email || '',
      displayName: u.displayName || '',
      role: u.customClaims?.role || '',
      disabled: u.disabled || false,
    })),
    nextPageToken: result.pageToken || null,
  };
});

// Create new user
export const adminCreateUser = onCall({ region: "asia-south1" }, async (req) => {
  const { email, password, displayName, role } = req.data;
  const user = await getAuth().createUser({ email, password, displayName });
  if (role) await getAuth().setCustomUserClaims(user.uid, { role });
  return { email: user.email, role };
});

// Set user role
export const adminSetRole = onCall({ region: "asia-south1" }, async (req) => {
  const { uid, role } = req.data;
  await getAuth().setCustomUserClaims(uid, { role });
  return { ok: true };
});

// Enable / disable user
export const adminDisableUser = onCall({ region: "asia-south1" }, async (req) => {
  const { uid, disabled } = req.data;
  await getAuth().updateUser(uid, { disabled });
  return { ok: true };
});
import { onRequest } from "firebase-functions/v2/https";
import { getAuth } from "firebase-admin/auth";

// Temporary function to make your email admin
export const seedAdmin = onRequest({ region: "asia-south1" }, async (req, res) => {
  try {
    const email = "thotasuryaprakash93@gmail.com"; // 👈 your email
    const user = await getAuth().getUserByEmail(email);
    await getAuth().setCustomUserClaims(user.uid, { role: "admin" });
    res.status(200).send(`✅ ${email} is now admin`);
  } catch (err) {
    res.status(500).send(err.message);
  }
});
