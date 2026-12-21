import {
  spawn,
  execFile
} from "node:child_process";

import {
  randomUUID
} from "node:crypto";

import {
  readFileSync
} from "node:fs";

const podman =
  "/usr/bin/podman";

const runtime = readFileSync(
  new URL(
    "./demoRuntime.mjs",
    import.meta.url
  ),

  "utf8"
);

const types = new Set([
  "text/html",

  "text/css",

  "text/javascript",

  "application/javascript",

  "image/png",

  "image/jpeg",

  "image/webp",

  "image/gif",

  "image/x-icon",

  "font/woff2"
]);

export async function startDemo(
  image,
  snapshot,
  signal
) {
  signal.throwIfAborted();

  if (
    process.platform !== "linux" ||

    !process.getuid?.() ||

    !/^[a-f0-9]{64}$/.test(image)
  ) {
    throw Error(
      "Invalid demo runner"
    );
  }

  const {
    base,
    digest,
    files
  } = snapshot;

  const payload =
    JSON.stringify({
      base,

      digest,

      files: [...files]
    });

  if (
    !payload ||

    Buffer.byteLength(payload) >
      50000000
  ) {
    throw Error(
      "Invalid package"
    );
  }

  const name =
    "stockai-demo-" + randomUUID();

  const env = {
    PATH: "/usr/bin:/bin",

    HOME: process.env.HOME,

    XDG_RUNTIME_DIR:
      process.env.XDG_RUNTIME_DIR
  };

  const child = spawn(
    podman,

    [
      "run",

      "--rm",

      "-i",

      "--pull=never",

      "--name",

      name,

      "--network=none",

      "--http-proxy=false",

      "--read-only",

      "--read-only-tmpfs=false",

      "--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=512m,mode=1777",

      "--cap-drop=all",

      "--security-opt=no-new-privileges",

      "--user=1000:1000",

      "--memory=2g",

      "--memory-swap=2g",

      "--cpus=2",

      "--pids-limit=128",

      "--timeout=2100",

      "--log-driver=none",

      image,

      "--input-type=module",

      "-e",

      runtime
    ],

    {
      env,

      stdio: [
        "pipe",
        "pipe",
        "ignore"
      ]
    }
  );

  let closed = false;

  let pending;

  let buffer = "";

  let timer;

  function close() {
    if (closed) {
      return;
    }

    closed = true;

    clearTimeout(timer);

    signal.removeEventListener(
      "abort",
      close
    );

    child.stdin.destroy();

    child.kill("SIGKILL");

    execFile(
      podman,

      [
        "rm",

        "--force",

        "--ignore",

        name
      ],

      {
        env,

        timeout: 15000
      },

      () => {}
    );

    pending?.reject(
      Error("Demo stopped")
    );

    pending = undefined;
  }

  signal.addEventListener(
    "abort",

    close,

    {
      once: true
    }
  );

  child
    .on("error", close)
    .on("exit", close);

  child.stdin.on(
    "error",
    close
  );

  child.stdout
    .on("error", close)
    .on("end", close);

  child.stdout.setEncoding(
    "utf8"
  );

  child.stdout.on(
    "data",

    chunk => {
      buffer += chunk;

      if (
        !pending ||

        buffer.length > 5600000
      ) {
        return close();
      }

      if (
        !buffer.includes("\n")
      ) {
        return;
      }

      try {
        const value =
          JSON.parse(buffer);

        buffer = "";

        clearTimeout(timer);

        pending.resolve(value);

        pending = undefined;
      } catch {
        close();
      }
    }
  );

  function exchange(
    line,
    ms
  ) {
    return new Promise(
      (resolve, reject) => {
        if (
          closed ||
          pending
        ) {
          return reject(
            Error(
              "Demo unavailable"
            )
          );
        }

        pending = {
          resolve,
          reject
        };

        timer = setTimeout(
          close,
          ms
        );

        child.stdin.write(
          line + "\n"
        );
      }
    );
  }

  let tail =
    Promise.resolve();

  let waiting = 0;

  async function page(path) {
    if (
      closed ||

      waiting >= 32 ||

      typeof path !== "string" ||

      path.length > 2048
    ) {
      throw Error(
        "Demo unavailable"
      );
    }

    waiting++;

    const task = tail.then(
      () => exchange(
        JSON.stringify({
          path
        }),

        10000
      )
    );

    tail = task.catch(
      () => {}
    );

    try {
      const r = await task;

      if (
        r.status === 404 ||

        r.status === 400
      ) {
        return {
          status: r.status
        };
      }

      const type = String(
        r.type
      )
        .split(";")[0]
        .trim()
        .toLowerCase();

      if (
        r.status !== 200 ||

        !types.has(type) ||

        typeof r.data !== "string"
      ) {
        throw Error(
          "Invalid preview response"
        );
      }

      const body = Buffer.from(
        r.data,

        "base64"
      );

      if (
        body.length > 4194304
      ) {
        throw Error(
          "Preview too large"
        );
      }

      return {
        status: 200,

        type,

        body
      };
    } finally {
      waiting--;
    }
  }

  try {
    if (
      (
        await exchange(
          payload,

          145000
        )
      ).ready !== true
    ) {
      throw Error(
        "Startup failed"
      );
    }

    const home =
      await page("/");

    if (
      home.type !== "text/html" ||

      !home.body.length
    ) {
      throw Error(
        "Homepage unavailable"
      );
    }

    return {
      page,

      close,

      get closed() {
        return closed;
      }
    };
  } catch (error) {
    close();

    throw error;
  }
}
