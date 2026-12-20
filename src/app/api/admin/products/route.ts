import sharp from "sharp";

import {
  Blocked,
  fingerprint,
  readBody,
  readJson,
  reject
} from "@/lib/uploadShield";

import {
  randomUUID
} from "node:crypto";

import {
  getApp
} from "firebase-admin/app";

import {
  getStorage
} from "firebase-admin/storage";

import {
  FieldValue
} from "firebase-admin/firestore";

import {
  identity
} from "../../../../lib/identity";

const valid = (
  id: string
) =>
  /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(id) &&

  !Object.hasOwn(
    Object.prototype,

    id
  );

const text = (
  value: unknown
) =>
  typeof value === "string"
    ? value.trim()
    : "";

const list = (
  value: unknown
) =>
  Array.isArray(value)
    ? value.map(text).filter(Boolean)
    : [];

const image = (
  value: string
) =>
  /^https:\/\/(firebasestorage\.googleapis\.com|storage\.googleapis\.com|images\.unsplash\.com|www\.stockai-pro\.co\.za)\/\S+$/i.test(
    value
  ) ||

  /^\/images\/[a-z0-9._/-]+$/i.test(
    value
  );

function reply(
  body: unknown,

  status = 200
) {
  return Response.json(
    body,

    {
      status,

      headers: {
        "Cache-Control":
          "private, no-store"
      }
    }
  );
}

