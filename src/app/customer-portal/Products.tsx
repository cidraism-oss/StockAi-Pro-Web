"use client";

import {
  useState
} from "react";

import type {
  User
} from "firebase/auth";

import {
  clientAuth
} from "@/lib/clientAuth";

type Product = {
  id: string;

  version: number;

  imageId?: string;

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

  changed: (p: Product | null) => void;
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

  const {
    id,
    version,
    values: v
  } = product;

  const digits =
    new Intl.NumberFormat(
      "en-ZA",
      {
        style:
          "currency",

        currency:
          v.currency
      }
    ).resolvedOptions()
      .maximumFractionDigits ?? 2;

  async function run(
    action: string,
    form?: FormData
  ) {
    if (busy) return;

    if (
      action === "delete" &&

      !confirm(
        "Remove " +
        v.name +
        " from this catalogue and delete its image? This cannot be undone. Existing orders are retained."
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

    lock(true);

    say("");

    try {
      async function send(
        path: string,
        body: object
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
          "/api/portal/" + path,
          {
            method:
              "POST",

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

        if (!res.ok) {
          throw Error(
            result.message ||
            "Refresh the catalogue."
          );
        }

        return result;
      }

      if (action === "delete") {
        await send(
          "products",

          {
            id,

            version,

            project,

            confirm:
              true,

            release:
              publication.release,

            publicationVersion:
              publication.version
          }
        );

        changed(null);

        return;
      }

      if (action === "edit") {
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

        const base = {
          owner:
            user.uid,

          project,

          collection:
            "catalogue"
        };

        const draft = await send(
          "production-records",

          {
            ...base,

            id,

            version,

            action:
              "prepare",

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

            "? Changes to published products appear on the next page load."
          )
        ) {
          return;
        }

        const saved = await send(
          "production-records",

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

        changed({
          ...product,

          version:
            saved.version,

          values:
            draft.values
        });
      } else {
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
      }

      say(
        "Changes saved."
      );
    } catch (e) {
      say(
        e instanceof Error
          ? e.message
          : "Refresh and try again."
      );
    } finally {
      lock(false);
    }
  }

  return (
    <details className="rounded-lg bg-slate-950 p-3">
      <summary className="cursor-pointer text-cyan-200">
        Edit product, image or remove
      </summary>

      <fieldset
        disabled={busy}
        className="space-y-3 py-3 [&_button]:text-cyan-200 [&_button]:p-2"
      >
        <form
          key={version}
          className="grid gap-2 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();

            void run(
              "edit",

              new FormData(
                e.currentTarget
              )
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

        <form
          onSubmit={(e) => {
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
          {busy
            ? "Saving…"
            : message}
        </p>
      </fieldset>
    </details>
  );
}
