"use client";

import Products from "./Products";
import Link from "next/link";

import {
  useRef,
  useState,
  type ComponentProps
} from "react";

import type {
  User
} from "firebase/auth";

import WebsiteUpgrades from "@/components/WebsiteUpgrades";

import {
  usePortalUser,
  useProjects,
  portal,
  button,
  input,
  money
} from "@/lib/websitePortal";

import {
  limits
} from "@/lib/productQuantity";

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

type Product =
  ComponentProps<typeof Products>["product"];

export default function WebsiteFeatures() {
  const user = usePortalUser();

  const [open, expand] =
    useState(false);

  if (!user) return null;

  return (
    <details
      className="mx-auto max-w-6xl px-6 py-3 print:hidden"
      onToggle={e =>
        expand(e.currentTarget.open)
      }
    >
      <summary className="cursor-pointer font-semibold text-cyan-200">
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

function Panel({
  user
}: {
  user: User;
}) {
  const {
    projects,
    error
  } = useProjects(user);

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

  const pending = useRef(false);

  const generation = useRef(0);

  const current = generation.current;

  const enabled = (key: string) =>
    settings?.items.some(
      i =>
        i.key === key &&
        i.enabled
    );

  function apply(p: Publication) {
    save(p);
    select(p.productIds);
    rename(p.title);
  }

  async function work(
    fn: () => Promise<void>
  ) {
    if (pending.current) return;

    pending.current = true;

    lock(true);

    say("");

    try {
      await fn();
    } catch (e) {
      say(
        e instanceof Error
          ? e.message
          : "Refresh settings."
      );
    } finally {
      pending.current = false;
      lock(false);
    }
  }

  function run(
    site: string,
    action = "status",
    item?: Item
  ) {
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
            ? " Disabling also turns off the cart. Enabling restores any published catalogue."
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
        " products at live prices?"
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

    void work(async () => {
      if (
        action === "publish" ||
        action === "hide"
      ) {
        apply(
          await portal(
            user,
            "/catalogue",
            {
              project: site,

              action,

              title,

              productIds: ids,

              version: pub?.version,

              release: pub?.release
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

      if (action !== "more") {
        generation.current++;

        choose(site);

        show(undefined);

        save(undefined);

        rows([]);

        page("");

        select([]);

        rename("");

        if (!site) return;

        const data: Settings =
          await portal(
            user,
            "/website-features",
            {
              project: site,

              action,

              feature: item?.key,

              enabled: !item?.enabled,

              version: settings?.version
            }
          );

        show(data);

        if (item) {
          say("Feature settings saved.");
        }

        if (
          !data.active ||
          !data.items.some(
            i =>
              i.key === "shop" &&
              i.enabled
          )
        ) {
          return;
        }

        apply(
          await portal(
            user,
            "/catalogue",
            {
              project: site,
              action: "load"
            }
          )
        );
      }

      const data = await portal(
        user,
        "/production-records",
        {
          owner: user.uid,

          project: site,

          collection: "catalogue",

          action: "list",

          after:
            action === "more"
              ? next
              : undefined
        }
      );

      rows(old =>
        action === "more"
          ? [
              ...old,

              ...data.rows.filter(
                (r: Product) =>
                  !old.some(
                    p => p.id === r.id
                  )
              )
            ]
          : data.rows
      );

      page(data.next || "");
    });
  }

  function add(form: HTMLFormElement) {
    const data = new FormData(form);

    void work(async () => {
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
        throw Error(
          "Check price and currency."
        );
      }

      const digits =
        new Intl.NumberFormat(
          "en-ZA",
          {
            style: "currency",
            currency
          }
        )
          .resolvedOptions()
          .maximumFractionDigits ?? 2;

      const [
        whole,
        fraction = ""
      ] = price.split(".");

      const priceMinor = Number(
        whole +
        fraction.padEnd(digits, "0")
      );

      if (
        fraction.length > digits ||
        !Number.isSafeInteger(priceMinor)
      ) {
        throw Error(
          "Check the amount and decimal places."
        );
      }

      const count = (k: string) => {
        const v = String(data.get(k));

        if (
          !/^\d+$/.test(v) ||
          !Number.isSafeInteger(Number(v))
        ) {
          throw Error(
            "Enter whole numbers."
          );
        }

        return Number(v);
      };

      const rules = limits({
        minimum: count("minimum"),
        maximum: count("maximum"),
        increment: count("increment")
      });

      const stock = data.has("track")
        ? {
            onHand:
              count("onHand"),

            lowAt:
              count("lowAt"),

            backorders:
              data.has("backorders"),

            showCount:
              data.has("showCount")
          }
        : null;

      const base = {
        project,
        release: pub?.release
      };

      const draft = await portal(
        user,
        "/products/create",
        {
          ...base,

          action: "prepare",

          limits: rules,

          stock,

          values: {
            name: data.get("name"),
            sku: data.get("sku"),
            currency,
            priceMinor
          }
        }
      );

      const summary = stock
        ? "On hand " +
          stock.onHand +
          ", low at " +
          stock.lowAt +
          ", backorders " +
          (stock.backorders ? "on" : "off") +
          ", public count " +
          (stock.showCount ? "on" : "off")
        : "Stock tracking off";

      if (
        !confirm(
          "Add " +
          draft.values.sku +
          " · " +
          draft.values.name +
          " at " +
          money(priceMinor, currency) +
          "?\nMinimum " +
          rules.minimum +
          ", maximum " +
          rules.maximum +
          ", step " +
          rules.increment +
          "\n" +
          summary
        )
      ) {
        return;
      }

      const saved: Product =
        await portal(
          user,
          "/products/create",
          {
            ...base,

            action: "confirm",

            ticket: draft.ticket,

            confirm: true
          }
        );

      rows(old => [
        saved,

        ...old.filter(
          p => p.id !== saved.id
        )
      ]);

      form.reset();

      say(
        "Product and inventory saved privately. Select it to publish."
      );
    });
  }

  return (
    <fieldset
      disabled={busy}
      className="mt-4 space-y-4 rounded-xl border border-slate-700 bg-slate-950 p-5 text-white"
    >
      <select
        className={input}
        aria-label="Website"
        value={project}
        onChange={e =>
          run(e.target.value)
        }
      >
        <option value="">
          Choose website
        </option>

        {projects.map(p => (
          <option key={p.id} value={p.id}>
            {p.title} · {p.id}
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

      <p role="status" className="text-cyan-200">
        {busy
          ? "Working…"
          : error || message}
      </p>

      {settings && (
        <>
          {!settings.active && (
            <p className="text-amber-200">
              Settings apply on activation.
            </p>
          )}

          {settings.items.map(i => (
            <div
              key={i.key}
              className="flex items-center justify-between gap-3 border-b border-slate-700 pb-3"
            >
              <span>{i.label}</span>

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
                    run(project, "set", i)
                  }
                >
                  {i.enabled ? "On" : "Off"}
                </button>
              ) : (
                <span className="text-slate-400">
                  Not included
                </span>
              )}
            </div>
          ))}

          <p>
            Feature switches do not change billing.
            The cart requires the catalogue.
          </p>

          {pub && (
            <>
              <nav className="flex flex-wrap gap-5 text-cyan-200 underline">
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
                    href={"/shop/" + pub.release}
                    target="_blank"
                    rel="noreferrer"
                  >
                    View public catalogue
                  </a>
                )}
              </nav>

              <h2 className="text-lg font-bold text-cyan-200">
                Products ·{" "}
                {pub.enabled
                  ? "Published"
                  : "Hidden"}
              </h2>

              <p>
                Select up to 100 products.
                Published names and prices update when saved.

                {enabled("cart")
                  ? " Visitors can order and pay when checkout is active."
                  : " Visitors can browse only."}
              </p>

              <form
                key={project}
                className="grid gap-3 rounded-xl border border-slate-700 p-4 sm:grid-cols-2"
                onSubmit={e => {
                  e.preventDefault();
                  add(e.currentTarget);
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

                {(
                  [
                    "minimum",
                    "maximum",
                    "increment"
                  ] as const
                ).map(k => (
                  <label
                    key={k}
                    className="capitalize"
                  >
                    {k}

                    <input
                      className={input}
                      type="number"
                      min={1}
                      max={9999}
                      step={1}
                      required
                      name={k}
                      defaultValue={
                        k === "maximum"
                          ? 9999
                          : 1
                      }
                    />
                  </label>
                ))}

                <p>
                  Increments start at the minimum.
                  A minimum of 10 and step of 5
                  allows 10, 15, 20 and so on.
                </p>

                <label>
                  <input
                    type="checkbox"
                    name="track"
                  />
                  {" "}Track stock
                </label>

                <p>
                  Stock fields apply only when
                  tracking is on.
                </p>

                <label>
                  Units on hand
                  <input
                    className={input}
                    type="number"
                    min={0}
                    name="onHand"
                    defaultValue={0}
                  />
                </label>

                <label>
                  Low stock threshold
                  <input
                    className={input}
                    type="number"
                    min={0}
                    name="lowAt"
                    defaultValue={0}
                  />
                </label>

                <label>
                  <input
                    type="checkbox"
                    name="backorders"
                  />
                  {" "}Allow backorders
                </label>

                <label>
                  <input
                    type="checkbox"
                    name="showCount"
                  />
                  {" "}Show available quantity publicly
                </label>

                <button className={button}>
                  Add private product
                </button>
              </form>

              <label>
                Catalogue title
                <input
                  className={input}
                  value={title}
                  maxLength={160}
                  onChange={e =>
                    rename(e.target.value)
                  }
                />
              </label>

              <p className="text-amber-200">
                Low stock among loaded products ·{" "}
                {
                  products.filter(
                    p => p.inventory?.lowStock
                  ).length
                }
              </p>

              {products.map(product => {
                const {
                  id,
                  values: v
                } = product;

                return (
                  <div key={project + ":" + id}>
                    <label className="block rounded-lg border border-slate-700 p-3">
                      <input
                        type="checkbox"
                        checked={ids.includes(id)}
                        disabled={
                          ids.length >= 100 &&
                          !ids.includes(id)
                        }
                        onChange={e =>
                          select(
                            e.target.checked
                              ? [...ids, id]
                              : ids.filter(
                                  x => x !== id
                                )
                          )
                        }
                      />

                      {" "}{v.sku} · {v.name} ·{" "}

                      {money(
                        v.priceMinor,
                        v.currency
                      )}
                    </label>

                    <Products
                      user={user}
                      project={project}
                      product={product}
                      publication={pub}
                      changed={updated => {
                        if (
                          generation.current !==
                          current
                        ) {
                          return;
                        }

                        rows(old =>
                          updated
                            ? old.map(
                                p =>
                                  p.id === id
                                    ? updated
                                    : p
                              )
                            : old.filter(
                                p => p.id !== id
                              )
                        );

                        if (!updated) {
                          select(old =>
                            old.filter(
                              x => x !== id
                            )
                          );

                          save(old => {
                            if (
                              !old?.productIds.includes(id)
                            ) {
                              return old;
                            }

                            const productIds =
                              old.productIds.filter(
                                x => x !== id
                              );

                            return {
                              ...old,

                              productIds,

                              enabled:
                                old.enabled &&
                                productIds.length > 0,

                              version:
                                old.version + 1
                            };
                          });

                          say("Product removed.");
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
                    run(project, "more")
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

              <div className="flex flex-wrap gap-4">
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
                    run(project, "publish")
                  }
                >
                  Publish selected ({ids.length})
                </button>

                {pub.enabled && (
                  <button
                    type="button"
                    className={button}
                    onClick={() =>
                      run(project, "hide")
                    }
                  >
                    Hide catalogue
                  </button>
                )}
              </div>
            </>
          )}

          <WebsiteUpgrades project={project}/>
        </>
      )}
    </fieldset>
  );
}
