"use client";

import Products from "./Products";

import Link from "next/link";

import {
  useEffect,
  useState
} from "react";

import {
  onAuthStateChanged,
  type User
} from "firebase/auth";

import {
  clientAuth
} from "@/lib/clientAuth";

import WebsiteUpgrades from "@/components/WebsiteUpgrades";

/* ==========================================
   STOCKAI-PRO WEBSITE FEATURE MANAGEMENT
   ========================================== */

type Project = {
  id: string;
  title: string;
  test: boolean;
};

type Item = {
  key: string;
  label: string;
  approved: boolean;
  enabled: boolean;
};

type Settings = {
  version: number;
  active: boolean;
  items: Item[];
};

type Publication = {
  release: string;
  version: number;
  enabled: boolean;
  title: string;
  productIds: string[];
};

type Product = {
  version: number;
  imageId?: string;
  id: string;

  values: {
    sku: string;
    name: string;
    priceMinor: number;
    currency: string;
  };
};

/* ==========================================
   AUTHENTICATED CUSTOMER REQUEST
   ========================================== */

async function api(
  user: User,
  path = "",
  body?: object
) {
  const token =
    await user.getIdToken();

  if (
    clientAuth()?.currentUser?.uid !==
    user.uid
  ) {
    throw Error(
      "Sign in again."
    );
  }

  const res = await fetch(
    "/api/portal" + path,
    {
      method:
        body ? "POST" : "GET",

      cache:
        "no-store",

      headers: {
        Authorization:
          "Bearer " + token,

        "Content-Type":
          "application/json"
      },

      body: body
        ? JSON.stringify(body)
        : undefined
    }
  );

  const data = await res.json();

  if (!res.ok) {
    throw Error(
      data.message ||
      "Request failed."
    );
  }

  return data;
}

const button = `
  rounded-lg
  bg-cyan-200
  px-4
  py-2
  font-semibold
  text-slate-950
  disabled:opacity-50
`;

const input = `
  w-full
  rounded-lg
  border
  border-slate-600
  bg-slate-800
  p-3
  text-white
`;

/* ==========================================
   WEBSITE FEATURES DASHBOARD
   ========================================== */

export default function WebsiteFeatures() {
  const [user, set] =
    useState<User | null>(null);

  const [open, expand] =
    useState(false);

  useEffect(() => {
    const auth = clientAuth();

    if (auth) {
      return onAuthStateChanged(
        auth,
        set
      );
    }
  }, []);

  if (!user) {
    return null;
  }

  return (
    <details
      className="
        mx-auto
        max-w-6xl
        px-6
        py-3
        print:hidden
      "
      onToggle={(e) =>
        expand(e.currentTarget.open)
      }
    >
      <summary
        className="
          cursor-pointer
          font-semibold
          text-cyan-200
        "
      >
        Website features
      </summary>

      {open && (
        <Panel
          key={user.uid}
          user={user}
        />
      )}
    </details>
  );
}

/* ==========================================
   CUSTOMER WEBSITE CONTROL PANEL
   ========================================== */

