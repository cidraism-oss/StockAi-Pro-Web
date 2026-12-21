import {
  createServer
} from "node:http";

import {
  randomBytes
} from "node:crypto";

import {
  pathToFileURL
} from "node:url";

import {
  access,
  hash,
  previewDomain
} from "../src/lib/previewAccess.mjs";

import {
  previews
} from "./demoLifecycle.mjs";

import {
  hostingAPI,
  runHosting
} from "./startDemoHosting.mjs";

export function gateway(
  db,
  mode,
  domain
) {
  return createServer(
    {
      requestTimeout: 10000,

      headersTimeout: 5000
    },

    async (req, res) => {
      const fail = code => {
        res.writeHead(
          code,

          {
            Connection: "close"
          }
        );

        res.end();
      };

      res.setHeader(
        "Cache-Control",

        "private, no-store"
      );

      res.setHeader(
        "Referrer-Policy",

        "no-referrer"
      );

      res.setHeader(
        "X-Content-Type-Options",

        "nosniff"
      );

      res.setHeader(
        "X-Robots-Tag",

        "noindex, nofollow"
      );

      res.setHeader(
        "Cross-Origin-Opener-Policy",

        "same-origin"
      );

      res.setHeader(
        "Content-Security-Policy",

        "default-src 'self'; " +
        "script-src 'self' 'unsafe-inline'; " +
        "style-src 'self' 'unsafe-inline'; " +
        "img-src 'self' data:; " +
        "frame-ancestors 'none'; " +
        "object-src 'none'; " +
        "base-uri 'none'; " +
        "form-action 'none'; " +
        "worker-src 'none'"
      );

      try {
        const host =
          req.headers.host ?? "";

        const id =
          host.split(".")[0];

        if (
          !/^[a-f0-9]{40}$/.test(
            id
          ) ||

          host !==
            id + "." + domain
        ) {
          return fail(404);
        }

        const open =
          req.method === "POST" &&

          req.url === "/_open";

        let secret;

        if (open) {
          if (
            req.headers[
              "content-type"
            ]?.split(";")[0] !==
              "application/x-www-form-urlencoded"
          ) {
            return fail(415);
          }

          let body = "";

          for await (
            const part of req
          ) {
            body += part.toString(
              "ascii"
            );

            if (body.length > 256) {
              return fail(413);
            }
          }

          secret =
            new URLSearchParams(
              body
            ).get("ticket");
        } else {
          if (
            req.method !== "GET"
          ) {
            return fail(405);
          }

          secret =
            req.headers.cookie?.match(
              /(?:^|;\s*)__Host-preview=([a-f0-9]{64})(?:;|$)/
            )?.[1];
        }

        if (
          !secret ||

          !/^[a-f0-9]{64}$/.test(
            secret
          )
        ) {
          return fail(403);
        }

        const cookie = open
          ? randomBytes(32)
              .toString("hex")
          : "";

        const ref = db.doc(
          "corePreviewSessions/" +
            id
        );

        const active =
          await db.runTransaction(
            async tx => {
              const s = (
                await tx.get(ref)
              ).data();

              if (
                !s ||

                s.mode !== mode ||

                s.expires <=
                  Date.now() ||

                (
                  open
                    ? s.ticketHash !==
                        hash(secret) ||

                      !(
                        s.deadline >
                        Date.now()
                      )

                    : s.cookieHash !==
                        hash(secret)
                )
              ) {
                return null;
              }

              const p = await access(
                db,

                tx,

                s.job,

                s.owner
              );

              const local =
                previews.get(
                  s.receipt
                );

              if (
                !p?.ready ||

                p.mode !== mode ||

                p.receipt !==
                  s.receipt ||

                p.lease !==
                  s.lease ||

                p.expires !==
                  s.expires ||

                local?.lease !==
                  s.lease ||

                local.owner !==
                  s.owner ||

                local.project !==
                  p.project ||

                local.mode !==
                  mode ||

                local.host.closed
              ) {
                return null;
              }

              if (open) {
                tx.update(
                  ref,

                  {
                    ticketHash: null,

                    cookieHash:
                      hash(cookie)
                  }
                );
              }

              return local;
            }
          );

        if (!active) {
          return fail(403);
        }

        if (open) {
          const ttl = Math.max(
            0,

            Math.floor(
              (
                active.expires -
                Date.now()
              ) / 1000
            )
          );

          res.setHeader(
            "Set-Cookie",

            "__Host-preview=" +
              cookie +

              "; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=" +

              ttl
          );

          res.writeHead(
            303,

            {
              Location: "/"
            }
          );

          return res.end();
        }

        const page =
          await active.host.page(
            req.url
          );

        if (
          active.host.closed ||

          active.expires <=
            Date.now()
        ) {
          return fail(403);
        }

        if (page.status !== 200) {
          return fail(page.status);
        }

        res.setHeader(
          "Content-Type",

          page.type
        );

        res.end(page.body);
      } catch {
        fail(503);
      }
    }
  );
}

if (
  process.argv[1] &&

  pathToFileURL(
    process.argv[1]
  ).href === import.meta.url
) {
  const [
    ,
    ,
    mode,
    image,
    port
  ] = process.argv;

  if (
    !["test", "live"].includes(
      mode
    ) ||

    !/^\d{4,5}$/.test(port) ||

    Number(port) < 1024 ||

    Number(port) > 65535
  ) {
    throw Error(
      "Invalid gateway settings"
    );
  }

  const stop =
    new AbortController();

  const server = gateway(
    (
      await hostingAPI()
    ).database(),

    mode,

    previewDomain()
  );

  const close = () => {
    server.close();

    stop.abort();
  };

  process.once(
    "SIGINT",
    close
  );

  process.once(
    "SIGTERM",
    close
  );

  server.on(
    "error",

    () => {
      process.exitCode = 1;

      close();
    }
  );

  server.listen(
    Number(port),

    "127.0.0.1"
  );

  try {
    await runHosting(
      mode,

      image,

      stop.signal
    );
  } finally {
    close();
  }
}
