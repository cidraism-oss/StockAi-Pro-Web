import "server-only";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

export function database() {
  const name = "stockai-web";
  const existing = getApps().find(app => app.name === name);

  if (existing) return getFirestore(existing);

  const projectId = process.env.FIREBASE_ADMIN_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
  const privateKey =
    process.env.FIREBASE_ADMIN_PRIVATE_KEY?.replace(/\\n/g, "\n");

  if (!projectId || !clientEmail || !privateKey) {
    throw Error("Firebase unavailable");
  }

  return getFirestore(
    initializeApp(
      {
        credential: cert({
          projectId,
          clientEmail,
          privateKey
        })
      },
      name
    )
  );
}

const samples = {
  salesai: [
    "SalesAI",
    "Sales",
    "Track leads, quotations and follow-ups."
  ],
  healthai: [
    "HealthAI",
    "Healthcare",
    "Organise appointments and practice administration."
  ],
  stockai: [
    "StockAI",
    "Inventory",
    "Review stock levels, orders and warehouse activity."
  ]
};

function amount(value: unknown) {
  const n =
    typeof value === "string" && value.trim()
      ? Number(value)
      : value;

  return typeof n === "number" &&
    Number.isFinite(n) &&
    n >= 0
    ? n
    : null;
}

function words(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function picture(value: unknown) {
  const url = words(value);

  return (
    /^https:\/\/(firebasestorage\.googleapis\.com|storage\.googleapis\.com|images\.unsplash\.com|www\.stockai-pro\.co\.za)\//i.test(
      url
    ) ||
    /^\/images\/[a-z0-9._/-]+$/i.test(url)
  );
}

export async function catalogue() {
  const preview =
    process.env.STOCKAI_CATALOGUE_ENABLED !== "true";

  const data: Record<string, unknown> = preview
    ? Object.fromEntries(
        Object.entries(samples).map(
          ([id, [name, industry, description]]) => [
            id,
            { name, industry, description }
          ]
        )
      )
    : (await database().doc("settings/app_pricing").get())
        .data() ?? {};

  return Object.entries(data)
    .flatMap(([id, entry]) => {
      if (
        !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(id) ||
        !entry ||
        typeof entry !== "object" ||
        Array.isArray(entry)
      ) {
        return [];
      }

      const v = entry as Record<string, unknown>;

      if (
        v.visible === false ||
        v.hidden === true ||
        v.active === false ||
        v.published === false
      ) {
        return [];
      }

      const coming = v.comingSoon === true;
      const price = amount(v.price);

      const images = [
        v.heroImage,
        v.imageUrl,
        ...(Array.isArray(v.screenshots)
          ? v.screenshots
          : [])
      ]
        .filter(picture)
        .map(words)
        .slice(0, 6);

      return [
        {
          id,
          preview,
          coming,
          price,
          images,
          name: words(v.name) || id,
          description: words(v.description),
          industry:
            words(v.industry) ||
            words(v.category) ||
            "General",
          features: Array.isArray(v.features)
            ? v.features.map(words).filter(Boolean)
            : [],
          popular: v.popular === true,
          details: v.aboutPageEnabled !== false,
          setup: amount(v.setupFee ?? 0),
          extra: amount(v.extraUserPrice ?? 99),

          buy:
            !preview &&
            !coming &&
            price !== null &&
            process.env.STOCKAI_PURCHASES_ENABLED ===
              "true",

          demo:
            !preview &&
            !coming &&
            v.demoEnabled !== false &&
            Object.hasOwn(samples, id) &&
            process.env.STOCKAI_DEMOS_ENABLED === "true"
        }
      ];
    })
    .sort(
      (a, b) =>
        Number(b.popular) - Number(a.popular) ||
        a.name.localeCompare(b.name)
    );
}

export type Product =
  Awaited<ReturnType<typeof catalogue>>[number];
