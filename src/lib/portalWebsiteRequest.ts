"use client";

import type {
  User
} from "firebase/auth";

import {
  clientAuth
} from "./clientAuth";

/* ==========================================
   STOCKAI-PRO
   CUSTOMER WEBSITE REQUEST SERVICE
   ========================================== */

export async function websiteRequest(
  user: User,

  path:
    | ""
    | "/domain-registration"
    | "/domain-registration/check"
    | "/website-revision-estimate",

  body?: object
) {
  /* ========================================
     CONFIRM ACTIVE CUSTOMER SESSION
     ======================================== */

  const active = () =>
    clientAuth()?.currentUser === user;

  if (!active()) {
    throw Error(
      "Sign in again."
    );
  }

  const token =
    await user.getIdToken();

  if (!active()) {
    throw Error(
      "Sign in again."
    );
  }

  /* ========================================
     SEND AUTHENTICATED REQUEST
     ======================================== */

  const res = await fetch(
    "/api/portal" + path,

    {
      method:
        body
          ? "POST"
          : "GET",

      cache: "no-store",

      credentials: "same-origin",

      redirect: "error",

      signal:
        AbortSignal.timeout(15000),

      headers: {
        Authorization:
          "Bearer " + token,

        "Content-Type":
          "application/json"
      },

      body:
        JSON.stringify(body)
    }
  );

  const data = await res.json();

  /* ========================================
     RECHECK CUSTOMER SESSION
     ======================================== */

  if (
    !active() ||
    res.status === 401
  ) {
    throw Error(
      "Sign in again."
    );
  }

  /* ========================================
     HANDLE UNSUCCESSFUL REQUESTS
     ======================================== */

  if (!res.ok) {
    throw Error(
      data.message ||

      data.error ||

      "Check website access and try again."
    );
  }

  return data;
}
