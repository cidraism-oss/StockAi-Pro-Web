"use client";

import {
  getApps,
  initializeApp
} from "firebase/app";

import {
  getAuth
} from "firebase/auth";

import {
  watchPortal
} from "./portalSession";

/* ==========================================
   STOCKAI-PRO CLIENT AUTHENTICATION
   ========================================== */

export function clientAuth() {
  /* ========================================
     EXISTING FIREBASE CONFIGURATION
     ======================================== */

  const apiKey =
    process.env.NEXT_PUBLIC_FIREBASE_API_KEY;

  const projectId =
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;

  const authDomain =
    process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN;

  const appId =
    process.env.NEXT_PUBLIC_FIREBASE_APP_ID;

  /* ========================================
     VALIDATE CONFIGURATION
     ======================================== */

  if (
    !apiKey ||
    !projectId ||
    !authDomain ||
    !appId
  ) {
    return null;
  }

  /* ========================================
     REUSE EXISTING FIREBASE APPLICATION
     ======================================== */

  const name = "stockai-client";

  const app =
    getApps().find(
      a => a.name === name
    ) ??

    initializeApp(
      {
        apiKey,
        projectId,
        authDomain,
        appId
      },
      name
    );

  /* ========================================
     INITIALISE AUTHENTICATION
     ======================================== */

  const auth = getAuth(app);

  /* ========================================
     ENABLE AUTOMATIC SESSION PROTECTION
     ======================================== */

  watchPortal(auth);

  return auth;
}
