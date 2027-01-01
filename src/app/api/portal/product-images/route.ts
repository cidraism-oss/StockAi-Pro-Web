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
  inspectFile,

  checkRelease,

  type Inspection
} from "@/lib/fileQuarantine";

import {
  safeId
} from "@/lib/projectFinance";

import {
  FieldValue
} from "firebase-admin/firestore";

export const runtime =
  "nodejs";

/* ==========================================
   STOCKAI-PRO PROTECTED PRODUCT IMAGES
   ========================================== */

export async function POST(
  req: Request
) {
  try {
    const user =
      await identity(req);

    if (
      user?.role !== "customer"
    ) {
      throw new AccessDenied();
    }

    const {
      uid,
      db
    } = user;

    /* ======================================
       VALIDATE PRODUCT IDENTIFIERS
       ====================================== */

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

    /* ======================================
       VERIFY CUSTOMER PRODUCT ACCESS
       ====================================== */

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
        .collection(
          "catalogue"
        )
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

    let inspection:
      Inspection | undefined;

    /* ======================================
       PROCESS NEW PRODUCT IMAGE
       ====================================== */

    if (!remove) {
      const type =
        req.headers.get(
          "content-type"
        ) ?? "";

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

      /* Maximum original upload of 4 MB. */

      const raw = await readBody(
        req,

        type,

        4194304
      );

      /* ====================================
         VALIDATE ACTUAL FILE SIGNATURE
         ==================================== */

      const signature =
        type === "image/jpeg"

          ? raw
              .subarray(0, 3)
              .equals(
                Buffer.from(
                  "ffd8ff",

                  "hex"
                )
              )

          : type === "image/png"

            ? raw
                .subarray(0, 8)
                .equals(
                  Buffer.from(
                    "89504e470d0a1a0a",

                    "hex"
                  )
                )

            : raw
                .subarray(0, 4)
                .equals(
                  Buffer.from("RIFF")
                ) &&

              raw
                .subarray(8, 12)
                .equals(
                  Buffer.from("WEBP")
                );

      if (!signature) {
        throw new Blocked(
          "Image format does not match its content."
        );
      }

      /* ====================================
         SCAN BEFORE IMAGE PROCESSING
         ==================================== */

      inspection =
        await inspectFile(
          db,

          uid,

          "catalogue",

          raw
        );

      /* ====================================
         VALIDATE AND RE-ENCODE IMAGE
         ==================================== */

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

        /* Limit stored product image size. */

        if (bytes.length > 350000) {
          throw Error();
        }
      } catch {
        throw new Blocked(
          "Choose a smaller, valid still image."
        );
      }
    }

    /* ======================================
       GENERATE FINAL IMAGE FINGERPRINT
       ====================================== */

    const imageId =
      bytes

        ? fingerprint(bytes)

        : null;

    /* ======================================
       ATOMIC STORAGE AND AUTHORISATION
       ====================================== */

    await db.runTransaction(
      async tx => {
        const {
          root,

          product
        } = await check(tx);

        const ref = root
          .collection(
            "_productImages"
          )
          .doc(id);

        if (bytes) {
          if (!inspection) {
            throw Error();
          }

          /* Recheck original file inspection. */

          await checkRelease(
            db,

            tx,

            inspection
          );

          /* Check the converted image as well. */

          if (
            (
              await tx.get(
                db.doc(
                  "shieldQuarantine/catalogue-" +
                  imageId
                )
              )
            ).exists
          ) {
            throw new Blocked(
              "File held for review.",

              422
            );
          }

          tx.set(
            ref,

            {
              imageId,

              bytes
            }
          );
        } else {
          /*
             Image removal remains available
             during scanner outages.
          */

          tx.delete(ref);
        }

        /* ==================================
           UPDATE PRODUCT VERSION
           ================================== */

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

        /* ==================================
           RECORD CUSTOMER AUDIT EVENT
           ================================== */

        tx.create(
          root
            .collection(
              "auditEvents"
            )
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

            inspection:
              inspection?.verdict ??
              "removed",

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
    const status =
      e instanceof Blocked

        ? e.status

        : e instanceof AccessDenied

          ? 403

          : 503;

    return Response.json(
      {
        message:
          e instanceof Blocked

            ? e.message

            : "Unable to update image."
      },

      {
        status
      }
    );
  }
}
