import {
  randomUUID,
  createHash
} from "node:crypto";

const INTERACTION_TTL =
  15 * 60 * 1000;

const MAX_INTERACTIONS = 2000;

const MAX_SESSION_INTERACTIONS = 30;

const interactions = new Map();

const ratings = new Set([
  "helpful",
  "unhelpful",
  "incorrect",
  "unanswered"
]);

function digest(value) {
  return createHash("sha256")
    .update(value)
    .digest("hex");
}

function validScope(scope) {
  return (
    !!scope &&

    [
      scope.owner,
      scope.project,
      scope.job
    ].every(
      value =>
        typeof value === "string" &&

        value.length > 0 &&

        value.length <= 200 &&

        value !== "." &&

        value !== ".." &&

        !/[\/\x00-\x1f]/.test(value)
    ) &&

    ["test", "live"].includes(
      scope.mode
    )
  );
}

function validSession(session) {
  return (
    typeof session === "string" &&

    /^[a-f0-9]{64}$/.test(session)
  );
}

function sameScope(a, b) {
  return (
    a.owner === b.owner &&

    a.project === b.project &&

    a.job === b.job &&

    a.mode === b.mode
  );
}

function prune() {
  const now = Date.now();

  for (
    const [id, item] of interactions
  ) {
    if (
      item.expires <= now &&

      !item.pending
    ) {
      interactions.delete(id);
    }
  }
}

function sessionCount(session) {
  let count = 0;

  for (
    const item of interactions.values()
  ) {
    if (item.session === session) {
      count++;
    }
  }

  return count;
}

export function rememberInteraction(
  scope,
  session,
  question,
  reply
) {
  if (
    !validScope(scope) ||

    !validSession(session) ||

    typeof question !== "string" ||

    !question.trim() ||

    question.length > 1000 ||

    typeof reply !== "string" ||

    !reply.trim() ||

    reply.length > 12000
  ) {
    return null;
  }

  prune();

  const sessionKey = digest(session);

  if (
    sessionCount(sessionKey) >=
      MAX_SESSION_INTERACTIONS
  ) {
    for (
      const [id, item] of interactions
    ) {
      if (
        item.session === sessionKey &&

        !item.pending
      ) {
        interactions.delete(id);

        break;
      }
    }
  }

  if (
    sessionCount(sessionKey) >=
      MAX_SESSION_INTERACTIONS
  ) {
    return null;
  }

  if (
    interactions.size >=
      MAX_INTERACTIONS
  ) {
    for (
      const [id, item] of interactions
    ) {
      if (!item.pending) {
        interactions.delete(id);

        break;
      }
    }
  }

  if (
    interactions.size >=
      MAX_INTERACTIONS
  ) {
    return null;
  }

  const id = randomUUID();

  interactions.set(id, {
    scope: {
      owner: scope.owner,

      project: scope.project,

      job: scope.job,

      mode: scope.mode
    },

    session: sessionKey,

    question: question.trim(),

    answer: reply.trim(),

    created: Date.now(),

    expires:
      Date.now() + INTERACTION_TTL,

    pending: false,

    submitted: false
  });

  return id;
}

export async function readFeedback(req) {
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
    const data = JSON.parse(
      Buffer.concat(parts)
        .toString("utf8")
    );

    if (
      !data ||

      typeof data !== "object" ||

      Array.isArray(data) ||

      data.consent !== true ||

      typeof data.interaction !==
        "string" ||

      !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(
        data.interaction
      ) ||

      !ratings.has(data.rating)
    ) {
      return null;
    }

    const comment =
      data.comment ?? "";

    if (
      typeof comment !== "string" ||

      comment.length > 1000 ||

      /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(
        comment
      )
    ) {
      return null;
    }

    return {
      interaction:
        data.interaction.toLowerCase(),

      rating: data.rating,

      comment: comment.trim(),

      consent: true
    };
  } catch {
    return null;
  }
}

export async function submitFeedback(
  db,
  scope,
  session,
  data,
  authorise
) {
  if (
    !validScope(scope) ||

    !validSession(session) ||

    !data ||

    data.consent !== true ||

    !ratings.has(data.rating) ||

    typeof data.comment !== "string" ||

    data.comment.length > 1000 ||

    typeof authorise !== "function"
  ) {
    return {
      status: 400
    };
  }

  prune();

  const item = interactions.get(
    data.interaction
  );

  if (
    !item ||

    item.expires <= Date.now() ||

    !sameScope(item.scope, scope) ||

    item.session !== digest(session)
  ) {
    return {
      status: 403
    };
  }

  if (item.pending) {
    return {
      status: 409
    };
  }

  item.pending = true;

  try {
    const {
      recordFeedback
    } = await import(
      "../src/lib/assistantLearning.ts"
    );

    const result =
      await db.runTransaction(
        async tx => {
          const allowed =
            await authorise(tx);

          if (
            allowed !== true ||

            item.expires <= Date.now()
          ) {
            return {
              status: 403
            };
          }

          if (item.submitted) {
            return {
              status: 200,

              saved: true,

              duplicate: true
            };
          }

          const guard =
            await tx.get(
              db.doc(
                "settings/buildGuard"
              )
            );

          const rules =
            guard.get("rules") ?? [];

          const saved =
            await recordFeedback(
              db,

              tx,

              scope,

              {
                question:
                  item.question,

                answer:
                  item.answer,

                rating:
                  data.rating,

                comment:
                  data.comment
              },

              rules,

              data.interaction
            );

          return {
            status: 200,

            saved: true,

            duplicate:
              saved.duplicate
          };
        }
      );

    if (result.saved) {
      item.submitted = true;
    }

    return result;
  } catch (error) {
    if (
      error instanceof Error &&

      error.message ===
        "Learning content requires review"
    ) {
      return {
        status: 422
      };
    }

    return {
      status: 503
    };
  } finally {
    item.pending = false;
  }
}

