"use client";

import {
  beforeAuthStateChanged,
  onAuthStateChanged,
  type Auth
} from "firebase/auth";

/* ==========================================
   STOCKAI-PRO PORTAL SESSION MONITOR
   ========================================== */

const installed = new WeakSet<Auth>();

/* ==========================================
   IDENTIFY PROTECTED DASHBOARDS
   ========================================== */

function dashboard() {
  return (
    /^\/(admin|customer|partner|rep)-portal(\/|$)/
      .test(location.pathname) &&

    !/^\/customer-portal\/setup(\/|$)/
      .test(location.pathname)
  );
}

/* ==========================================
   PRIVATE VERIFICATION REQUEST
   ========================================== */

function post(
  action: string,
  token?: string
) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json"
  };

  if (token) {
    headers.Authorization =
      "Bearer " + token;
  }

  return fetch(
    "/api/account/verification",
    {
      method: "POST",

      credentials: "same-origin",

      redirect: "error",

      cache: "no-store",

      headers,

      body: JSON.stringify({
        action
      }),

      signal: AbortSignal.timeout(8000),

      keepalive: action === "logout"
    }
  );
}

/* ==========================================
   INSTALL AUTOMATIC SESSION MONITORING
   ========================================== */

export function watchPortal(
  auth: Auth
) {
  if (
    typeof window === "undefined" ||
    installed.has(auth)
  ) {
    return;
  }

  installed.add(auth);

  let busy = false;

  /* ========================================
     REVOKE SERVER SESSION DURING LOGOUT
     ======================================== */

  beforeAuthStateChanged(
    auth,

    async next => {
      if (
        next ||
        !auth.currentUser
      ) {
        return;
      }

      try {
        const response =
          await post("logout");

        if (!response.ok) {
          throw Error();
        }
      } catch {
        console.warn(
          "Portal revocation unconfirmed. Local sign-out will continue."
        );
      }
    }
  );

  /* ========================================
     CHECK CURRENT VERIFICATION SESSION
     ======================================== */

  async function check() {
    const user = auth.currentUser;

    if (
      !user ||
      busy ||
      document.hidden ||
      !dashboard()
    ) {
      return;
    }

    busy = true;

    try {
      const token =
        await user.getIdToken();

      /* Prevent account-switch races. */

      if (
        user !== auth.currentUser ||
        !dashboard()
      ) {
        return;
      }

      const response = await post(
        "status",
        token
      );

      const expired =
        response.status === 401 ||

        (
          response.ok &&

          (
            await response.json()
          ).verified === false
        );

      /* ====================================
         RETURN EXPIRED USERS TO SIGN-IN
         ==================================== */

      if (
        expired &&
        user === auth.currentUser &&
        dashboard()
      ) {
        location.replace("/signin");
      }
    } catch {
      /*
         A network failure does not
         establish session expiry.

         Server-side identity checks
         continue protecting API access.
      */
    } finally {
      busy = false;
    }
  }

  /* ========================================
     AUTOMATIC SESSION CHECK TRIGGERS
     ======================================== */

  onAuthStateChanged(
    auth,
    () => void check()
  );

  window.addEventListener(
    "focus",
    check
  );

  window.addEventListener(
    "pageshow",
    check
  );

  document.addEventListener(
    "visibilitychange",
    check
  );

  /* Five-minute monitoring interval. */

  window.setInterval(
    check,
    300000
  );
}
