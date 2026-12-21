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
  policy
} from "../src/lib/assistantPermissions.mjs";

import {
  previews
} from "./demoLifecycle.mjs";

import {
  hostingAPI,
  runHosting
} from "./startDemoHosting.mjs";

import {
  readLead,
  capture,
  withEnquiries
} from "./previewEnquiries.mjs";

import {
  withAssistant,
  message,
  directory,
  answer
} from "./previewAssistant.mjs";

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
          !/^[a-f0-9]{40}$/.test(id) ||

          host !==
            id + "." + domain
        ) {
          return fail(404);
        }

        const open =
          req.method === "POST" &&

          req.url === "/_open";

        const ask =
          req.method === "POST" &&

          req.url === "/api/assistant";

        const lead =
          req.method === "POST" &&

          req.url === "/api/enquiry";

        const workspace =
          req.method === "GET" &&

          req.url ===
            "/api/assistant?workspace=1";

        if (
          (ask || lead) &&

          req.headers.origin !==
            "https://" + host
        ) {
          return fail(403);
        }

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

            if (
              body.length > 256
            ) {
              return fail(413);
            }
          }

          secret =
            new URLSearchParams(
              body
            ).get("ticket");
        } else {
          if (
            !ask &&

            !lead &&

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

        const text = ask
          ? await message(req)
          : null;

        if (ask && !text) {
          return fail(400);
        }

        const data = lead
          ? await readLead(req)
          : null;

        if (lead && !data) {
          return fail(400);
        }

        const result =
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

              if (lead || ask || workspace) {
                const rules = await policy(
                  db,
                  tx,
                  s.job,
                  s.owner,
                  p.project,
                  mode
                );

                if (
                  !rules?.flags.assistant ||
                  (lead && !rules.flags[data.kind]) ||
                  (workspace && !rules.flags.workspace)
                ) {
                  return null;
                }
              }

              if (lead) {
                return capture(
                  db,

                  tx,

                  ref,

                  s,

                  p.project,

                  data
                );
              }

              const info =
                ask || workspace
                  ? await directory(
                      db,

                      tx,

                      s
                    )
                  : null;

              if (
                (ask || workspace) &&

                !info
              ) {
                return null;
              }

              if (ask) {
                const now =
                  Date.now();

                const fresh =
                  !s.windowStart ||

                  now -
                    s.windowStart >=
                    60000;

                const hits = fresh
                  ? 1

                  : s.hits + 1;

                if (hits > 30) {
                  return {
                    limited: true
                  };
                }

                tx.update(
                  ref,

                  {
                    hits,

                    windowStart:
                      fresh
                        ? now
                        : s.windowStart
                  }
                );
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

              return {
                active: local,

                info
              };
            }
          );

        if (!result) {
          return fail(403);
        }

        if (result.limited) {
          return fail(429);
        }

        if (result.blocked) {
          return fail(422);
        }

        if (lead) {
          res.setHeader(
            "Content-Type",

            "application/json"
          );

          return res.end(
            JSON.stringify(result)
          );
        }

        const {
          active,
          info
        } = result;

        if (workspace) {
          if (!info.linked) {
            return fail(403);
          }

          res.writeHead(
            303,

            {
              Location:
                "https://www.stockai-pro.co.za/connected/" +
                info.id
            }
          );

          return res.end();
        }

        if (ask) {
          const reply =
            await answer(
              db,

              active,

              info,

              text
            );

          if (
            active.host.closed ||

            active.expires <=
              Date.now()
          ) {
            return fail(403);
          }

          res.setHeader(
            "Content-Type",

            "application/json; charset=utf-8"
          );

          return res.end(
            JSON.stringify(reply)
          );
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

        if (
          page.status !== 200
        ) {
          return fail(page.status);
        }

        res.setHeader(
          "Content-Type",

          page.type
        );

        res.end(
          page.type === "text/html"
            ? withEnquiries(
                withAssistant(page)
              )

            : page.body
        );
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
