import {
  execFileSync
} from "node:child_process";

import {
  setTimeout as sleep
} from "node:timers/promises";

import {
  pathToFileURL
} from "node:url";

import {
  isDeepStrictEqual as equal
} from "node:util";

import {
  hash
} from "../src/lib/previewAccess.mjs";

import {
  loadService
} from "./startWebsite.mjs";

import {
  connector
} from "./productConnector.mjs";

import {
  provisionDirectory
} from "./websiteCredentials.mjs";

import {
  continuousHost,
  runPrivate
} from "./websiteRuntime.mjs";

import {
  publicLinks
} from "../src/lib/socialLinks.ts";

const valid = (x) =>
  typeof x === "string" &&
  /^[a-f0-9]{64}$/.test(x);

const endpoint =
  "https://www.stockai-pro.co.za/api/connected/directory";

/* ==========================================
   WEBSITE SERVICE VISIBILITY
   ========================================== */

async function visibility(
  db,
  api,
  id
) {
  const flags = {
    shop: false,
    booking: false
  };

  try {
    const result = await db.runTransaction(
      async (tx) => {
        const plan = await tx.get(
          db.doc(
            "coreWebsiteConversionPlans/" + id
          )
        );

        const owner = plan.get("owner");

        const project = plan.get("project");

        const status = {
          shop: false,
          booking: false
        };

        for (
          const key of [
            "shop",
            "booking"
          ]
        ) {
          if (
            !plan.get("modules")?.includes(key)
          ) {
            continue;
          }

          try {
            const {
              root
            } = await api.productionAccess(
              db,
              tx,
              owner,
              owner,
              project,
              "read",
              key
            );

            if (
              (await tx.get(root))
                .get("activeReviewId") !== id
            ) {
              continue;
            }

            if (key === "shop") {
              const pub =
                plan.get("publicCatalogue");

              status.shop =
                pub?.enabled === true &&

                !!pub.title?.trim() &&

                Array.isArray(
                  pub.productIds
                ) &&

                pub.productIds.length > 0;
            } else {
              const slots = root
                .collection("_releases")
                .doc(id)
                .collection("bookingSlots");

              status.booking = !(
                await tx.get(
                  slots
                    .where(
                      "openAt",
                      ">",
                      Date.now()
                    )
                    .limit(1)
                )
              ).empty;
            }
          } catch (error) {
            if (
              !(error instanceof api.AccessDenied)
            ) {
              throw error;
            }
          }
        }

        try {
          const {
            root
          } = await api.productionAccess(
            db,
            tx,
            owner,
            owner,
            project,
            "read",
            "ai"
          );

          if (
            (await tx.get(root))
              .get("activeReviewId") === id
          ) {
            const social = await tx.get(
              root
                .collection("_system")
                .doc("social-v1")
            );

            status.links = publicLinks(
              social.get("links")
            );
          }
        } catch {
          status.links = [];
        }

        return status;
      }
    );

    Object.assign(
      flags,
      result
    );
  } catch {
    /* Unavailable services remain hidden. */
  }

  return {
    status: 200,

    type: "text/html",

    body: Buffer.from(
      JSON.stringify(flags)
        .replaceAll("<", "\\u003c")
    )
  };
}

/* ==========================================
   LIVE CUSTOMER WEBSITE CONNECTIONS
   ========================================== */

