import {
  FieldValue
} from "firebase-admin/firestore";

import {
  classify,
  dayKey
} from "../src/lib/previewInsights.mjs";

import {
  randomBytes
} from "node:crypto";

import {
  hash
} from "../src/lib/previewAccess.mjs";

import {
  feedbackContext
} from "./feedbackAuthorisation.mjs";

function matches(a, b) {
  return (
    a?.owner === b.owner &&
    a.project === b.project &&
    a.job === b.job &&
    a.mode === b.mode
  );
}

async function preference(db, tx, scope) {
  const ref = db.doc(
    "coreBuildJobs/" +
      scope.job +
      "/settings/conversations"
  );

  const value = (
    await tx.get(ref)
  ).data();

  if (
    !value ||
    !matches(value, scope) ||
    ![7, 30, 90].includes(value.days) ||
    !Number.isSafeInteger(value.revision) ||
    value.revision < 1
  ) {
    return null;
  }

  return {
    days: value.days,
    revision: value.revision
  };
}

function install(days, revision) {
  const send = window.fetch.bind(window);

  let box;
  let stats;

  function mount() {
    const form = document.querySelector(
      'aside[aria-label="CORE"] section form'
    );

    if (
      !form ||
      form.contains(box ?? null)
    ) {
      return;
    }

    const label =
      document.createElement("label");

    label.style.cssText =
      "display:block;margin:10px 0;" +
      "font-size:14px;line-height:1.4";

    box = document.createElement("input");

    box.type = "checkbox";
    box.autocomplete = "off";
    box.checked = false;

    label.append(
      box,

      " Allow this business to save my next typed or spoken question " +

      "as text and the assistant’s reply for private review for " +

      days +

      " days. Optional. Avoid personal or sensitive details."
    );

    stats = document.createElement("input");

    stats.type = "checkbox";
    stats.autocomplete = "off";
    stats.checked = false;

    const second =
      document.createElement("label");

    second.style.cssText =
      label.style.cssText;

    second.append(
      stats,

      " Let StockAI-Pro count the topic and response type of my next " +

      "question in combined statistics. No chat text is shared in this report. Optional."
    );

    form.prepend(label, second);
  }

  new MutationObserver(mount).observe(
    document.documentElement,
    {
      childList: true,
      subtree: true
    }
  );

  mount();

  window.addEventListener(
    "pageshow",
    () => {
      if (box) {
        box.checked = stats.checked = false;
      }
    }
  );

  window.fetch = (url, init) => {
    if (
      url !== "/api/assistant" ||
      init?.method !== "POST"
    ) {
      return send(url, init);
    }

    const headers = new Headers(
      init.headers
    );

    headers.delete("X-Core-Retention");

    const save =
      box?.isConnected && box.checked;

    const share =
      stats?.isConnected && stats.checked;

    if (box) {
      box.checked = stats.checked = false;
    }

    if (save || share) {
      const suffix = share
        ? save
          ? ":both"
          : ":stats"
        : "";

      headers.set(
        "X-Core-Retention",

        days + ":" + revision + suffix
      );
    }

    return send(
      url,
      {
        ...init,
        headers
      }
    );
  };
}

export async function withConversations(
  db,
  scope,
  html
) {
  try {
    const config = await db.runTransaction(
      tx => preference(db, tx, scope)
    );

    if (!config) {
      return html;
    }

    return html.replace(
      /<\/head>/i,

      () =>
        "<script>(" +

        install.toString() +

        ")(" +

        config.days +

        "," +

        config.revision +

        ")</script></head>"
    );

  } catch {
    return html;
  }
}

export async function retain(
  db,
  scope,
  id,
  secret,
  consent,
  question,
  answer
) {
  if (
    typeof consent !== "string" ||

    !/^(7|30|90):[1-9]\d{0,15}(?::both|:stats)?$/.test(
      consent
    ) ||

    typeof question !== "string" ||

    !question.trim() ||

    question.length > 1000 ||

    typeof answer !== "string" ||

    !answer.trim() ||

    answer.length > 16000
  ) {
    return false;
  }

  const ref = db.doc(
    "coreBuildJobs/" +

    scope.job +

    "/previewConversations/" +

    randomBytes(32).toString("hex")
  );

  const createdAt = new Date();

  const [
    days,
    revision,
    option
  ] = consent.split(":");

  return db.runTransaction(
    async tx => {
      const context = await feedbackContext(
        db,
        tx,
        scope.mode,
        id,
        secret
      );

      if (
        !context ||
        !matches(context.scope, scope)
      ) {
        return false;
      }

      const config = await preference(
        db,
        tx,
        scope
      );

      if (
        !config ||

        days !== String(config.days) ||

        revision !== String(config.revision) ||

        context.expires <= Date.now()
      ) {
        return false;
      }

      if (option) {
        const {
          topic,
          outcome
        } = classify(question, answer);

        const daily = db.doc(
          "corePreviewInsights/" +

          scope.mode +

          "-" +

          dayKey(createdAt.getTime())
        );

        tx.set(
          daily,
          {
            count: FieldValue.increment(1),

            [topic]: FieldValue.increment(1),

            [outcome]: FieldValue.increment(1)
          },
          {
            merge: true
          }
        );
      }

      if (option !== "stats") {
        tx.create(
          ref,
          {
            ...context.scope,

            thread: hash(
              "preview-history-v1:" +

              scope.job +

              ":" +

              context.session
            ),

            question,

            answer,

            createdAt,

            expiresAt: new Date(
              createdAt.getTime() +
                config.days * 86400000
            ),

            days: config.days,

            revision: config.revision,

            consent: true,

            visibility: "private",

            centralSharing: false
          }
        );
      }

      return true;
    }
  );
}
