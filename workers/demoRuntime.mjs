import {
  spawn,
  spawnSync
} from "node:child_process";

import {
  readdirSync
} from "node:fs";

import {
  createInterface
} from "node:readline";

import {
  setTimeout as wait
} from "node:timers/promises";

if (
  process.cwd() !== "/opt/check" ||
  process.getuid?.() !== 1000
) {
  process.exit(1);
}

const input = createInterface({
  input: process.stdin,
  terminal: false
});

const origin =
  "http://127.0.0.1:3100";

let site;

function stop(code) {
  site?.kill("SIGKILL");

  process.exit(code);
}

process.on(
  "SIGTERM",
  () => stop(0)
);

input.on(
  "close",
  () => stop(0)
);

async function start(snapshot) {
  const build = spawnSync(
    process.execPath,

    [
      "runWebsite.mjs",
      "build"
    ],

    {
      input: snapshot,

      stdio: [
        "pipe",
        "ignore",
        "ignore"
      ],

      timeout: 110000,

      killSignal: "SIGKILL"
    }
  );

  if (build.status !== 0) {
    stop(1);
  }

  const dirs = readdirSync(
    "/tmp"
  ).filter(
    n => /^site-[\w-]{6}$/.test(n)
  );

  if (dirs.length !== 1) {
    stop(1);
  }

  const cwd =
    "/tmp/" + dirs[0];

  site = spawn(
    process.execPath,

    [
      "/opt/check/node_modules/next/dist/bin/next",

      "start",

      "-H",

      "127.0.0.1",

      "-p",

      "3100"
    ],

    {
      cwd,

      stdio: "ignore",

      env: {
        HOME: cwd,

        PATH:
          "/usr/local/bin:/usr/bin:/bin",

        NODE_ENV:
          "production",

        NEXT_TELEMETRY_DISABLED:
          "1"
      }
    }
  );

  site.once(
    "error",
    () => stop(1)
  );

  site.once(
    "exit",
    () => stop(1)
  );

  for (
    let i = 0;
    i < 40;
    i++
  ) {
    try {
      const r = await fetch(
        origin,

        {
          redirect: "manual",

          signal:
            AbortSignal.timeout(
              2000
            )
        }
      );

      await r.body?.cancel();

      if (
        r.status === 200 &&

        r.headers
          .get("content-type")
          ?.startsWith("text/html")
      ) {
        return;
      }
    } catch {
      // Allow the Website time to start.
    }

    await wait(250);
  }

  stop(1);
}

async function page(path) {
  if (
    typeof path !== "string" ||

    path.length > 2048 ||

    !/^\/(?!\/)[a-zA-Z0-9_./-]*(?:\?[^#\s]*)?$/.test(
      path
    )
  ) {
    throw Error();
  }

  const url = new URL(
    path,
    origin
  );

  if (
    url.origin !== origin ||

    /^\/api(?:\/|$)/i.test(
      url.pathname
    )
  ) {
    throw Error();
  }

  const res = await fetch(
    url,

    {
      redirect: "manual",

      signal:
        AbortSignal.timeout(
          8000
        )
    }
  );

  if (
    res.status !== 200 ||
    !res.body
  ) {
    await res.body?.cancel();

    return {
      status: 404
    };
  }

  const chunks = [];

  let bytes = 0;

  for await (
    const chunk of res.body
  ) {
    bytes += chunk.length;

    if (
      bytes > 4194304
    ) {
      throw Error();
    }

    chunks.push(chunk);
  }

  return {
    status: 200,

    type: res.headers.get(
      "content-type"
    ),

    data: Buffer.concat(
      chunks
    ).toString("base64")
  };
}

for await (
  const line of input
) {
  if (!site) {
    await start(line);

    console.log(
      '{"ready":true}'
    );
  } else {
    try {
      console.log(
        JSON.stringify(
          await page(
            JSON.parse(line).path
          )
        )
      );
    } catch {
      console.log(
        '{"status":400}'
      );
    }
  }
}
