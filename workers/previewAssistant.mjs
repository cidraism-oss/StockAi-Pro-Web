import {
  hash
} from "../src/lib/previewAccess.mjs";

import {
  connector
} from "./productConnector.mjs";

const clients = new WeakMap();

const topics = new WeakMap();

export function withAssistant(page) {
  if (
    page.type !== "text/html"
  ) {
    return page.body;
  }

  const bridge = `<script>(() => {
    const send = window.fetch.bind(window);

    let latest = 0;

    window.fetch = async (url, init) => {
      if (
        url !== "/api/assistant" ||
        init?.method !== "POST"
      ) {
        return send(url, init);
      }

      const turn = ++latest;

      const panel = document.querySelector(
        'aside[aria-label="CORE"] section'
      );

      panel
        ?.querySelector("[data-core-answer]")
        ?.remove();

      const res = await send(
        url,
        {
          ...init,
          credentials: "same-origin"
        }
      );

      if (!res.ok || !panel) {
        return res;
      }

      const data = await res
        .clone()
        .json();

      if (
        turn !== latest ||

        init.signal?.aborted ||

        !panel.isConnected ||

        !data.business
      ) {
        return res;
      }

      const box =
        document.createElement("div");

      box.dataset.coreAnswer = "true";

      const output =
        document.createElement("p");

      output.setAttribute(
        "role",
        "status"
      );

      output.style.cssText =
        "white-space:pre-wrap;overflow-wrap:anywhere";

      output.textContent = data.reply;

      box.append(output);

      if (
        window.speechSynthesis &&
        window.SpeechSynthesisUtterance
      ) {
        const read =
          document.createElement("button");

        read.type = "button";

        read.textContent =
          "Read answer aloud";

        read.onclick = () => {
          speechSynthesis.cancel();

          const speech =
            new SpeechSynthesisUtterance(
              data.reply
            );

          speech.lang =
            document.documentElement.lang ||
            "en-ZA";

          speechSynthesis.speak(speech);
        };

        box.append(read);
      }

      panel
        .querySelector("form")
        ?.after(box);

      return res;
    };
  })()</script>`;

  return page.body
    .toString("utf8")
    .replace(
      /<head(?:\s[^>]*)?>/i,

      tag => tag + bridge
    );
}

export async function message(req) {
  if (
    req.headers[
      "content-type"
    ]?.split(";")[0] !==
      "application/json"
  ) {
    return null;
  }

  const parts = [];

  let size = 0;

  for await (
    const chunk of req
  ) {
    size += chunk.length;

    if (size > 8192) {
      return null;
    }

    parts.push(chunk);
  }

  try {
    const text = JSON.parse(
      Buffer.concat(parts)
        .toString("utf8")
    ).message;

    return (
      typeof text === "string" &&

      text.trim() &&

      text.length <= 1000
    )
      ? text.trim()
      : null;
  } catch {
    return null;
  }
}

export async function directory(
  db,

  tx,

  session
) {
  const {
    job,
    receipt
  } = session;

  const id = hash(
    "website-demo-v1:" + job
  );

  const link = (
    await tx.get(
      db.doc(
        "coreProductLinks/" + id
      )
    )
  ).data();

  const build = await tx.get(
    db.doc(
      "coreBuildJobs/" + job
    )
  );

  if (
    link?.protocol !== 1 ||

    link.permission !==
      "directory" ||

    !link.assistant ||

    link.assistant !==
      build.get(
        "workflow.receipts.assistant"
      ) ||

    !link.source ||

    link.source !==
      build.get(
        "workflow.receipts.generate"
      ) ||

    !Array.isArray(link.pages) ||

    !link.pages.length ||

    link.pages.length > 100
  ) {
    return null;
  }

  const pages = [];

  for (const p of link.pages) {
    if (
      typeof p?.title !==
        "string" ||

      !p.title.trim() ||

      p.title.length > 240 ||

      typeof p.path !==
        "string" ||

      p.path.length > 240 ||

      !/^\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?$/.test(
        p.path
      ) ||

      /^\/api(\/|$)/.test(
        p.path
      )
    ) {
      return null;
    }

    pages.push({
      title: p.title.trim(),

      path: p.path
    });
  }

  const linked =
    link.pack === receipt &&

    Number.isSafeInteger(
      link.version
    ) &&

    link.version > 0 &&

    /^[a-f0-9]{64}$/.test(
      link.keyHash
    );

  return {
    id,

    job,

    receipt,

    pages,

    linked,

    version: link.version,

    session: session.cookieHash
  };
}

async function navigation(
  db,

  active,

  info,

  text
) {
  const {
    job,
    receipt,
    pages,
    version
  } = info;

  let client = clients.get(
    active.host
  );

  if (
    active.mode === "live" &&

    version === 0 &&

    !client
  ) {
    try {
      const {
        issueProductKey
      } = await import(
        "../src/lib/productLinks.ts"
      );

      const config =
        await issueProductKey(
          db,

          job,

          receipt,

          0
        );

      client = {
        ask: connector(config),

        version: 1
      };

      clients.set(
        active.host,

        client
      );

      return await client.ask(
        text
      );
    } catch {
      // Retain local directory navigation
      // if the connection is unavailable.
    }
  }

  if (
    client &&

    info.linked &&

    client.version === version
  ) {
    return client.ask(text);
  }

  const words = s =>
    s.normalize("NFKC")
      .toLowerCase()
      .match(
        /[\p{L}\p{N}]+/gu
      ) ?? [];

  const terms = new Set(
    words(text)
  );

  const matches = pages.filter(
    p =>
      words(p.title).some(
        w => terms.has(w)
      )
  );

  const links =
    matches.length
      ? matches
      : pages;

  return {
    kind:
      matches.length
        ? "matches"
        : "directory",

    links,

    reply: links
      .map(p => p.title)
      .join(", "),

    connected: info.linked
  };
}

export async function answer(
  db,

  active,

  info,

  text
) {
  const {
    businessReply
  } = await import(
    "./businessReply.ts"
  );

  let history = topics.get(
    active.host
  );

  if (!history) {
    history = new Map();

    topics.set(
      active.host,

      history
    );
  }

  const previous = history.get(
    info.session
  );

  const scope = {
    owner: active.owner,

    project: active.project,

    mode: active.mode,

    job: info.job
  };

  const [
    nav,
    result
  ] = await Promise.all([
    navigation(
      db,

      active,

      info,

      text
    ),

    businessReply(
      db,

      scope,

      text,

      previous?.until > Date.now()
        ? previous.code
        : ""
    )
  ]);

  history.delete(
    info.session
  );

  if (
    info.session &&
    result.code
  ) {
    if (
      history.size >= 128
    ) {
      history.delete(
        history.keys().next().value
      );
    }

    history.set(
      info.session,

      {
        code: result.code,

        until:
          Date.now() + 300000
      }
    );
  }

  return {
    ...nav,

    business: true,

    reply: result.reply
  };
}