function contactLink(
  page,
  id
) {
  if (
    !valid(id) ||

    page.status !== 200 ||

    page.type !== "text/html" ||

    !Buffer.isBuffer(page.body)
  ) {
    return page;
  }

  const html = page.body.toString("utf8");

  if (
    !Buffer.from(html).equals(page.body) ||

    !/<\/head>/i.test(html)
  ) {
    return page;
  }

  const script = `<script>
window.addEventListener("load", function() {
  const nodes = [
    ...document.querySelectorAll(
      '[data-stockai-action][data-release="${id}"]'
    )
  ];

  const profiles = document.createElement("nav");

  profiles.setAttribute(
    "aria-label",
    "Social links"
  );

  profiles.style.cssText =
    "display:flex;gap:12px;flex-wrap:wrap;justify-content:center;padding:16px";

  let last = "";

  let seq = 0;

  async function update() {
    const n = ++seq;

    let flags = {};

    try {
      const res = await fetch(
        "/stockai-services",
        {
          cache: "no-store",

          signal:
            AbortSignal.timeout(6000)
        }
      );

      if (res.ok) {
        flags = await res.json();
      }
    } catch {}

    if (seq !== n) return;

    const links = Array.isArray(flags?.links)
      ? flags.links
      : [];

    const snapshot = JSON.stringify(links);

    if (snapshot !== last) {
      last = snapshot;

      profiles.replaceChildren();

      for (const item of links) {
        const a = document.createElement("a");

        a.href = item.url;

        a.target = "_blank";

        a.rel = "noopener noreferrer";

        a.textContent = item.label;

        a.style.cssText =
          "display:inline-block;border:1px solid currentColor;border-radius:8px;padding:8px 14px;color:inherit";

        profiles.appendChild(a);
      }
    }

    if (!links.length) {
      profiles.remove();
    } else if (!profiles.isConnected) {
      document.body.appendChild(profiles);
    }

    for (const node of nodes) {
      const key = node.dataset.stockaiAction;

      if (flags?.[key] !== true) {
        node.replaceChildren();

        continue;
      }

      if (node.firstChild) continue;

      const link = document.createElement("a");

      link.href =
        "https://www.stockai-pro.co.za/" +
        (key === "shop" ? "shop" : "book") +
        "/${id}";

      link.textContent = node.dataset.label;

      link.rel = "noreferrer";

      node.appendChild(link);
    }
  }

  update();

  window.addEventListener(
    "pageshow",
    e => {
      if (e.persisted) update();
    }
  );

  document.addEventListener(
    "visibilitychange",
    () => {
      if (!document.hidden) update();
    }
  );

  setInterval(
    () => {
      if (!document.hidden) update();
    },
    60000
  );
});

document.addEventListener(
  "click",
  function(event) {
    if (
      !(event.target instanceof Element) ||
      !event.target.closest(
        'aside[aria-label="CORE"] button[aria-expanded]'
      )
    ) {
      return;
    }

    requestAnimationFrame(function() {
      const panel = document.querySelector(
        'aside[aria-label="CORE"] > section'
      );

      if (
        !panel ||
        panel.querySelector("[data-stockai-enquiry]")
      ) {
        return;
      }

      const a = document.createElement("a");

      a.dataset.stockaiEnquiry = "1";

      a.href =
        "https://www.stockai-pro.co.za/enquiry/${id}";

      a.target = "_blank";

      a.rel = "noopener noreferrer";

      a.textContent = "Contact this business";

      a.style.cssText =
        "display:block;color:#67e8f9;text-decoration:underline;padding:8px";

      panel.appendChild(a);
    });
  },
  true
);
</script>`;

  const body = Buffer.from(
    html.replace(
      /<\/head>/i,
      (tag) => script + tag
    )
  );

  return body.length <= 4194304
    ? {
        ...page,
        body
      }
    : page;
}

/* ==========================================
   CONNECTED DIRECTORY VERIFICATION
   ========================================== */

async function verifyDirectory(
  config,
  signal
) {
  const response = await fetch(
    endpoint,
    {
      headers: {
        Authorization:
          "Bearer " +
          config.id +
          "." +
          config.secret
      },

      cache:
        "no-store",

      redirect:
        "error",

      signal:
        AbortSignal.any([
          signal,
          AbortSignal.timeout(5000)
        ])
    }
  );

  if (
    response.status !== 200 ||
    !response.body
  ) {
    await response.body?.cancel();

    throw Error(
      "Directory access unavailable"
    );
  }

  let size = 0;

  const parts = [];

  for await (const part of response.body) {
    size += part.length;

    if (size > 262144) {
      throw Error(
        "Directory response too large"
      );
    }

    parts.push(part);
  }

  const data = JSON.parse(
    Buffer.concat(parts).toString("utf8")
  );

  const pages = config.pages.map(
    ({ title, path }) => ({
      title,
      path
    })
  );

  if (
    data.protocol !== 1 ||

    data.product !== config.id ||

    data.release !== config.release ||

    !equal(data.pages, pages)
  ) {
    throw Error(
      "Directory does not match release"
    );
  }
}

/* ==========================================
   CONNECTED WEBSITE HOSTING
   ========================================== */

