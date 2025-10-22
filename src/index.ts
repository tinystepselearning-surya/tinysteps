// functions/src/index.ts
import { onCall, HttpsError } from "firebase-functions/v2/https";
import * as admin from "firebase-admin";
if (!admin.apps.length) admin.initializeApp();

const REGION = "asia-south1";

export const adminCreateUser = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  // ... do work ...
  return { ok: true };
});

export const adminListUsers = onCall({ region: REGION, enforceAppCheck: true }, async (req) => {
  // ... return { users, nextPageToken }
});
