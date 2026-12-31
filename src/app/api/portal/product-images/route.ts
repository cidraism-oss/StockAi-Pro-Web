import sharp from "sharp";

import {
  identity
} from "@/lib/identity";

import {
  productionAccess,
  AccessDenied
} from "@/lib/productionAccess";

import {
  readBody,
  Blocked,
  fingerprint
} from "@/lib/uploadShield";

import {
  safeId
} from "@/lib/projectFinance";

import {
  FieldValue
} from "firebase-admin/firestore";

export async function POST(req: Request) {
  try {
    const user = await identity(req);

    if (user?.role !== "customer") {
      throw new AccessDenied();
    }

    const {
      uid,
      db
    } = user;

    const q = new URL(
      req.url
    ).searchParams;

    const project =
      q.get("project");

    const id =
      q.get("id");

    const version =
      Number(q.get("version"));

    const remove =
      q.get("remove") === "true";

    if (
      !safeId(project) ||

      !safeId(id) ||

      !Number.isSafeInteger(version) ||

      version < 1 ||

      version >= Number.MAX_SAFE_INTEGER
    ) {
      throw new Blocked(
        "Check product version."
      );
    }

    const check = async (
      tx: FirebaseFirestore.Transaction
    ) => {
      const {
        root
      } = await productionAccess(
        db,

        tx,

        uid,

        uid,

        project,

        "write",

        "shop"
      );

      const product = root
        .collection("catalogue")
        .doc(id);

      if (
        (
          await tx.get(product)
        ).get("version") !== version
      ) {
        throw new Blocked(
          "Refresh the product before changing the image.",
          409
        );
      }

      return {
        root,
        product
      };
    };

    await db.runTransaction(check);

    let bytes:
      Buffer | undefined;

    if (!remove) {
      const type =
        req.headers.get("content-type") ?? "";

      if (
        ![
          "image/jpeg",
          "image/png",
          "image/webp"
        ].includes(type)
      ) {
        throw new Blocked(
          "Choose a JPEG, PNG or WebP image."
        );
      }

      const raw = await readBody(
        req,

        type,

        4 * 1024 * 1024
      );

      try {
        const image = sharp(
          raw,

          {
            limitInputPixels:
              16000000,

            failOn:
              "error"
          }
        );

        const meta =
          await image.metadata();

        if (
          "image/" + meta.format !== type ||

          (
            meta.pages ?? 1
          ) !== 1
        ) {
          throw Error();
        }

        bytes = await image
          .rotate()

          .resize(
            960,

            960,

            {
              fit:
                "inside",

              withoutEnlargement:
                true
            }
          )

          .webp({
            quality:
              80
          })

          .toBuffer();

        if (bytes.length > 350000) {
          throw Error();
        }
      } catch {
        throw new Blocked(
          "Choose a smaller, valid still image."
        );
      }
    }

    const imageId = bytes
      ? fingerprint(bytes)
      : null;

    await db.runTransaction(
      async (tx) => {
        const {
          root,
          product
        } = await check(tx);

        const ref = root
          .collection("_productImages")
          .doc(id);

        if (bytes) {
          tx.set(
            ref,

            {
              imageId,

              bytes
            }
          );
        } else {
          tx.delete(ref);
        }

        tx.update(
          product,

          {
            imageId:
              imageId ??
              FieldValue.delete(),

            version:
              version + 1,

            updatedAt:
              FieldValue.serverTimestamp()
          }
        );

        tx.create(
          root
            .collection("auditEvents")
            .doc(),

          {
            actor:
              uid,

            action:
              remove
                ? "product_image_removed"
                : "product_image_saved",

            target:
              product.path,

            createdAt:
              FieldValue.serverTimestamp()
          }
        );
      }
    );

    return Response.json({
      version:
        version + 1,

      imageId
    });
  } catch (e) {
    return Response.json(
      {
        message:
          e instanceof Blocked
            ? e.message
            : "Unable to update image."
      },

      {
        status:
          e instanceof Blocked
            ? e.status
            : 403
      }
    );
  }
}
