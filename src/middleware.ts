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

    "Retry-After": "300"
  };

  function pause(
    error: string
  ) {
    return path.startsWith("/api/")
      ? NextResponse.json(
          { error },
          {
            status: 503,
            headers
          }
        )
      : new NextResponse(
          error,
          {
            status: 503,
            headers
          }
        );
  }

  if (
    path.startsWith(
      "/api/app-builder/"
    )
  ) {
    return pause(
      "Custom builds are paused."
    );
  }

  if (
    path === "/custom-ai" ||
    path.startsWith("/custom-ai/")
  ) {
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

  if (
    !process.env.FIREBASE_ADMIN_PROJECT_ID
  ) {
    return NextResponse.next();
  }

  try {
    const db = database();

    const admin =
      path === "/api/admin/pricing";

    const build =
      /^\/api\/portal\/(interview(\/analysis)?|brief|estimate|accept)$/.test(
        path
      );

    if (
      (admin || build) &&
      [
        "POST",
        "PUT"
      ].includes(req.method)
    ) {
      const user =
        await identity(req);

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
            error: "Access denied."
          },
          {
            status: 403
          }
        );
      }

      const body = await req
        .clone()
        .json()
        .catch(() => null);

      let uid = user.uid;

      let version:
        number | undefined;

      if (admin) {
        if (
          ![
            "preview",
            "issue"
          ].includes(body?.action)
        ) {
          return NextResponse.next();
        }

        if (
          !/^brief-[a-f0-9]{64}$/.test(
            body.id
          )
        ) {
          return pause(
            "Check request."
          );
        }

        const ticket =
          await db.collection(
            "corePricingRequests"
          ).doc(
            body.id
          ).get();

        uid =
          ticket.get("customer");

        version =
          ticket.get("version");
      }

      const interviews =
        db.collection(
          "customers"
        )
          .doc(uid)
          .collection("interviews");

      let input: unknown;

      if (
        path.endsWith("/interview")
      ) {
        input =
          body?.answers;
      } else if (
        path.endsWith("/analysis") ||
        path.endsWith("/brief")
      ) {
        const draft =
          await interviews.doc(
            "draft"
          ).get();

        input = [
          draft.get("answers"),

          body?.answers,

          body?.note
        ];
      } else {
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
          await head.collection(
            "versions"
          ).doc(
            String(v)
          ).get();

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

      const decision =
        await screen(
          db,
          path,
          uid,
          input
        );

      if (decision !== "allow") {
        const error =
          decision === "block"
            ? "This request is outside our build policy."
            : "This request needs clarification. Please contact Support.";

        return NextResponse.json(
          {
            error
          },
          {
            status: 403,

            headers: {
              "Cache-Control":
                "no-store"
            }
          }
        );
      }
    }

    if (admin) {
      return NextResponse.next();
    }

    const settings = flags(
      (
        await db.doc(
          "settings/platform"
        ).get()
      ).data()
    );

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
          await db.collection(
            "customers"
          ).doc(user.uid).get()
        ).exists
      ) {
        return pause(
          "New customer profiles are paused."
        );
      }
    }

    if (settings.maintenance) {
      return pause(
        "Customer services are under maintenance."
      );
    }

    if (
      settings.onboardingPaused &&
      path === "/get-started"
    ) {
      return pause(
        "New profiles are paused."
      );
    }

    if (
      settings.cataloguePaused &&
      (
        path === "/solutions" ||
        path.startsWith("/solutions/")
      )
    ) {
      return pause(
        "Catalogue temporarily unavailable."
      );
    }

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

export const config = {
  runtime: "nodejs",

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

    "/api/admin/pricing",

    "/api/app-builder/:step(interview|projects|worker|advanced-website-worker|decision|demo|domain-registrant|website-source-choice|quote|live-checkout)"
  ]
};