export function clearSessionFeedback(
  session
) {
  if (!validSession(session)) {
    return 0;
  }

  const key = digest(session);

  let removed = 0;

  for (
    const [id, item] of interactions
  ) {
    if (
      item.session === key &&

      !item.pending
    ) {
      interactions.delete(id);

      removed++;
    }
  }

  return removed;
}

function installFeedback() {
  const send =
    window.fetch.bind(window);

  let latest = 0;

  window.fetch = async (
    url,
    init
  ) => {
    if (
      url !== "/api/assistant" ||

      init?.method !== "POST"
    ) {
      return send(url, init);
    }

    const turn = ++latest;

    const response =
      await send(url, init);

    if (
      !response.ok ||

      turn !== latest ||

      init.signal?.aborted
    ) {
      return response;
    }

    let result;

    try {
      result = await response
        .clone()
        .json();
    } catch {
      return response;
    }

    if (
      turn !== latest ||

      init.signal?.aborted ||

      !result.business ||

      typeof result.interaction !==
        "string"
    ) {
      return response;
    }

    const answer =
      document.querySelector(
        "aside[aria-label='CORE'] [data-core-answer]"
      );

    if (
      !answer ||

      !answer.isConnected
    ) {
      return response;
    }

    answer
      .querySelector(
        "[data-core-feedback]"
      )
      ?.remove();

    const panel =
      document.createElement(
        "div"
      );

    panel.dataset.coreFeedback =
      "true";

    const heading =
      document.createElement("p");

    heading.textContent =
      "Was this answer helpful?";

    const form =
      document.createElement("form");

    const rating =
      document.createElement(
        "select"
      );

    rating.name = "rating";

    rating.setAttribute(
      "aria-label",

      "Answer rating"
    );

    rating.required = true;

    const placeholder =
      document.createElement(
        "option"
      );

    placeholder.value = "";

    placeholder.textContent =
      "Select feedback";

    rating.append(placeholder);

    for (
      const [value, label] of [
        [
          "helpful",

          "Helpful"
        ],

        [
          "unhelpful",

          "Not helpful"
        ],

        [
          "incorrect",

          "Incorrect information"
        ],

        [
          "unanswered",

          "Question not answered"
        ]
      ]
    ) {
      const option =
        document.createElement(
          "option"
        );

      option.value = value;

      option.textContent = label;

      rating.append(option);
    }

    const comment =
      document.createElement(
        "textarea"
      );

    comment.name = "comment";

    comment.maxLength = 1000;

    comment.placeholder =
      "Optional feedback. Do not include confidential or personal information.";

    comment.setAttribute(
      "aria-label",

      "Optional feedback"
    );

    const consentLabel =
      document.createElement(
        "label"
      );

    const consent =
      document.createElement(
        "input"
      );

    consent.type = "checkbox";

    consent.required = true;

    consentLabel.append(
      consent,

      document.createTextNode(
        " I agree to save this question, answer and feedback for private business review."
      )
    );

    const submit =
      document.createElement(
        "button"
      );

    submit.type = "submit";

    submit.textContent =
      "Submit feedback";

    const status =
      document.createElement("p");

    status.setAttribute(
      "role",

      "status"
    );

    form.append(
      rating,

      comment,

      consentLabel,

      submit,

      status
    );

    panel.append(
      heading,

      form
    );

    answer.append(panel);

    form.onsubmit = async event => {
      event.preventDefault();

      if (
        submit.disabled ||

        !consent.checked ||

        !rating.value
      ) {
        return;
      }

      submit.disabled = true;

      try {
        const response =
          await send(
            "/api/feedback",

            {
              method: "POST",

              credentials:
                "same-origin",

              redirect: "error",

              headers: {
                "Content-Type":
                  "application/json"
              },

              body: JSON.stringify({
                interaction:
                  result.interaction,

                rating:
                  rating.value,

                comment:
                  comment.value,

                consent: true
              }),

              signal:
                AbortSignal.timeout(
                  15000
                )
            }
          );

        if (response.ok) {
          form.textContent =
            "Thank you. Your feedback has been saved for business review.";

          return;
        }

        status.textContent =
          response.status === 403
            ? "Feedback session expired or unavailable."

            : response.status === 422
              ? "Feedback contains restricted content."

              : response.status === 409
                ? "Feedback is being processed. Please retry."

                : "Feedback could not be confirmed.";
      } catch {
        status.textContent =
          "Connection interrupted. Please retry.";
      } finally {
        submit.disabled = false;
      }
    };

    return response;
  };
}

export function withFeedback(html) {
  if (
    typeof html !== "string"
  ) {
    return html;
  }

  return html.replace(
    /<\/head>/i,

    () =>
      "<script>(" +

      installFeedback.toString() +

      ")()</script></head>"
  );
}