async function handle(
  req: Request
) {
  try {
    const admin =
      await identity(req);

    if (
      admin?.role !== "admin"
    ) {
      return reply({}, 403);
    }

    const ref = admin.db.doc(
      "settings/app_pricing"
    );

    if (req.method === "GET") {
      const snap =
        await ref.get();

      const items = Object.entries(
        snap.data() ?? {}
      ).flatMap(([id, p]) => {
        if (
          !valid(id) ||

          !p ||

          typeof p !== "object" ||

          Array.isArray(p)
        ) {
          return [];
        }

        return [
          {
            id,

            name:
              text(p.name),

            industry:
              text(p.industry) ||
              text(p.category),

            category:
              text(p.category),

            description:
              text(p.description),

            price:
              String(p.price ?? ""),

            setupFee:
              String(p.setupFee ?? 0),

            extraUserPrice:
              String(
                p.extraUserPrice ?? 99
              ),

            currency:
              text(p.currency) || "ZAR",

            features:
              list(p.features)
                .join("\n"),

            images: [
              text(p.heroImage),

              text(p.imageUrl),

              ...list(p.screenshots)
            ]
              .filter(Boolean)
              .join("\n"),

            published:
              p.visible !== false &&

              p.hidden !== true &&

              p.published !== false,

            active:
              p.active !== false,

            popular:
              p.popular === true,

            comingSoon:
              p.comingSoon === true,

            demoEnabled:
              p.demoEnabled !== false,

            aboutPageEnabled:
              p.aboutPageEnabled !== false
          }
        ];
      });

      return reply({
        items,

        version:
          snap.updateTime

            ? snap.updateTime.seconds +
              "." +
              snap.updateTime.nanoseconds

            : "new"
      });
    }

    const {
      db,

      uid
    } = admin;

    let digest = "";

    const fail = async (
      error: unknown
    ): Promise<never> => {
      if (
        error instanceof Blocked
      ) {
        await reject(
          db,

          uid,

          "catalogue",

          error.message,

          digest
        );
      }

      throw error;
    };

    if (
      req.headers.get(
        "content-type"
      ) === "image/jpeg"
    ) {
      const name =
        process.env.FIREBASE_STORAGE_BUCKET;

      if (!name) {
        return reply({}, 503);
      }

      const bytes = await readBody(
        req,

        "image/jpeg",

        2000000
      ).catch(fail);

      digest =
        fingerprint(bytes);

      const quarantine = db.doc(
        "shieldQuarantine/catalogue-" +
          digest
      );

      if (
        (await quarantine.get()).exists
      ) {
        return reply({}, 400);
      }

      let clean: Buffer;

      try {
        const input = sharp(
          bytes,

          {
            failOn: "warning",

            limitInputPixels:
              16000000
          }
        );

        const meta =
          await input.metadata();

        if (
          meta.format !== "jpeg" ||

          (meta.pages ?? 1) !== 1
        ) {
          throw Error();
        }

        clean = await input
          .rotate()

          .resize(
            2400,

            2400,

            {
              fit: "inside",

              withoutEnlargement:
                true
            }
          )

          .jpeg({
            quality: 85
          })

          .toBuffer();

        if (
          clean.length > 2000000
        ) {
          throw Error();
        }
      } catch {
        return await fail(
          new Blocked(
            "Invalid or oversized JPEG."
          )
        );
      }

      const bucket = getStorage(
        getApp("stockai-web")
      ).bucket(name);

      const file = bucket.file(
        "catalogue/" +
        randomUUID() +
        ".jpg"
      );

      const token =
        randomUUID();

      await file.save(
        clean,

        {
          resumable: false,

          metadata: {
            contentType:
              "image/jpeg",

            metadata: {
              firebaseStorageDownloadTokens:
                token
            }
          }
        }
      );

      const url =
        "https://firebasestorage.googleapis.com/v0/b/" +
        bucket.name +
        "/o/" +
        encodeURIComponent(
          file.name
        ) +
        "?alt=media&token=" +
        token;

      const entry = {
        actor: uid,

        area: "catalogue",

        decision: "accepted",

        reason: "JPEG re-encoded",

        digest,

        output:
          fingerprint(clean),

        at:
          Date.now()
      };

      const batch =
        db.batch();

      batch.create(
        db.doc(
          "shieldImages/" +
          fingerprint(url)
        ),

        entry
      );

      batch.create(
        db.collection(
          "shieldUploadEvents"
        ).doc(),

        entry
      );

      await batch.commit();

      return reply({
        url
      });
    }

    const b = await readJson(
      req,

      500000
    ).catch(fail);

    const id =
      text(b?.id);

    if (
      !valid(id) ||

      typeof b.create !== "boolean"
    ) {
      return reply({}, 400);
    }

    const fields = [
      "name",

      "industry",

      "category",

      "description",

      "features",

      "images"
    ];

    const flags = [
      "published",

      "active",

      "popular",

      "comingSoon",

      "demoEnabled",

      "aboutPageEnabled"
    ];

    const costs = [
      "price",

      "setupFee",

      "extraUserPrice"
    ];

    if (
      fields.some(
        key =>
          typeof b[key] !== "string" ||

          b[key].length > 12000
      ) ||

      flags.some(
        key =>
          typeof b[key] !== "boolean"
      ) ||

      costs.some(
        key =>
          !/^\d{1,9}(\.\d{1,2})?$/.test(
            text(b[key])
          )
      ) ||

      !text(b.name) ||

      !text(b.industry) ||

      (
        b.published &&

        !text(b.description)
      )
    ) {
      return reply({}, 400);
    }

    const images = list(
      b.images.split("\n")
    );

    if (
      images.length > 6 ||

      !images.every(image)
    ) {
      return reply({}, 400);
    }

    const update = {
      name:
        text(b.name),

      industry:
        text(b.industry),

      category:
        text(b.category),

      description:
        text(b.description),

      features:
        list(
          b.features.split("\n")
        ),

      heroImage:
        images[0] || "",

      imageUrl: "",

      screenshots:
        images.slice(1),

      currency: "ZAR",

      price:
        Number(b.price),

      setupFee:
        Number(b.setupFee),

      extraUserPrice:
        Number(b.extraUserPrice),

      visible:
        b.published,

      hidden:
        !b.published,

      ...Object.fromEntries(
        flags.map(
          key => [
            key,

            b[key]
          ]
        )
      )
    };

    const status =
      await admin.db.runTransaction(
        async tx => {
          const snap =
            await tx.get(ref);

          const data =
            snap.data() ?? {};

          if (
            (
              snap.updateTime

                ? snap.updateTime.seconds +
                  "." +
                  snap.updateTime.nanoseconds

                : "new"
            ) !== b.version ||

            b.create ===
              Object.hasOwn(data, id) ||

            (
              b.create &&

              Object.keys(data).some(
                key =>
                  key.toLowerCase() ===
                  id.toLowerCase()
              )
            )
          ) {
            return 409;
          }

          const old =
            data[id];

          if (
            !b.create &&

            (
              !old ||

              typeof old !== "object" ||

              Array.isArray(old) ||

              (
                old.currency &&

                old.currency !== "ZAR"
              )
            )
          ) {
            return 400;
          }

          const previous = [
            text(old?.heroImage),

            text(old?.imageUrl),

            ...list(old?.screenshots)
          ];

          for (
            const url of new Set(images)
          ) {
            const proof = await tx.get(
              db.doc(
                "shieldImages/" +
                fingerprint(url)
              )
            );

            if (
              !proof.exists &&

              previous.includes(url)
            ) {
              continue;
            }

            if (
              proof.get(
                "decision"
              ) !== "accepted" ||

              (
                await tx.get(
                  db.doc(
                    "shieldQuarantine/catalogue-" +
                    proof.get("digest")
                  )
                )
              ).exists
            ) {
              tx.create(
                db.collection(
                  "shieldUploadEvents"
                ).doc(),

                {
                  actor:
                    uid,

                  area:
                    "catalogue",

                  decision:
                    "blocked",

                  reason:
                    "Unverified link",

                  digest:
                    fingerprint(url),

                  at:
                    Date.now()
                }
              );

              return 400;
            }
          }

          tx.set(
            ref,

            {
              [id]: {
                ...old,

                ...update
              }
            },

            {
              mergeFields: [
                id
              ]
            }
          );

          tx.create(
            admin.db.collection(
              "catalogueAudit"
            ).doc(),

            {
              actor:
                admin.uid,

              id,

              createdAt:
                FieldValue.serverTimestamp(),

              action:
                b.create
                  ? "create"
                  : "edit",

              price:
                update.price,

              published:
                b.published
            }
          );

          return 200;
        }
      );

    return reply(
      {
        ok: status === 200
      },

      status
    );
  } catch (error) {
    if (error instanceof Blocked) {
      return reply(
        {
          error:
            error.message
        },

        error.status
      );
    }

    return reply({}, 503);
  }
}

export {
  handle as GET,

  handle as POST
};
