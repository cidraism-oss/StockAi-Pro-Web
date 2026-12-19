import {
  createServer
} from "node:http";

import {
  pathToFileURL
} from "node:url";

const endpoint =
  "https://www.stockai-pro.co.za/api/connected/directory";

const valid = s =>
  typeof s === "string" &&
  /^[a-f0-9]{64}$/.test(s);

function clean(pages) {
  if (
    !Array.isArray(pages) ||
    !pages.length ||
    pages.length > 100
  ) {
    throw Error();
  }

  const seen = new Set();

  return pages.map(
    ({ title, path }) => {
      if (
        typeof title !== "string" ||

        !title.trim() ||

        title.length > 240 ||

        typeof path !== "string" ||

        path.length > 240 ||

        seen.has(path) ||

        !/^\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?$/.test(
          path
        ) ||

        /^\/api(\/|$)/.test(path)
      ) {
        throw Error();
      }

      seen.add(path);

      return {
        title: title.trim(),

        path
      };
    }
  );
}

async function json(
  stream,
  limit
) {
  const chunks = [];

  let size = 0;

  for await (
    const chunk of stream
  ) {
    size += chunk.length;

    if (size > limit) {
      throw Error();
    }

    chunks.push(
      Buffer.from(chunk)
    );
  }

  return JSON.parse(
    Buffer.concat(chunks)
      .toString("utf8")
  );
}

function answer(
  pages,
  message
) {
  const words = s =>
    s.normalize("NFKC")
      .toLowerCase()
      .match(
        /[\p{L}\p{N}]+/gu
      ) ?? [];

  const query =
    new Set(
      words(message)
    );

  const ranked =
    pages.map(
      page => {
        const terms =
          words(page.title);

        return {
          page,

          score:
            terms.filter(
              t => query.has(t)
            ).length /

            Math.max(
              1,
              terms.length
            )
        };
      }
    )
      .filter(
        x => x.score > 0
      )
      .sort(
        (a, b) =>
          b.score - a.score
      );

  const links =
    ranked.length

      ? ranked.map(
          x => x.page
        )

      : pages;

  return {
    kind:
      ranked.length
        ? "matches"
        : "directory",

    reply:
      links.map(
        p => p.title
      ).join(", "),

    links
  };
}

export function connector({
  id,
  secret,
  release,
  pages
}) {
  if (
    !valid(id) ||

    !valid(secret) ||

    !valid(release)
  ) {
    throw Error(
      "Invalid deployment"
    );
  }

  const local =
    clean(pages);

  let next = 0;

  let pending;

  async function pull() {
    try {
      const res =
        await fetch(
          endpoint,

          {
            headers: {
              Authorization:
                "Bearer " +
                id +
                "." +
                secret
            },

            redirect:
              "error",

            cache:
              "no-store",

            signal:
              AbortSignal.timeout(
                2500
              )
          }
        );

      if (
        res.status !== 200 ||
        !res.body
      ) {
        await res.body?.cancel();

        return local;
      }

      const data =
        await json(
          res.body,
          262144
        );

      if (
        data.protocol !== 1 ||

        data.product !== id ||

        data.release !== release
      ) {
        return local;
      }

      const remote =
        clean(data.pages);

      if (
        remote.length !==
          local.length ||

        remote.some(
          (p, i) =>
            p.path !== local[i].path
        )
      ) {
        return local;
      }

      return remote;
    } catch {
      return local;
    }
  }

  return async message => {
    if (
      typeof message !== "string" ||

      !message.trim() ||

      message.length > 1000
    ) {
      throw Error();
    }

    if (
      !pending &&
      Date.now() >= next
    ) {
      next =
        Date.now() + 15000;

      pending =
        pull().finally(
          () => {
            pending = undefined;
          }
        );
    }

    return answer(
      pending
        ? await pending
        : local,

      message
    );
  };
}

export function serve(config) {
  const ask =
    connector(config);

  let windowStart =
    Date.now();

  let count = 0;

  const server =
    createServer(
      {
        requestTimeout: 5000,

        headersTimeout: 5000
      },

      async (req, res) => {
        res.setHeader(
          "Cache-Control",
          "no-store"
        );

        const fail = code => {
          res.writeHead(
            code,

            {
              Connection:
                "close"
            }
          );

          res.end();
        };

        if (
          req.method !== "POST" ||

          req.url !== "/api/assistant"
        ) {
          return fail(404);
        }

        if (
          req.headers["content-type"]
            ?.split(";")[0]
            .trim() !== "application/json"
        ) {
          return fail(415);
        }

        if (
          Date.now() -
            windowStart >= 60000
        ) {
          count = 0;

          windowStart =
            Date.now();
        }

        if (++count > 120) {
          return fail(429);
        }

        if (
          Number(
            req.headers["content-length"]
          ) > 8192
        ) {
          return fail(413);
        }

        try {
          const body =
            await json(
              req,
              8192
            );

          const result =
            await ask(
              body.message
            );

          res.writeHead(
            200,

            {
              "Content-Type":
                "application/json"
            }
          );

          res.end(
            JSON.stringify(result)
          );
        } catch {
          if (!res.destroyed) {
            fail(400);
          }
        }
      }
    );

  server.maxConnections = 32;

  return server.listen(
    0,
    "127.0.0.1"
  );
}

if (
  process.argv[1] &&

  import.meta.url ===
    pathToFileURL(
      process.argv[1]
    ).href
) {
  try {
    const server =
      serve(
        await json(
          process.stdin,
          262144
        )
      );

    server.once(
      "listening",

      () =>
        console.log(
          server.address().port
        )
    );
  } catch {
    console.error(
      "Connector configuration rejected"
    );

    process.exitCode = 1;
  }
}
