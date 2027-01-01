import {
  area
} from "./lib/securityPolicy";

import {
  rateLimit
} from "./lib/securityRateLimit";

import {
  NextRequest,
  NextResponse
} from "next/server";

import {
  database
} from "./lib/store";

import {
  identity
} from "./lib/identity";

import {
  flags
} from "./lib/platform";

import {
  screen
} from "./lib/buildGuard";

/* ==========================================
   STOCKAI-PRO CENTRAL WEBSITE MIDDLEWARE
   ========================================== */

export async function middleware(
  req: NextRequest
) {
  const path =
    req.nextUrl.pathname.replace(
      /\/+$/,
      ""
    );

  const headers = {
    "Cache-Control":
      "private, no-store",

    "Retry-After":
      "300"
  };

  /* ========================================
     TEMPORARY SERVICE RESTRICTION
     ======================================== */

  function pause(
    error: string
  ) {
    return path.startsWith("/api/")

      ? NextResponse.json(
          {
            error
          },

          {
            status:
              503,

            headers
          }
        )

      : new NextResponse(
          error,

          {
            status:
              503,

            headers
          }
        );
  }

  /* ========================================
     BLOCK LEGACY CUSTOM BUILD ENGINE
     ======================================== */

  if (
    path.startsWith(
      "/api/app-builder/"
    )
  ) {
    return pause(
      "Custom builds are paused."
    );
  }

  /* ========================================
     LEGACY CUSTOM-AI REDIRECTION
     ======================================== */

  if (
    path === "/custom-ai" ||

    path.startsWith("/custom-ai/")
  ) {
    /*
       Preserve existing payment return
       destinations.
    */

    if (
      path ===
        "/custom-ai/quote/live-return" ||

      (
        path === "/custom-ai/quote" &&

        req.nextUrl.searchParams.get(
          "payment"
        ) === "returned"
      )
    ) {
      return NextResponse.next();
    }

    return NextResponse.redirect(
      new URL(
        "/stockai-core#overview",

        req.url
      )
    );
  }

  /* ========================================
     CLASSIFY PROTECTED WEBSITE OPERATIONS
     ======================================== */

  const group = area(
    path,

    req.method
  );

  /* ========================================
     FIREBASE CONFIGURATION AVAILABILITY
     ======================================== */

  if (
    !process.env.FIREBASE_ADMIN_PROJECT_ID
  ) {
    if (group) {
      return pause(
        "Customer verification unavailable."
      );
    }

    return NextResponse.next();
  }

  try {
    const db = database();

    const admin =
      path === "/api/admin/pricing";

    const build =
      /^\/api\/portal\/(interview(\/analysis)?|brief|estimate|accept)$/
        .test(path);

    const guarded =
      (admin || build) &&

      [
        "POST",
        "PUT"
      ].includes(req.method);

    const user =
      group || guarded

        ? await identity(req)

        : null;

    /* ======================================
       CUSTOMER REQUEST RATE PROTECTION
       ====================================== */

    if (group) {
      if (
        user?.role !== "customer"
      ) {
        return NextResponse.json(
          {
            error:
              "Access denied."
          },

          {
            status:
              403,

            headers: {
              "Cache-Control":
                "no-store"
            }
          }
        );
      }

      const result =
        await rateLimit(
          db,

          user.uid,

          group
        );

      /* ====================================
         AUTOMATIC TEMPORARY REQUEST LIMIT
         ==================================== */

      if (!result.allowed) {
        const message =
          "Too many requests. Retry in " +

          result.retryAfter +

          " seconds.";

        return NextResponse.json(
          {
            error:
              message,

            message
          },

          {
            status:
              429,

            headers: {
              "Cache-Control":
                "private, no-store",

              "Retry-After":
                String(
                  result.retryAfter
                )
            }
          }
        );
      }
    }

    /* ======================================
       EXISTING BUILD POLICY AND AUTHENTICATION
       ====================================== */

    if (guarded) {
      if (
        !user ||

        (
          admin

            ? user.role !== "admin" ||

              user.uid !==
                process.env.STOCKAI_OWNER_UID

            : user.role !== "customer"
        )
      ) {
        return NextResponse.json(
          {
            error:
              "Access denied."
          },

          {
            status:
              403
          }
        );
      }

      const body = await req
        .clone()
        .json()
        .catch(
          () => null
        );

      let uid = user.uid;

      let version:
        number | undefined;

      /* ====================================
         SUPER ADMIN PRICING VALIDATION
         ==================================== */

      if (admin) {
        if (
          ![
            "preview",
            "issue"
          ].includes(
            body?.action
          )
        ) {
          return NextResponse.next();
        }

        if (
          !/^brief-[a-f0-9]{64}$/
            .test(body.id)
        ) {
          return pause(
            "Check request."
          );
        }

        const ticket =
          await db
            .collection(
              "corePricingRequests"
            )
            .doc(
              body.id
            )
            .get();

        uid =
          ticket.get("customer");

        version =
          ticket.get("version");
      }

      /* ====================================
         RETRIEVE CUSTOMER INTERVIEW
         ==================================== */

      const interviews = db
        .collection(
          "customers"
        )
        .doc(uid)
        .collection(
          "interviews"
        );

      let input: unknown;

      if (
        path.endsWith("/interview")
      ) {
        input =
          body?.answers;
      }

      else if (
        path.endsWith("/analysis") ||

        path.endsWith("/brief")
      ) {
        const draft =
          await interviews
            .doc("draft")
            .get();

        input = [
          draft.get("answers"),

          body?.answers,

          body?.note
        ];
      }

      else {
        const head =
          interviews.doc("scope");

        const v =
          version ??

          (
            await head.get()
          ).get("latest");

        if (
          !Number.isSafeInteger(v)
        ) {
          return pause(
            "Confirmed brief required."
          );
        }

        const record =
          await head
            .collection(
              "versions"
            )
            .doc(
              String(v)
            )
            .get();

        if (
          record.get("owner") !== uid ||

          !record.get("scope")
        ) {
          return pause(
            "Check brief."
          );
        }

        input = [
          record.get("scope"),

          record.get("answers")
        ];
      }

      /* ====================================
         EXISTING CONTENT AND BUILD SCREENING
         ==================================== */

      const decision =
        await screen(
          db,

          path,

          uid,

          input
        );

      if (
        decision !== "allow"
      ) {
        const error =
          decision === "block"

            ? "This request is outside our build policy."

            : "This request needs clarification. Please contact Support.";

        return NextResponse.json(
          {
            error
          },

          {
            status:
              403,

            headers: {
              "Cache-Control":
                "no-store"
            }
          }
        );
      }
    }

    /* ======================================
       AUTHORISED ADMINISTRATION REQUEST
       ====================================== */

    if (admin) {
      return NextResponse.next();
    }

    /* ======================================
       PLATFORM OPERATING SETTINGS
       ====================================== */

    const settings = flags(
      (
        await db.doc(
          "settings/platform"
        ).get()
      ).data()
    );

    /* ======================================
       ACCOUNT AND SUPPORT ACCESS
       ====================================== */

    if (
      path === "/api/account" ||

      path === "/api/support"
    ) {
      const user =
        await identity(req);

      if (
        !user ||
        user.role === "admin"
      ) {
        return NextResponse.next();
      }

      if (
        path === "/api/account" &&

        user.role === "customer" &&

        settings.onboardingPaused &&

        !(
          await db
            .collection("customers")
            .doc(user.uid)
            .get()
        ).exists
      ) {
        return pause(
          "New customer profiles are paused."
        );
      }
    }

    /* ======================================
       PLATFORM MAINTENANCE
       ====================================== */

    if (settings.maintenance) {
      return pause(
        "Customer services are under maintenance."
      );
    }

    /* ======================================
       CUSTOMER ONBOARDING CONTROL
       ====================================== */

    if (
      settings.onboardingPaused &&

      path === "/get-started"
    ) {
      return pause(
        "New profiles are paused."
      );
    }

    /* ======================================
       CATALOGUE AVAILABILITY
       ====================================== */

    if (
      settings.cataloguePaused &&

      (
        path === "/solutions" ||

        path.startsWith(
          "/solutions/"
        )
      )
    ) {
      return pause(
        "Catalogue temporarily unavailable."
      );
    }

    /* ======================================
       DEMONSTRATION AVAILABILITY
       ====================================== */

    if (
      (
        settings.demosPaused ||

        settings.cataloguePaused
      ) &&

      (
        path === "/demo" ||

        path === "/api/demo/initialize"
      )
    ) {
      return pause(
        "Demos are paused."
      );
    }

    return NextResponse.next();
  } catch {
    return pause(
      "Service temporarily unavailable."
    );
  }
}

/* ==========================================
   WEBSITE MIDDLEWARE ROUTE CONFIGURATION
   ========================================== */

export const config = {
  runtime:
    "nodejs",

  matcher: [
    "/get-started",

    "/customer-portal/:path*",

    "/solutions/:path*",

    "/demo",

    "/api/account",

    "/api/portal",

    "/api/support",

    "/api/demo/initialize",

    "/custom-ai/:path*",

    "/api/portal/interview/:path*",

    "/api/portal/brief",

    "/api/portal/estimate",

    "/api/portal/accept",

    "/api/portal/website-preview-request",

    "/api/portal/website-review",

    "/api/portal/assistant",

    "/api/portal/voice-command",

    "/api/portal/product-images",

    "/api/admin/pricing",

    "/api/app-builder/:step(interview|projects|worker|advanced-website-worker|decision|demo|domain-registrant|website-source-choice|quote|live-checkout)"
  ]
};
