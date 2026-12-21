import {
  hash
} from "../src/lib/previewAccess.mjs";

export async function readLead(req) {
  if (
    req.headers[
      "content-type"
    ]?.split(";")[0] !==
      "application/json"
  ) {
    return null;
  }

  let size = 0;

  const parts = [];

  for await (
    const part of req
  ) {
    size += part.length;

    if (size > 12000) {
      return null;
    }

    parts.push(part);
  }

  try {
    const b = JSON.parse(
      Buffer.concat(parts)
        .toString()
    );

    if (
      b.consent !== true ||

      ![
        "Quote",
        "Callback",
        "Enquiry"
      ].includes(b.kind)
    ) {
      return null;
    }

    const data = {
      kind: b.kind
    };

    for (
      const [k, max] of
      Object.entries({
        name: 100,

        contact: 160,

        request: 1000,

        quantity: 50,

        location: 160,

        preferred: 100
      })
    ) {
      const v = b[k];

      if (
        typeof v !== "string" ||

        v.length > max ||

        /[\x00-\x08\x0b-\x1f]/.test(v)
      ) {
        return null;
      }

      data[k] = v.trim();
    }

    if (
      !data.name ||
      !data.request
    ) {
      return null;
    }

    const phone =
      /^\+?\d{7,15}$/.test(
        data.contact.replace(
          /[ ()-]/g,
          ""
        )
      );

    const email =
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
        data.contact
      );

    return phone ||
      (
        email &&
        b.kind !== "Callback"
      )
      ? data
      : null;
  } catch {
    return null;
  }
}

export async function capture(
  db,

  tx,

  ref,

  s,

  project,

  data
) {
  const id = hash(
    JSON.stringify([
      s.cookieHash,

      data
    ])
  ).slice(0, 24);

  const dest = db.doc(
    "coreBuildJobs/" +

      s.job +

      "/previewEnquiries/" +

      id
  );

  const existing =
    await tx.get(dest);

  if (existing.exists) {
    return {
      reference: id
    };
  }

  const count =
    s.enquiryCount ?? 0;

  if (
    !Number.isSafeInteger(count) ||

    count >= 10
  ) {
    return {
      limited: true
    };
  }

  const {
    inspect
  } = await import(
    "../src/lib/buildGuard.ts"
  );

  const rules = (
    await tx.get(
      db.doc(
        "settings/buildGuard"
      )
    )
  ).get("rules") ?? [];

  if (
    inspect(
      Object.values(data)
        .join(" "),

      rules
    ).action !== "allow"
  ) {
    return {
      blocked: true
    };
  }

  const at = Date.now();

  tx.create(
    dest,

    {
      owner: s.owner,

      project,

      mode: s.mode,

      job: s.job,

      preview: true,

      data,

      consentAt: at,

      created: at,

      status: "New",

      version: 1
    }
  );

  tx.update(
    ref,

    {
      enquiryCount:
        count + 1
    }
  );

  return {
    reference: id
  };
}

function install() {
  const send =
    window.fetch.bind(window);

  let turn = 0;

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

    const n = ++turn;

    const res = await send(
      url,
      init
    );

    const box =
      document.querySelector(
        "aside[aria-label='CORE'] [data-core-answer]"
      );

    if (
      !res.ok ||

      !box ||

      n !== turn ||

      init.signal?.aborted
    ) {
      return res;
    }

    const text =
      JSON.parse(
        init.body
      ).message;

    const quote =
      /\b(quote|quotation|estimate|pricing)\b/i.test(
        text
      );

    const call =
      /\b(callback|call me|phone me|call back|contact me)\b/i.test(
        text
      );

    const button =
      document.createElement(
        "button"
      );

    button.type = "button";

    button.textContent = quote
      ? "Request a quote"

      : call
        ? "Request a callback"

        : "Make an enquiry";

    box.append(button);

    button.onclick = () => {
      button.remove();

      const form =
        document.createElement(
          "form"
        );

      form.innerHTML =
        "<p>Preview only. Use sample details. Nothing is sent externally.</p>" +

        '<label>Type <select name="kind">' +

        "<option>Quote</option>" +

        "<option>Callback</option>" +

        "<option>Enquiry</option>" +

        "</select></label>";

      form.elements.namedItem(
        "kind"
      ).value = quote
        ? "Quote"

        : call
          ? "Callback"

          : "Enquiry";

      for (
        const [name, title, max] of [
          [
            "name",
            "Name",
            100
          ],

          [
            "contact",
            "Email or phone (phone for callbacks)",
            160
          ],

          [
            "request",
            "Product, service or question",
            1000
          ],

          [
            "quantity",
            "Quantity",
            50
          ],

          [
            "location",
            "Delivery area",
            160
          ],

          [
            "preferred",
            "Preferred contact date and time",
            100
          ]
        ]
      ) {
        const label =
          document.createElement(
            "label"
          );

        label.textContent = title;

        const field =
          document.createElement(
            name === "request"
              ? "textarea"
              : "input"
          );

        field.name = name;

        field.maxLength = max;

        field.required = [
          "name",

          "contact",

          "request"
        ].includes(name);

        field.style.cssText =
          "display:block;width:95%;color:#071527;background:white";

        if (
          name === "request"
        ) {
          field.value = text;
        }

        label.append(field);

        form.append(label);
      }

      const save =
        document.createElement(
          "button"
        );

      save.textContent =
        "Review enquiry";

      const status =
        document.createElement("p");

      status.setAttribute(
        "role",

        "status"
      );

      form.append(
        save,

        status
      );

      box.append(form);

      form.onsubmit = async e => {
        e.preventDefault();

        if (save.disabled) {
          return;
        }

        const data =
          Object.fromEntries(
            new FormData(form)
          );

        const summary =
          Object.values(data)
            .filter(Boolean)
            .join("\n");

        if (
          !confirm(
            summary +

            "\n\nSave these details to this Website's preview inbox?"
          )
        ) {
          return;
        }

        save.disabled = true;

        try {
          const r = await send(
            "/api/enquiry",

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
                ...data,

                consent: true
              }),

              signal:
                AbortSignal.timeout(
                  15000
                )
            }
          );

          if (!r.ok) {
            status.textContent =
              r.status === 429
                ? "Session limit reached."

                : r.status === 422
                  ? "Content requires review."

                  : "Check your details and preview session.";

            return;
          }

          const result =
            await r.json();

          form.textContent =
            "Saved to preview inbox · " +
            result.reference;
        } catch {
          status.textContent =
            "Save unconfirmed. Retry with the same details.";
        } finally {
          save.disabled = false;
        }
      };
    };

    return res;
  };
}

export function withEnquiries(
  html
) {
  return html.replace(
    /<\/head>/i,

    () =>
      "<script>(" +

      install.toString() +

      ")()</script></head>"
  );
}
