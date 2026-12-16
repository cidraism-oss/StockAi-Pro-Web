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

export async function middleware(
  req: NextRequest
) {
  const path = req.nextUrl.pathname.replace(
    /\/+$/,
    ""
  );

  const headers = {
    "Cache-Control":
      "private, no-store",

    "Retry-After":
      "300"
  };

  function pause(error: string) {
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

    const settings = flags(
      (
        await db
          .doc("settings/platform")
          .get()
      ).data()
    );

    if (
      path === "/api/account" ||
      path === "/api/support"
    ) {
      const user = await identity(req);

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
        path.startsWith(
          "/solutions/"
        )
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

    "/api/app-builder/:step(interview|projects|worker|advanced-website-worker|decision|demo|domain-registrant|website-source-choice|quote|live-checkout)"
  ]
};