function Panel({
  user
}: {
  user: User;
}) {
  const [projects, list] =
    useState<Project[]>([]);

  const [project, choose] =
    useState("");

  const [settings, show] =
    useState<Settings>();

  const [pub, save] =
    useState<Publication>();

  const [products, rows] =
    useState<Product[]>([]);

  const [next, page] =
    useState("");

  const [ids, select] =
    useState<string[]>([]);

  const [title, rename] =
    useState("");

  const [busy, lock] =
    useState(false);

  const [message, say] =
    useState("");

  /* LOAD CUSTOMER PROJECTS */

  useEffect(() => {
    api(user)
      .then(
        (d) =>
          list(
            d.projects.filter(
              (p: Project) => !p.test
            )
          )
      )
      .catch(
        (e) => say(e.message)
      );
  }, [user]);

  /* APPLY CURRENT PUBLICATION SETTINGS */

  function apply(p: Publication) {
    save(p);

    select(p.productIds);

    rename(p.title);
  }

  /* ========================================
     FEATURE AND PUBLICATION MANAGEMENT
     ======================================== */

  async function run(
    site: string,
    action = "status",
    item?: Item
  ) {
    if (busy) {
      return;
    }

    if (
      item &&
      !confirm(
        (
          item.enabled
            ? "Disable "
            : "Enable "
        ) +

        item.label +

        "?" +

        (
          item.key === "shop"
            ? " Switching off also disables the cart. Switching on restores any published catalogue."
            : ""
        ) +

        " Records are retained. Unsaved selections will reset."
      )
    ) {
      return;
    }

    if (
      action === "publish" &&

      !confirm(
        "Publish " +
        ids.length +
        " products with live catalogue prices?"
      )
    ) {
      return;
    }

    if (
      action === "hide" &&

      !confirm(
        "Hide this public catalogue?"
      )
    ) {
      return;
    }

    lock(true);

    say("");

    try {
      /* PUBLISH OR WITHDRAW CATALOGUE */

      if (
        action === "publish" ||
        action === "hide"
      ) {
        apply(
          await api(
            user,

            "/catalogue",

            {
              project:
                site,

              action,

              title,

              productIds:
                ids,

              version:
                pub?.version,

              release:
                pub?.release
            }
          )
        );

        say(
          action === "hide"
            ? "Catalogue hidden."
            : "Catalogue published."
        );

        return;
      }

      /* LOAD WEBSITE FEATURE SETTINGS */

      if (action !== "more") {
        choose(site);

        show(undefined);

        save(undefined);

        rows([]);

        page("");

        if (!site) {
          return;
        }

        const data: Settings =
          await api(
            user,

            "/website-features",

            {
              project:
                site,

              action,

              feature:
                item?.key,

              enabled:
                !item?.enabled,

              version:
                settings?.version
            }
          );

        show(data);

        if (item) {
          say(
            "Feature settings saved."
          );
        }

        /* REQUIRE ACTIVE APPROVED CATALOGUE */

        if (
          !data.active ||

          !data.items.some(
            (i) =>
              i.key === "shop" &&
              i.enabled
          )
        ) {
          return;
        }

        apply(
          await api(
            user,

            "/catalogue",

            {
              project:
                site,

              action:
                "load"
            }
          )
        );
      }

      /* LOAD EXISTING CATALOGUE PRODUCTS */

      const data = await api(
        user,

        "/production-records",

        {
          owner:
            user.uid,

          project:
            site,

          collection:
            "catalogue",

          action:
            "list",

          after:
            action === "more"
              ? next
              : undefined
        }
      );

      rows(
        (old) =>
          action === "more"
            ? [
                ...old,

                ...data.rows.filter(
                  (r: Product) =>
                    !old.some(
                      (p) => p.id === r.id
                    )
                )
              ]
            : data.rows
      );

      page(data.next || "");
    } catch (e) {
      say(
        e instanceof Error
          ? e.message
          : "Refresh settings."
      );
    } finally {
      lock(false);
    }
  }

  /* ========================================
     CREATE CUSTOMER CATALOGUE PRODUCT
     ======================================== */

  async function addProduct(
    form: HTMLFormElement
  ) {
    const data = new FormData(form);

    const currency = String(
      data.get("currency")
    )
      .trim()
      .toUpperCase();

    const price = String(
      data.get("price")
    ).trim();

    if (
      !/^[A-Z]{3}$/.test(currency) ||

      !/^\d+(\.\d+)?$/.test(price)
    ) {
      say(
        "Enter a three-letter currency and a decimal price."
      );

      return;
    }

    const fmt = new Intl.NumberFormat(
      "en-ZA",
      {
        style:
          "currency",

        currency
      }
    );

    const digits =
      fmt.resolvedOptions()
        .maximumFractionDigits ?? 2;

    const [
      whole,
      fraction = ""
    ] = price.split(".");

    const priceMinor = Number(
      whole +
      fraction.padEnd(
        digits,
        "0"
      )
    );

    if (
      fraction.length > digits ||

      !Number.isSafeInteger(priceMinor)
    ) {
      say(
        "Check the amount and decimal places."
      );

      return;
    }

    const base = {
      owner:
        user.uid,

      project,

      collection:
        "catalogue"
    };

    lock(true);

    say("");

    try {
      /* PREPARE PRODUCT FOR CONFIRMATION */

      const draft = await api(
        user,

        "/production-records",

        {
          ...base,

          action:
            "prepare",

          values: {
            name:
              data.get("name"),

            sku:
              data.get("sku"),

            currency,

            priceMinor
          }
        }
      );

      if (
        !confirm(
          "Add " +

          draft.values.sku +

          " · " +

          draft.values.name +

          " for " +

          currency +

          " " +

          price +

          "?"
        )
      ) {
        return;
      }

      /* COMMIT CONFIRMED PRODUCT */

      const saved = await api(
        user,

        "/production-records",

        {
          ...base,

          action:
            "confirm",

          ticket:
            draft.ticket,

          confirm:
            true
        }
      );

      rows(
        (old) => [
          {
            id:
              saved.id,

            version:
              saved.version,

            values:
              draft.values
          },

          ...old
        ]
      );

      form.reset();

      say(
        "Product added. Select it to publish it."
      );
    } catch (e) {
      say(
        e instanceof Error
          ? e.message
          : "Refresh before retrying."
      );
    } finally {
      lock(false);
    }
  }

  /* ========================================
     FEATURE AVAILABILITY
     ======================================== */

  const enabled = (key: string) =>
    settings?.items.some(
      (i) =>
        i.key === key &&
        i.enabled
    );

  return (
    <fieldset
      disabled={busy}
      className="
        mt-4
        space-y-4
        rounded-xl
        border
        border-slate-700
        bg-slate-950
        p-5
        text-white
      "
    >
      {/* WEBSITE PROJECT SELECTION */}

      <select
        className={input}
        aria-label="Website"
        value={project}
        onChange={(e) =>
          run(e.target.value)
        }
      >
        <option value="">
          Choose website
        </option>

        {projects.map((p) => (
          <option
            key={p.id}
            value={p.id}
          >
            {p.title}
            {" · "}
            {p.id}
          </option>
        ))}
      </select>

      {project && (
        <button
          type="button"
          className={button}
          onClick={() => run(project)}
        >
          Refresh settings
        </button>
      )}

      <p
        role="status"
        className="text-cyan-200"
      >
        {busy
          ? "Working…"
          : message}
      </p>

      {settings && (
        <>
          {!settings.active && (
            <p className="text-amber-200">
              Settings apply on activation.
            </p>
          )}

          {/* WEBSITE FEATURE SWITCHES */}

          {settings.items.map((i) => (
            <div
              key={i.key}
              className="
                flex
                items-center
                justify-between
                gap-3
                border-b
                border-slate-700
                pb-3
              "
            >
              <span>
                {i.label}
              </span>

              {i.approved ? (
                <button
                  type="button"
                  className={button}
                  role="switch"
                  aria-label={i.label}
                  aria-checked={i.enabled}
                  disabled={
                    i.key === "cart" &&
                    !enabled("shop")
                  }
                  onClick={() =>
                    run(
                      project,
                      "set",
                      i
                    )
                  }
                >
                  {i.enabled
                    ? "On"
                    : "Off"}
                </button>
              ) : (
                <span className="text-slate-400">
                  Not included
                </span>
              )}
            </div>
          ))}

          <p className="text-sm text-slate-300">
            Feature switches do not change billing.
            The cart requires the catalogue.
          </p>

          {/* CONDITIONAL ECOMMERCE MANAGEMENT */}

          {pub && (
            <>
              <nav
                className="
                  flex
                  flex-wrap
                  gap-5
                  text-cyan-200
                  underline
                "
              >
                <Link href="/customer-portal/orders/history">
                  Order history
                </Link>

                {enabled("cart") && (
                  <Link href="/customer-portal/orders">
                    Record order
                  </Link>
                )}

                {pub.enabled && (
                  <a
                    href={
                      "/shop/" + pub.release
                    }
                    target="_blank"
                    rel="noreferrer"
                  >
                    View public catalogue
                  </a>
                )}
              </nav>

              <h2
                className="
                  text-lg
                  font-bold
                  text-cyan-200
                "
              >
                Products and public catalogue
                {" · "}
                {pub.enabled
                  ? "Published"
                  : "Hidden"}
              </h2>

              <p className="text-sm text-slate-300">
                Select up to 100 products.
                Published products use their
                current names and prices.

                {enabled("cart")
                  ? " Visitors can submit orders and pay when merchant checkout is active."
                  : " Visitors can browse only."}
              </p>

              {/* ADD PRIVATE PRODUCT */}

              <form
                className="
                  grid
                  gap-3
                  rounded-xl
                  border
                  border-slate-700
                  p-4
                  sm:grid-cols-2
                "
                onSubmit={(e) => {
                  e.preventDefault();

                  void addProduct(
                    e.currentTarget
                  );
                }}
              >
                <label>
                  Product name

                  <input
                    className={input}
                    name="name"
                    required
                    maxLength={160}
                  />
                </label>

                <label>
                  SKU

                  <input
                    className={input}
                    name="sku"
                    required
                    maxLength={64}
                  />
                </label>

                <label>
                  Currency

                  <input
                    className={input}
                    name="currency"
                    required
                    defaultValue="ZAR"
                    maxLength={3}
                  />
                </label>

                <label>
                  Price

                  <input
                    className={input}
                    name="price"
                    required
                    inputMode="decimal"
                    placeholder="125.00"
                  />
                </label>

                <button
                  type="submit"
                  className={button}
                >
                  Add private product
                </button>
              </form>

              {/* PUBLIC CATALOGUE TITLE */}

              <label>
                Catalogue title

                <input
                  className={input}
                  value={title}
                  maxLength={160}
                  onChange={(e) =>
                    rename(e.target.value)
                  }
                />
              </label>

              {/* SELECT PRODUCTS FOR PUBLICATION */}

              {products.map((product) => {
                const {
                  id,
                  values: v
                } = product;

                const f = new Intl.NumberFormat(
                  "en-ZA",
                  {
                    style:
                      "currency",

                    currency:
                      v.currency,

                    currencyDisplay:
                      "code"
                  }
                );

                return (
                  <div key={id}>
                    <label
                      className="
                        block
                        rounded-lg
                        border
                        border-slate-700
                        p-3
                      "
                    >
                      <input
                        type="checkbox"
                        checked={ids.includes(id)}
                        disabled={
                          ids.length >= 100 &&
                          !ids.includes(id)
                        }
                        onChange={(e) =>
                          select(
                            e.target.checked
                              ? [
                                  ...ids,
                                  id
                                ]
                              : ids.filter(
                                  (x) => x !== id
                                )
                          )
                        }
                      />{" "}

                      {v.sku}
                      {" · "}
                      {v.name}
                      {" · "}

                      {f.format(
                        v.priceMinor /
                        10 ** (
                          f.resolvedOptions()
                            .maximumFractionDigits ?? 2
                        )
                      )}
                    </label>

                    <Products
                      user={user}
                      project={project}
                      product={product}
                      publication={pub}
                      changed={(updated) => {
                        rows(
                          (old) =>
                            updated
                              ? old.map(
                                  (r) =>
                                    r.id === id
                                      ? updated
                                      : r
                                )
                              : old.filter(
                                  (r) =>
                                    r.id !== id
                                )
                        );

                        if (!updated) {
                          select(
                            (old) =>
                              old.filter(
                                (x) =>
                                  x !== id
                              )
                          );

                          if (
                            pub.productIds.includes(id)
                          ) {
                            const productIds =
                              pub.productIds.filter(
                                (x) =>
                                  x !== id
                              );

                            save({
                              ...pub,

                              productIds,

                              enabled:
                                pub.enabled &&
                                productIds.length > 0,

                              version:
                                pub.version + 1
                            });
                          }

                          say(
                            "Product removed."
                          );
                        }
                      }}
                    />
                  </div>
                );
              })}

              {next && (
                <button
                  type="button"
                  className={button}
                  onClick={() =>
                    run(
                      project,
                      "more"
                    )
                  }
                >
                  Load more products
                </button>
              )}

              {!products.length && (
                <p>
                  No catalogue products loaded.
                </p>
              )}

              {/* PUBLICATION CONTROLS */}

              <div
                className="
                  flex
                  flex-wrap
                  gap-4
                "
              >
                <button
                  type="button"
                  className={button}
                  onClick={() => select([])}
                >
                  Clear all selections
                </button>

                <button
                  type="button"
                  className={button}
                  disabled={
                    !title.trim() ||
                    !ids.length
                  }
                  onClick={() =>
                    run(
                      project,
                      "publish"
                    )
                  }
                >
                  Publish selected ({ids.length})
                </button>

                {pub.enabled && (
                  <button
                    type="button"
                    className={button}
                    onClick={() =>
                      run(
                        project,
                        "hide"
                      )
                    }
                  >
                    Hide catalogue
                  </button>
                )}
              </div>
            </>
          )}

          {/* EXISTING FEATURE UPGRADES */}

          <WebsiteUpgrades
            project={project}
          />
        </>
      )}
    </fieldset>
  );
}
