"use client";

import {
  useRef,
  useState
} from "react";

import type {
  User
} from "firebase/auth";

import {
  clientAuth
} from "@/lib/clientAuth";

import {
  limits,
  type Limits
} from "@/lib/productQuantity";

import type {
  Stock
} from "@/lib/productInventory";

type Inventory = {
  limits: Limits;
  stock: Stock | null;
  lowStock: boolean;
  revision: string;
};

type Product = {
  id: string;
  version: number;
  imageId?: string;
  inventory?: Inventory;

  values: {
    name: string;
    priceMinor: number;
    currency: string;
    sku: string;
  };
};

type Props = {
  user: User;

  project: string;

  product: Product;

  publication: {
    release: string;
    version: number;
    productIds: string[];
  };

  changed: (
    p: Product | null
  ) => void;
};

const field =
  "block rounded bg-slate-800 p-2 text-white w-full";

export default function Products({
  user,
  project,
  product,
  publication,
  changed
}: Props) {
  const [busy, lock] =
    useState(false);

  const [message, say] =
    useState("");

  const pending = useRef(false);

  const {
    id,
    version,
    values: v,
    inventory: inv
  } = product;

  const s = inv?.stock;

  const digits =
    new Intl.NumberFormat(
      "en-ZA",
      {
        style: "currency",
        currency: v.currency
      }
    )
      .resolvedOptions()
      .maximumFractionDigits ?? 2;

  async function run(
    action: string,
    form?: FormData
  ) {
    if (pending.current) return;

    if (
      action === "delete" &&
      !confirm(
        "Remove " +
        v.name +
        " and its image permanently? Existing orders are retained."
      )
    ) {
      return;
    }

    if (
      action === "clear" &&
      !confirm(
        "Remove the current image?"
      )
    ) {
      return;
    }

    pending.current = true;

    lock(true);

    say("");

    try {
      async function send(
        path: string,
        body: object
      ) {
        const token =
          await user.getIdToken();

        const signed = () =>
          clientAuth()?.currentUser?.uid ===
          user.uid;

        if (!signed()) {
          throw Error("Sign in again.");
        }

        const res = await fetch(
          "/api/portal/" + path,

          {
            method: "POST",

            cache: "no-store",

            headers: {
              Authorization:
                "Bearer " + token,

              "Content-Type":
                body instanceof File
                  ? body.type
                  : "application/json"
            },

            body:
              body instanceof File
                ? body
                : JSON.stringify(body)
          }
        );

        const result =
          await res.json();

        if (!signed()) {
          throw Error("Sign in again.");
        }

        if (!res.ok) {
          throw Error(
            result.message ||
            "Refresh the catalogue."
          );
        }

        return result;
      }

      const base = {
        owner: user.uid,

        project,

        collection: "catalogue"
      };

      const release =
        publication.release;

      if (action === "refresh") {
        changed(
          await send(
            "production-records",
            {
              ...base,
              id,
              action: "get"
            }
          )
        );

        say("Product refreshed.");

        return;
      }

      if (action === "delete") {
        await send(
          "products",
          {
            id,

            version,

            project,

            confirm: true,

            release,

            publicationVersion:
              publication.version
          }
        );

        changed(null);

        return;
      }

      if (
        action === "inventory" &&
        form &&
        inv
      ) {
        const count = (
          key: string
        ) => {
          const raw = String(
            form.get(key)
          );

          if (
            !/^-?\d+$/.test(raw) ||

            !Number.isSafeInteger(
              Number(raw)
            )
          ) {
            throw Error(
              "Enter whole numbers."
            );
          }

          return Number(raw);
        };

        const rules = limits({
          minimum:
            count("minimum"),

          maximum:
            count("maximum"),

          increment:
            count("increment")
        });

        const stock =
          form.has("track")
            ? {
                onHand:
                  count("onHand"),

                lowAt:
                  count("lowAt"),

                backorders:
                  form.has("backorders"),

                showCount:
                  form.has("showCount")
              }
            : null;

        const summary = stock
          ? "On hand " +
            stock.onHand +
            ", low at " +
            stock.lowAt +
            ", backorders " +
            (
              stock.backorders
                ? "on"
                : "off"
            ) +
            ", public count " +
            (
              stock.showCount
                ? "on"
                : "off"
            )
          : "Tracking off. Any stored stock count will be removed.";

        if (
          !confirm(
            v.name +
            " · " +
            v.sku +
            "\nMinimum " +
            rules.minimum +
            ", maximum " +
            rules.maximum +
            ", increment " +
            rules.increment +
            "\n" +
            summary +
            "\nSave these settings?"
          )
        ) {
          return;
        }

        const result = await send(
          "catalogue",
          {
            action,

            project,

            id,

            release,

            version,

            confirm: true,

            inventory: {
              revision:
                inv.revision,

              limits:
                rules,

              stock
            }
          }
        );

        changed({
          ...product,

          version:
            result.version,

          inventory:
            result.inventory
        });
      } else if (action === "edit") {
        const price = String(
          form?.get("price")
        ).trim();

        const [
          whole,
          decimal = ""
        ] = price.split(".");

        const priceMinor = Number(
          whole +
          decimal.padEnd(
            digits,
            "0"
          )
        );

        if (
          !/^\d+(\.\d+)?$/.test(price) ||
          decimal.length > digits ||
          !Number.isSafeInteger(priceMinor)
        ) {
          throw Error(
            "Check the price and decimal places."
          );
        }

        const draft = await send(
          "production-records",
          {
            ...base,

            id,

            version,

            action: "prepare",

            values: {
              ...v,

              priceMinor,

              name:
                form?.get("name"),

              sku:
                form?.get("sku")
            }
          }
        );

        if (
          !confirm(
            "Save " +
            draft.values.name +
            " (" +
            draft.values.sku +
            ") at " +
            v.currency +
            " " +
            price +
            "? Published changes appear on the next page load."
          )
        ) {
          return;
        }

        const saved = await send(
          "production-records",
          {
            ...base,

            action: "confirm",

            ticket:
              draft.ticket,

            confirm: true
          }
        );

        changed({
          ...product,

          version:
            saved.version,

          values:
            draft.values
        });
      } else if (
        action === "photo" ||
        action === "clear"
      ) {
        const file =
          form?.get("photo");

        if (
          action === "photo" &&
          (
            !(file instanceof File) ||
            !file.size ||
            file.size > 4194304
          )
        ) {
          throw Error(
            "Choose an image up to 4 MB."
          );
        }

        const result = await send(
          "product-images?" +
            new URLSearchParams({
              project,

              id,

              version:
                String(version),

              remove:
                String(action === "clear")
            }),

          file instanceof File
            ? file
            : {}
        );

        changed({
          ...product,

          version:
            result.version,

          imageId:
            result.imageId
        });
      } else {
        throw Error(
          "Refresh the product."
        );
      }

      say("Changes saved.");
    } catch (e) {
      say(
        e instanceof Error
          ? e.message
          : "Refresh and try again."
      );
    } finally {
      pending.current = false;

      lock(false);
    }
  }

  return (
    <details className="rounded-lg bg-slate-950 p-3">
      <summary className="cursor-pointer text-cyan-200">
        Edit product, inventory, image or remove

        {inv?.lowStock && (
          <strong className="text-amber-300">
            {" "}· Low stock
          </strong>
        )}
      </summary>

      <fieldset
        disabled={busy}
        className="space-y-3 py-3 [&_button]:text-cyan-200 [&_button]:p-2"
      >
        <form
          key={version}
          className="grid gap-2 sm:grid-cols-2"
          onSubmit={e => {
            e.preventDefault();

            void run(
              "edit",
              new FormData(e.currentTarget)
            );
          }}
        >
          <label>
            Name

            <input
              className={field}
              required
              maxLength={160}
              name="name"
              defaultValue={v.name}
            />
          </label>

          <label>
            SKU

            <input
              className={field}
              required
              maxLength={64}
              name="sku"
              defaultValue={v.sku}
            />
          </label>

          <label>
            Price ({v.currency})

            <input
              className={field}
              required
              inputMode="decimal"
              name="price"
              defaultValue={
                (
                  v.priceMinor /
                  10 ** digits
                ).toFixed(digits)
              }
            />
          </label>

          <button>
            Save product
          </button>
        </form>

        <button
          type="button"
          onClick={() => run("refresh")}
        >
          Refresh product and inventory
        </button>

        {inv && (
          <form
            key={id + inv.revision}
            className="grid gap-3 rounded-lg border border-slate-700 p-3"
            onSubmit={e => {
              e.preventDefault();

              void run(
                "inventory",
                new FormData(
                  e.currentTarget
                )
              );
            }}
          >
            <strong>
              Order quantities
            </strong>

            <p>
              Increments start at the minimum.
              Save inventory separately.
            </p>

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
                  className={field}
                  required
                  name={k}
                  type="number"
                  min={1}
                  max={9999}
                  step={1}
                  defaultValue={
                    inv.limits[k]
                  }
                />
              </label>
            ))}

            <label>
              <input
                type="checkbox"
                name="track"
                defaultChecked={!!s}
              />

              {" "}Track stock
            </label>

            {s && (
              <p>
                Reserved {s.reserved}
                {" "}· Available{" "}
                {Math.max(
                  0,
                  s.onHand - s.reserved
                )}

                {s.onHand < 0
                  ? " · Outstanding " +
                    (-s.onHand)
                  : ""}
              </p>
            )}

            <label>
              Units on hand

              <input
                className={field}
                name="onHand"
                type="number"
                step={1}
                min={
                  Math.min(
                    0,
                    s?.onHand ?? 0
                  )
                }
                defaultValue={
                  s?.onHand ?? 0
                }
              />
            </label>

            <label>
              Low stock threshold

              <input
                className={field}
                name="lowAt"
                type="number"
                min={0}
                step={1}
                defaultValue={
                  s?.lowAt ?? 0
                }
              />
            </label>

            <label>
              <input
                type="checkbox"
                name="backorders"
                defaultChecked={
                  s?.backorders
                }
              />

              {" "}Allow backorders
            </label>

            <label>
              <input
                type="checkbox"
                name="showCount"
                defaultChecked={
                  s?.showCount
                }
              />

              {" "}Show available count publicly
            </label>

            <button>
              Save inventory
            </button>
          </form>
        )}

        <form
          onSubmit={e => {
            e.preventDefault();

            void run(
              "photo",
              new FormData(
                e.currentTarget
              )
            );
          }}
        >
          <label>
            JPEG, PNG or WebP up to 4 MB

            <input
              className="block max-w-full"
              type="file"
              name="photo"
              required
              accept="image/jpeg,image/png,image/webp"
            />
          </label>

          <button>
            {product.imageId
              ? "Replace image"
              : "Upload image"}
          </button>

          {product.imageId && (
            <button
              type="button"
              onClick={() => run("clear")}
            >
              Remove image
            </button>
          )}
        </form>

        <button
          type="button"
          onClick={() => run("delete")}
        >
          Remove product
        </button>

        <p role="status">
          {busy ? "Saving…" : message}
        </p>
      </fieldset>
    </details>
  );
}
