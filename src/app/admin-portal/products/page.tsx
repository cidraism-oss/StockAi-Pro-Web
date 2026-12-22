"use client";

import {
  useEffect,
  useState,
  type FormEvent
} from "react";

import {
  onAuthStateChanged,
  type User
} from "firebase/auth";

import Link from "next/link";

import {
  clientAuth
} from "../../../lib/clientAuth";

import {
  useLanguage
} from "../../../i18n/Language";

const blank = {
  id: "",

  name: "",

  industry: "",

  category: "",

  description: "",

  features: "",

  images: "",

  currency: "ZAR",

  price: "",

  setupFee: "0",

  extraUserPrice: "99",

  published: false,

  active: true,

  popular: false,

  comingSoon: false,

  demoEnabled: false,

  aboutPageEnabled: true
};

const labels = {
  name: "Software name",

  industry: "Industry",

  category: "Category",

  price: "Monthly price (R)",

  setupFee: "Setup fee (R)",

  extraUserPrice:
    "Extra user per month (R)"
};

const switches = {
  published: "Published",

  active: "Available",

  popular: "Popular",

  comingSoon: "Coming soon",

  demoEnabled:
    "Allow supported demos",

  aboutPageEnabled:
    "Product details page"
};

type Catalogue = {
  items: (typeof blank)[];

  version: string;
};

async function request(
  user: User,
  body?: Blob | string
) {
  const headers = new Headers({
    Authorization:
      "Bearer " +
      await user.getIdToken()
  });

  if (body) {
    headers.set(
      "Content-Type",

      typeof body === "string"
        ? "application/json"
        : "image/jpeg"
    );
  }

  const res = await fetch(
    "/api/admin/products",

    {
      method:
        body ? "POST" : "GET",

      headers,

      body,

      cache: "no-store"
    }
  );

  const data = await res
    .json()
    .catch(() => null);

  if (!res.ok || !data) {
    throw Error(
      data?.error ||

      (
        res.status === 409
          ? "Catalogue changed or ID taken. Reload before saving."

          : res.status === 400
            ? "Check prices, product ID and image links. Only ZAR products are editable."

            : "Check administrator access, Firebase and storage settings."
      )
    );
  }

  return data;
}

async function jpeg(file: File) {
  if (
    ![
      "image/jpeg",
      "image/png",
      "image/webp"
    ].includes(file.type) ||

    file.size > 10000000
  ) {
    throw Error(
      "Choose a JPEG, PNG or WebP up to 10 MB."
    );
  }

  const bitmap =
    await createImageBitmap(file);

  const canvas =
    document.createElement("canvas");

  const scale = Math.min(
    1,

    1600 /
      Math.max(
        bitmap.width,
        bitmap.height
      )
  );

  canvas.width = Math.max(
    1,

    Math.round(bitmap.width * scale)
  );

  canvas.height = Math.max(
    1,

    Math.round(bitmap.height * scale)
  );

  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#020617";

  ctx.fillRect(
    0,
    0,
    canvas.width,
    canvas.height
  );

  ctx.drawImage(
    bitmap,
    0,
    0,
    canvas.width,
    canvas.height
  );

  bitmap.close();

  return new Promise<Blob>(
    (resolve, reject) =>
      canvas.toBlob(
        blob => {
          if (
            blob &&
            blob.size <= 2000000
          ) {
            resolve(blob);
          } else {
            reject(
              Error(
                "Try a smaller image."
              )
            );
          }
        },

        "image/jpeg",

        0.85
      )
  );
}