export async function hostConnected(
  db,
  id,
  image,
  signal,
  api,
  attach = () => {}
) {
  if (
    !valid(id) ||
    !valid(image)
  ) {
    throw Error(
      "Invalid hosting identity"
    );
  }

  const ref = db.doc(
    "coreWebsiteRuntimes/" + id
  );

  const ready = await db.runTransaction(
    async (tx) => {
      const row = await tx.get(ref);

      if (
        !row.exists ||

        row.get("public") !== false ||

        row.get("plan.target.image") !== image
      ) {
        return false;
      }

      const state = row.get("state");

      if (state === "queued") {
        return true;
      }

      if (
        ![
          "starting",
          "private_running"
        ].includes(state) ||

        !Number.isSafeInteger(
          row.get("leaseUntil")
        ) ||

        row.get("leaseUntil") > Date.now()
      ) {
        return false;
      }

      tx.update(
        ref,
        {
          state:
            "queued",

          leaseUntil:
            0,

          token:
            null
        }
      );

      return true;
    }
  );

  if (!ready) return false;

  signal.throwIfAborted();

  const config = await provisionDirectory(
    db,
    id
  );

  const ask = connector(config);

  const link = db.doc(
    "coreProductLinks/" + config.id
  );

  const keyHash = hash(config.secret);

  let detach;

  try {
    return await runPrivate(
      db,

      id,

      image,

      signal,

      api,

      async (
        pinned,
        snapshot,
        active
      ) => {
        let token;

        /* RUNTIME AUTHORISATION */

        async function guard() {
          active.throwIfAborted();

          const [
            row,
            product
          ] = await db.getAll(
            ref,
            link
          );

          const current =
            row.get("token");

          if (
            !current ||

            (
              token &&
              token !== current
            ) ||

            (
              !token &&
              row.get("state") !== "starting"
            ) ||

            ![
              "starting",
              "private_running"
            ].includes(row.get("state")) ||

            !(
              row.get("leaseUntil") >
              Date.now()
            ) ||

            row.get("public") !== false ||

            row.get("plan.target.digest") !==
              snapshot.digest ||

            row.get("plan.directory.product") !==
              config.id ||

            row.get("plan.directory.release") !==
              config.release ||

            row.get("credential.version") !==
              product.get("version") ||

            product.get("paused") !== false ||

            product.get("keyHash") !== keyHash
          ) {
            throw Error(
              "Hosting authorisation changed"
            );
          }

          token = current;

          active.throwIfAborted();
        }

        await guard();

        await verifyDirectory(
          config,
          active
        );

        const host = await continuousHost(
          pinned,
          snapshot,
          active
        );

        let next = Date.now() + 60000;

        try {
          await guard();

          detach = await attach({
            id,

            signal:
              active,

            page: async (path) => {
              await guard();

              if (path === "/stockai-services") {
                return visibility(
                  db,
                  api,
                  id
                );
              }

              return contactLink(
                await host.page(path),
                id
              );
            },

            assistant: async (message) => {
              await guard();

              return ask(message);
            }
          });

          /* CONTINUOUS HOST MONITORING */

          return {
            get closed() {
              return host.closed;
            },

            close: () => host.close(),

            async page(path) {
              if (Date.now() >= next) {
                await guard();

                await verifyDirectory(
                  config,
                  active
                );

                next = Date.now() + 60000;
              }

              return host.page(path);
            }
          };
        } catch (error) {
          host.close();

          throw error;
        }
      }
    );
  } finally {
    if (typeof detach === "function") {
      await detach();
    }
  }
}

/* ==========================================
   STANDALONE WEBSITE HOSTING WORKER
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
    image,
    id
  ] = process.argv;

  const stop = new AbortController();

  process.once(
    "SIGINT",
    () => stop.abort()
  );

  process.once(
    "SIGTERM",
    () => stop.abort()
  );

  let db;

  try {
    if (
      !valid(image) ||

      !valid(id) ||

      process.platform !== "linux" ||

      !process.getuid?.()
    ) {
      throw Error(
        "Invalid worker configuration"
      );
    }

    const inspect = (...args) =>
      execFileSync(
        "/usr/bin/podman",

        args,

        {
          encoding:
            "utf8",

          timeout:
            15000,

          env: {
            PATH:
              "/usr/bin:/bin",

            HOME:
              process.env.HOME,

            XDG_RUNTIME_DIR:
              process.env.XDG_RUNTIME_DIR
          }
        }
      ).trim();

    if (
      inspect(
        "info",
        "--format",
        "{{.Host.Security.Rootless}}"
      ) !== "true" ||

      inspect(
        "image",
        "inspect",
        "--format",
        "{{.Id}}",
        image
      ).replace(
        /^sha256:/,
        ""
      ) !== image
    ) {
      throw Error(
        "Unverified host"
      );
    }

    const {
      preflight
    } = await loadService();

    const api = await import(
      "../src/lib/productionAccess.ts"
    );

    const {
      database
    } = await import(
      "../src/lib/store.ts"
    );

    await preflight(
      image,
      stop.signal
    );

    db = database();

    while (
      !stop.signal.aborted &&

      (
        await hostConnected(
          db,
          id,
          image,
          stop.signal,
          api
        )
      )
    ) {
      await sleep(
        1000,
        undefined,
        {
          signal:
            stop.signal
        }
      );
    }
  } catch {
    if (!stop.signal.aborted) {
      console.error(
        "Connected website hosting stopped"
      );

      process.exitCode = 1;
    }
  } finally {
    await db?.terminate();
  }
}
