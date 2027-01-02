import {
  paidPreviewAccess
} from "./paidPreviewAccess.mjs";

import {
  paidPreviewRuntime
} from "./paidPreviewRuntime.mjs";

// Mount only on a dedicated preview origin.
// Authenticate each request server-side.

export function paidPreviewService({
  db,

  api,

  image,

  authenticate,

  signal,

  launch
}) {
  const runtime =
    paidPreviewRuntime(
      image,

      (
        uid,

        key,

        load
      ) =>
        paidPreviewAccess(
          db,

          api,

          image,

          uid,

          key,

          load
        ),

      launch
    );

  signal.throwIfAborted();

  signal.addEventListener(
    "abort",

    runtime.close,

    {
      once: true
    }
  );

  async function serve(request) {
    const headers = {
      "Cache-Control":
        "private, no-store",

      "Referrer-Policy":
        "no-referrer",

      "X-Content-Type-Options":
        "nosniff",

      "X-Robots-Tag":
        "noindex, nofollow",

      "Content-Security-Policy":
        "sandbox; default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    };

    if (
      request.method !== "GET"
    ) {
      return new Response(
        null,

        {
          status: 405,

          headers
        }
      );
    }

    try {
      signal.throwIfAborted();

      const {
        uid,

        key,

        expiresAt
      } = await authenticate(
        request
      );

      if (
        !Number.isSafeInteger(
          expiresAt
        ) ||

        expiresAt <= Date.now()
      ) {
        throw Error(
          "Expired"
        );
      }

      const url =
        new URL(
          request.url
        );

      if (
        url.search ||

        url.hash
      ) {
        throw Error(
          "Invalid URL"
        );
      }

      const output =
        await runtime.page(
          uid,

          key,

          url.pathname
        );

      signal.throwIfAborted();

      if (
        expiresAt <= Date.now()
      ) {
        throw Error(
          "Expired"
        );
      }

      headers["Content-Type"] =
        output.type.startsWith(
          "text/"
        )

          ? output.type +
            "; charset=utf-8"

          : output.type;

      return new Response(
        output.body,

        {
          headers
        }
      );

    } catch {
      return new Response(
        null,

        {
          status: 404,

          headers
        }
      );
    }
  }

  return {
    serve,

    close:
      runtime.close
  };
}