export default function Products() {
  const { t } = useLanguage();

  const [data, setData] =
    useState<Catalogue | null>(null);

  const [owner, setOwner] =
    useState("");

  const [id, select] =
    useState("");

  const [images, setImages] =
    useState("");

  const [busy, lock] =
    useState(false);

  const [message, say] =
    useState(t("loading"));

  const p =
    data?.items.find(
      x => x.id === id
    ) ?? blank;

  useEffect(() => {
    const auth = clientAuth();

    if (!auth) {
      say("Accounts are offline.");

      return;
    }

    let version = 0;

    const stop = onAuthStateChanged(
      auth,

      async user => {
        const current = ++version;

        setData(null);

        select("");

        setImages("");

        setOwner("");

        if (!user) {
          location.replace("/signin");

          return;
        }

        try {
          const result = await request(user);

          if (version === current) {
            setOwner(user.uid);

            setData(result);

            say("");
          }

        } catch {
          if (version === current) {
            say(
              "Catalogue unavailable. Check administrator access."
            );
          }
        }
      }
    );

    return () => {
      version++;

      stop();
    };
  }, []);

  async function perform(
    task: (user: User) => Promise<void>
  ) {
    const user = clientAuth()?.currentUser;

    if (
      !user ||

      user.uid !== owner ||

      busy
    ) {
      return;
    }

    lock(true);

    say("");

    try {
      await task(user);

    } catch (e) {
      say(
        e instanceof Error
          ? e.message
          : "Request failed."
      );

    } finally {
      lock(false);
    }
  }

  function save(
    e: FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();

    const form = new FormData(
      e.currentTarget
    );

    const key = String(
      form.get("id")
    ).trim();

    const flags = Object.fromEntries(
      Object.keys(switches).map(
        k => [k, form.has(k)]
      )
    );

    if (
      !confirm(
        "Save " +

        key +

        "? " +

        (
          flags.published &&
          flags.active

            ? "This listing can appear in the live catalogue."

            : "This listing will be hidden."
        )
      )
    ) {
      return;
    }

    void perform(async user => {
      await request(
        user,

        JSON.stringify({
          ...Object.fromEntries(form),

          ...flags,

          id: key,

          create: !id,

          version: data?.version,

          images
        })
      );

      if (
        clientAuth()?.currentUser === user
      ) {
        location.reload();
      }
    });
  }

  const input =
    "mt-1 block w-full rounded-lg border border-white/20 bg-slate-950 p-3";

  return (
    <section className="mx-auto max-w-4xl space-y-5 p-6">
      <h1 className="gradient-text text-4xl font-bold">
        {t("solutions")} · Product editor
      </h1>

      <p>
        For an internal Website, save the
        details unpublished with Available
        on and demos off.

        {" "}After approval in{" "}

        <Link
          className="text-cyan-200 underline"

          href="/admin-portal/internal-review"
        >
          Website review
        </Link>

        , change only Published.

        {" "}This lists the product without
        deploying the Website.
      </p>

      <p role="status">
        {busy
          ? t("loading")
          : message}
      </p>

      {data && (
        <fieldset
          disabled={busy}

          className="space-y-5"
        >
          <label>
            Choose a listing
            (switching discards unsaved edits)

            <select
              className={input}

              value={id}

              onChange={e => {
                const key = e.target.value;

                select(key);

                setImages(
                  data.items.find(
                    x => x.id === key
                  )?.images ?? ""
                );

                say("");
              }}
            >
              <option value="">
                + New software
              </option>

              {data.items.map(x => (
                <option
                  key={x.id}

                  value={x.id}
                >
                  {x.name}

                  {" "}· {x.id}

                  {" "}

                  {x.published && x.active
                    ? ""
                    : "· Hidden"}
                </option>
              ))}
            </select>
          </label>

          {p.currency !== "ZAR"
            ? (
                <p>
                  Only ZAR products can be
                  edited here.
                </p>
              )

            : (
                <form
                  key={id}

                  onSubmit={save}

                  className="glass-panel space-y-5 p-5"
                >
                  <label>
                    Permanent product ID,
                    for example salesai

                    <input
                      name="id"

                      className={input}

                      required

                      readOnly={!!id}

                      defaultValue={id}

                      pattern="[A-Za-z0-9][A-Za-z0-9_\-]{0,63}"
                    />
                  </label>

                  <div className="grid gap-4 sm:grid-cols-2">
                    {(
                      Object.keys(
                        labels
                      ) as (
                        keyof typeof labels
                      )[]
                    ).map(k => (
                      <label key={k}>
                        {labels[k]}

                        <input
                          className={input}

                          name={k}

                          defaultValue={p[k]}

                          required={
                            k !== "category"
                          }
                        />
                      </label>
                    ))}
                  </div>

                  <label>
                    Description
                    (required to publish)

                    <textarea
                      className={input}

                      name="description"

                      rows={4}

                      defaultValue={
                        p.description
                      }
                    />
                  </label>

                  <label>
                    Features · one per line

                    <textarea
                      className={input}

                      name="features"

                      rows={5}

                      defaultValue={
                        p.features
                      }
                    />
                  </label>

                  <label>
                    Up to six image URLs ·
                    first is the cover.

                    {" "}Edit lines to reorder
                    or remove.

                    <textarea
                      className={input}

                      rows={4}

                      value={images}

                      onChange={e =>
                        setImages(
                          e.target.value
                        )
                      }
                    />
                  </label>

                  <label>
                    Upload public artwork only

                    <input
                      className={input}

                      type="file"

                      accept="image/png,image/jpeg,image/webp"

                      onChange={e => {
                        const file =
                          e.target.files?.[0];

                        e.target.value = "";

                        if (!file) {
                          return;
                        }

                        if (
                          images
                            .split("\n")
                            .filter(
                              s => s.trim()
                            ).length >= 6
                        ) {
                          say(
                            "Six images maximum."
                          );

                          return;
                        }

                        void perform(
                          async user => {
                            const result =
                              await request(
                                user,

                                await jpeg(file)
                              );

                            if (
                              clientAuth()
                                ?.currentUser ===
                              user
                            ) {
                              setImages(
                                [
                                  images.trim(),

                                  result.url
                                ]
                                  .filter(Boolean)
                                  .join("\n")
                              );
                            }
                          }
                        );
                      }}
                    />
                  </label>

                  <p>
                    Uploads go to storage
                    immediately.

                    {" "}Removing a link leaves
                    the stored image intact.
                  </p>

                  <div className="grid gap-3 sm:grid-cols-2">
                    {(
                      Object.keys(
                        switches
                      ) as (
                        keyof typeof switches
                      )[]
                    ).map(k => (
                      <label key={k}>
                        <input
                          type="checkbox"

                          name={k}

                          defaultChecked={
                            p[k]
                          }
                        />

                        {" "}

                        {switches[k]}
                      </label>
                    ))}
                  </div>

                  <p>
                    Published and Available
                    must both be selected.

                    {" "}Coming soon hides
                    purchases and demos.
                  </p>

                  <button className="rounded-xl bg-cyan-200 px-5 py-3 font-bold text-slate-950">
                    {t("save")}
                  </button>
                </form>
              )}
        </fieldset>
      )}
    </section>
  );
}
