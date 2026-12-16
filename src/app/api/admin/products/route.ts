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

const valid = (id: string) =>
  /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(id) &&
  !Object.hasOwn(
    Object.prototype,
    id
  );

const text = (v: unknown) =>
  typeof v === "string"
    ? v.trim()
    : "";

const list = (v: unknown) =>
  Array.isArray(v)
    ? v.map(text).filter(Boolean)
    : [];

const image = (s: string) =>
  /^https:\/\/(firebasestorage\.googleapis\.com|storage\.googleapis\.com|images\.unsplash\.com|www\.stockai-pro\.co\.za)\/\S+$/i.test(
    s
  ) ||
  /^\/images\/[a-z0-9._/-]+$/i.test(s);

function reply(
  body: unknown,
  status = 200
) {
  return Response.json(body, {
    status,

    headers: {
      "Cache-Control":
        "private, no-store"
    }
  });
}

async function handle(req: Request) {
  try {
    const admin = await identity(req);

    if (admin?.role !== "admin") {
      return reply({}, 403);
    }

    const ref = admin.db.doc(
      "settings/app_pricing"
    );

    if (req.method === "GET") {
      const snap = await ref.get();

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

            name: text(p.name),

            industry:
              text(p.industry) ||
              text(p.category),

            category:
              text(p.category),

            description:
              text(p.description),

            price: String(
              p.price ?? ""
            ),

            setupFee: String(
              p.setupFee ?? 0
            ),

            extraUserPrice: String(
              p.extraUserPrice ?? 99
            ),

            currency:
              text(p.currency) ||
              "ZAR",

            features: list(
              p.features
            ).join("\n"),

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

        version: snap.updateTime
          ? snap.updateTime.seconds +
            "." +
            snap.updateTime.nanoseconds
          : "new"
      });
    }

    if (
      req.headers.get(
        "content-type"
      ) === "image/jpeg"
    ) {
      const bucketName =
        process.env.FIREBASE_STORAGE_BUCKET;

      if (!bucketName) {
        return reply({}, 503);
      }

      const bytes = Buffer.from(
        await req.arrayBuffer()
      );

      if (
        bytes.length > 2000000 ||
        bytes.length < 4 ||
        bytes.readUInt16BE(0) !==
          0xffd8 ||
        bytes.readUInt16BE(
          bytes.length - 2
        ) !== 0xffd9
      ) {
        return reply({}, 400);
      }

      const bucket = getStorage(
        getApp("stockai-web")
      ).bucket(bucketName);

      const file = bucket.file(
        "catalogue/" +
          randomUUID() +
          ".jpg"
      );

      const token = randomUUID();

      await file.save(bytes, {
        resumable: false,

        metadata: {
          contentType: "image/jpeg",

          metadata: {
            firebaseStorageDownloadTokens:
              token
          }
        }
      });

      return reply({
        url:
          "https://firebasestorage.googleapis.com/v0/b/" +
          bucket.name +
          "/o/" +
          encodeURIComponent(
            file.name
          ) +
          "?alt=media&token=" +
          token
      });
    }

    const b = await req
      .json()
      .catch(() => null);

    const id = text(b?.id);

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
        k =>
          typeof b[k] !== "string" ||
          b[k].length > 12000
      ) ||
      flags.some(
        k => typeof b[k] !== "boolean"
      ) ||
      costs.some(
        k =>
          !/^\d{1,9}(\.\d{1,2})?$/.test(
            text(b[k])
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
      name: text(b.name),

      industry: text(b.industry),

      category: text(b.category),

      description:
        text(b.description),

      features: list(
        b.features.split("\n")
      ),

      heroImage:
        images[0] || "",

      imageUrl: "",

      screenshots:
        images.slice(1),

      currency: "ZAR",

      price: Number(b.price),

      setupFee: Number(
        b.setupFee
      ),

      extraUserPrice: Number(
        b.extraUserPrice
      ),

      visible: b.published,

      hidden: !b.published,

      ...Object.fromEntries(
        flags.map(k => [
          k,
          b[k]
        ])
      )
    };

    const status =
      await admin.db.runTransaction(
        async tx => {
          const snap = await tx.get(
            ref
          );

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
                k =>
                  k.toLowerCase() ===
                  id.toLowerCase()
              )
            )
          ) {
            return 409;
          }

          const old = data[id];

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

          tx.set(
            ref,

            {
              [id]: {
                ...old,
                ...update
              }
            },

            {
              mergeFields: [id]
            }
          );

          tx.create(
            admin.db
              .collection(
                "catalogueAudit"
              )
              .doc(),

            {
              actor: admin.uid,

              id,

              createdAt:
                FieldValue.serverTimestamp(),

              action: b.create
                ? "create"
                : "edit",

              price: update.price,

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
  } catch {
    return reply({}, 503);
  }
}

export {
  handle as GET,
  handle as POST
};
