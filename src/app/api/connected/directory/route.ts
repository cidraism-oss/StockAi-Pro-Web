import {
  directory
} from "@/lib/productLinks";

import {
  database
} from "@/lib/store";

export const dynamic =
  "force-dynamic";

export async function GET(
  req: Request
) {
  const headers = {
    "Cache-Control":
      "private, no-store"
  };

  const key =
    req.headers.get(
      "authorization"
    )?.match(
      /^Bearer ([a-f0-9]{64})\.([a-f0-9]{64})$/
    );

  if (!key) {
    return new Response(
      null,

      {
        status: 401,

        headers
      }
    );
  }

  try {
    const result =
      await directory(
        database(),

        key[1],

        key[2]
      );

    if (
      result &&
      "limited" in result
    ) {
      return new Response(
        null,

        {
          status: 429,

          headers: {
            ...headers,

            "Retry-After":
              "60"
          }
        }
      );
    }

    return result

      ? Response.json(
          result,

          {
            headers
          }
        )

      : new Response(
          null,

          {
            status: 403,

            headers
          }
        );
  } catch {
    return new Response(
      null,

      {
        status: 503,

        headers
      }
    );
  }
}
