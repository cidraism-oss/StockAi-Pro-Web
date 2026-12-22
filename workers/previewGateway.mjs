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
  matchesPreview,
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

import {
  rememberInteraction,
  readFeedback,
  submitFeedback,
  withFeedback
} from "./assistantFeedback.mjs";

import {
  resolveFeedbackContext,
  feedbackAuthoriser
} from "./feedbackAuthorisation.mjs";

import {
  withConversations,
  retain
} from "./previewConversations.mjs";

/* ==========================================
   STOCKAI CORE WEBSITE PREVIEW GATEWAY
   ========================================== */

export function gateway(
  db,
  mode,
  domain
) {
  const attempts = new Map();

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

      /* ====================================
         PREVIEW SECURITY HEADERS
         ==================================== */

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

          host !== id + "." + domain
        ) {
          return fail(404);
        }

        /* ==================================
           IDENTIFY REQUEST TYPE
           ================================== */

        const open =
          req.method === "POST" &&
          req.url === "/_open";

        const ask =
          req.method === "POST" &&
          req.url === "/api/assistant";

        const lead =
          req.method === "POST" &&
          req.url === "/api/enquiry";

        const feedback =
          req.method === "POST" &&
          req.url === "/api/feedback";

        const workspace =
          req.method === "GET" &&
          req.url === "/api/assistant?workspace=1";

        if (
          (ask || lead || feedback) &&

          req.headers.origin !==
            "https://" + host
        ) {
          return fail(403);
        }

        /* ==================================
           VALIDATE PREVIEW CREDENTIALS
           ================================== */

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
            body += part.toString("ascii");

            if (body.length > 256) {
              return fail(413);
            }
          }

          secret = new URLSearchParams(
            body
          ).get("ticket");

        } else {
          if (
            !ask &&
            !lead &&
            !feedback &&
            req.method !== "GET"
          ) {
            return fail(405);
          }

          secret = req.headers.cookie?.match(
            /(?:^|;\s*)__Host-preview=([a-f0-9]{64})(?:;|$)/
          )?.[1];
        }

        if (
          !secret ||
          !/^[a-f0-9]{64}$/.test(secret)
        ) {
          return fail(403);
        }

        /* ==================================
           ASSISTANT FEEDBACK AND LEARNING
           ================================== */

        if (feedback) {
          const input = await readFeedback(
            req
          );

          if (!input) {
            return fail(400);
          }

          const context =
            await resolveFeedbackContext(
              db,
              mode,
              id,
              secret
            );

          if (!context) {
            return fail(403);
          }

          const now = Date.now();

          for (
            const [key, value] of attempts
          ) {
            if (value.until <= now) {
              attempts.delete(key);
            }
          }

          const window =
            attempts.get(id) ?? {
              hits: 0,
              until: now + 60000
            };

          if (
            window.hits >= 30 ||

            (
              !attempts.has(id) &&
              attempts.size >= 2000
            )
          ) {
            return fail(429);
          }

          window.hits++;

          attempts.set(
            id,
            window
          );

          const result = await submitFeedback(
            db,

            context.scope,

            context.session,

            input,

            feedbackAuthoriser(
              db,
              mode,
              id,
              secret,
              context
            )
          );

          if (result.status !== 200) {
            return fail(result.status);
          }

          if (!result.saved) {
            return fail(503);
          }

          res.setHeader(
            "Content-Type",
            "application/json; charset=utf-8"
          );

          return res.end(
            JSON.stringify({
              saved: true,

              duplicate:
                result.duplicate === true
            })
          );
        }

        /* ==================================
           CUSTOMER SESSION MANAGEMENT
           ================================== */

        const cookie = open
          ? randomBytes(32).toString("hex")
          : "";

        const ref = db.doc(
          "corePreviewSessions/" + id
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

        /* ==================================
           TRANSACTIONAL ACCESS VERIFICATION
           ================================== */

        const result = await db.runTransaction(
          async tx => {
            const s = (
              await tx.get(ref)
            ).data();

            if (
              !s ||

              s.mode !== mode ||

              s.expires <= Date.now() ||

              (
                open
                  ? (
                      s.ticketHash !== hash(secret) ||

                      !(s.deadline > Date.now())
                    )
                  : s.cookieHash !== hash(secret)
              )
            ) {
              return null;
            }

            /* RETRIEVE LATEST WEBSITE VERSION */

            const p = await access(
              db,
              tx,
              s.job,
              s.owner
            );

            const local = previews.get(
              s.receipt
            );

            /* VERIFY CURRENT HOSTED REVISION */

            if (
              !matchesPreview(
                p,
                s,
                local,
                mode
              )
            ) {
              return null;
            }

            /* ==============================
               ASSISTANT PERMISSIONS
               ============================== */

            if (
              lead ||
              ask ||
              workspace
            ) {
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

                (
                  lead &&
                  !rules.flags[data.kind]
                ) ||

                (
                  workspace &&
                  !rules.flags.workspace
                )
              ) {
                return null;
              }
            }

            /* CAPTURE WEBSITE ENQUIRIES */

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

            /* RETRIEVE ASSISTANT DIRECTORY */

            const info = ask || workspace
              ? await directory(db, tx, s)
              : null;

            if (
              (ask || workspace) &&
              !info
            ) {
              return null;
            }

            /* ASSISTANT RATE LIMITING */

            if (ask) {
              const now = Date.now();

              const fresh =
                !s.windowStart ||

                now - s.windowStart >= 60000;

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

                  windowStart: fresh
                    ? now
                    : s.windowStart
                }
              );
            }

            /* ACTIVATE SINGLE-USE TICKET */

            if (open) {
              tx.update(
                ref,
                {
                  ticketHash: null,

                  cookieHash: hash(cookie)
                }
              );
            }

            return {
              active: local,

              info,

              scope: {
                owner: s.owner,

                project: p.project,

                job: s.job,

                mode
              }
            };
          }
        );

        /* ==================================
           HANDLE ACCESS RESULTS
           ================================== */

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

        /* ==================================
           CONNECTED CUSTOMER WORKSPACE
           ================================== */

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

        /* ==================================
           AI ASSISTANT RESPONSE
           ================================== */

        if (ask) {
          const reply = await answer(
            db,
            active,
            info,
            text
          );

          if (
            active.host.closed ||
            active.expires <= Date.now()
          ) {
            return fail(403);
          }

          res.setHeader(
            "Content-Type",
            "application/json; charset=utf-8"
          );

          const interaction =
            reply.business === true
              ? rememberInteraction(
                  {
                    owner: active.owner,

                    project: active.project,

                    job: info.job,

                    mode
                  },

                  info.session,

                  text,

                  reply.reply
                )
              : null;

          res.end(
            JSON.stringify({
              ...reply,

              interaction
            })
          );

          /* RETAIN AUTHORISED CONVERSATIONS */

          if (
            reply.business === true &&

            req.headers["x-core-retention"]
          ) {
            void retain(
              db,

              result.scope,

              id,

              secret,

              req.headers["x-core-retention"],

              text,

              reply.reply
            ).catch(() =>
              console.warn(
                "Preview conversation storage failed"
              )
            );
          }

          return;
        }

        /* ==================================
           ESTABLISH SECURE PREVIEW COOKIE
           ================================== */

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

        /* ==================================
           SERVE ACTIVE WEBSITE
           ================================== */

        const page = await active.host.page(
          req.url
        );

        if (
          active.host.closed ||
          active.expires <= Date.now()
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

        if (page.type !== "text/html") {
          return res.end(page.body);
        }

        /* ==================================
           INJECT WEBSITE AI CAPABILITIES
           ================================== */

        const html = withFeedback(
          withEnquiries(
            withAssistant(page)
          )
        );

        const output = await withConversations(
          db,
          result.scope,
          html
        );

        if (
          active.host.closed ||
          active.expires <= Date.now()
        ) {
          return fail(403);
        }

        res.end(output);

      } catch {
        fail(503);
      }
    }
  );
}

/* ==========================================
   START WEBSITE PREVIEW GATEWAY
   ========================================== */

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
    !["test", "live"].includes(mode) ||

    !/^\d{4,5}$/.test(port) ||

    Number(port) < 1024 ||

    Number(port) > 65535
  ) {
    throw Error(
      "Invalid gateway settings"
    );
  }

  const stop = new AbortController();

  const server = gateway(
    (await hostingAPI()).database(),

    mode,

    previewDomain()
  );

  /* GRACEFUL SERVICE SHUTDOWN */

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
