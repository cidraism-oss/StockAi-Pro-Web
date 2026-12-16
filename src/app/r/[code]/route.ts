import {
  NextRequest,
  NextResponse
} from "next/server";

import {
  database
} from "../../../lib/store";

import {
  cookieName,
  lifetime,
  read,
  issue,
  representative,
  validCode
} from "../../../lib/referrals";

type Context = {
  params: Promise<{
    code: string;
  }>;
};

const headers = {
  "Cache-Control":
    "private, no-store",

  "Referrer-Policy":
    "no-referrer"
};

export async function GET(
  req: NextRequest,

  ctx: Context
) {
  const { code } = await ctx.params;

  if (!validCode(code)) {
    return new Response(
      "Invalid link",

      {
        status: 404,
        headers
      }
    );
  }

  return new Response(
    `<!doctype html>
<html lang="en">

<meta charset="utf-8">

<meta
  name="viewport"
  content="width=device-width,initial-scale=1"
>

<title>StockAI-Pro referral</title>

<style>
  body {
    background: #060b19;
    color: white;
    font: 18px/1.6 system-ui;
    max-width: 34rem;
    margin: 12vh auto;
    padding: 2rem;
  }

  a, h1 {
    color: #85edff;
  }

  button {
    font: inherit;
    background: #85edff;
    padding: .7rem;
    border: 0;
    border-radius: 10px;
  }
</style>

<h1>StockAI-Pro</h1>

<p>
  Use this sales referral?

  We store the first accepted link
  on this browser for 30 days.

  If you create a customer profile
  during that time, we keep the referral
  on your account for future purchases.
</p>

<form method="post">
  <button>
    Accept referral and continue
  </button>
</form>

<p>
  <a href="/get-started">
    Continue without accepting this link
  </a>
</p>

</html>`,

    {
      headers: {
        ...headers,

        "Content-Type":
          "text/html; charset=utf-8",

        "Content-Security-Policy":
          "frame-ancestors 'none'; form-action 'self'"
      }
    }
  );
}

export async function POST(
  req: NextRequest,

  ctx: Context
) {
  if (
    req.headers.get("origin") !==
    req.nextUrl.origin
  ) {
    return new Response(
      null,

      {
        status: 403
      }
    );
  }

  try {
    const { code } =
      await ctx.params;

    const res =
      NextResponse.redirect(
        new URL(
          "/get-started",
          req.url
        ),

        {
          status: 303,
          headers
        }
      );

    if (
      read(
        req.cookies.get(
          cookieName
        )?.value
      )
    ) {
      return res;
    }

    if (
      !validCode(code) ||
      !await representative(
        database(),
        code
      )
    ) {
      return new Response(
        "This referral is unavailable.",

        {
          status: 404,
          headers
        }
      );
    }

    res.cookies.set(
      cookieName,

      issue(code),

      {
        secure: true,

        httpOnly: true,

        sameSite: "lax",

        path: "/",

        maxAge: lifetime
      }
    );

    return res;
  } catch {
    return new Response(
      "Referrals are offline.",

      {
        status: 503,
        headers
      }
    );
  }
}
