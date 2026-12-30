import "server-only";

import {
  storeTemplate
} from "./websiteStorefront";

import {
  createHash
} from "node:crypto";

import {
  FieldValue,
  type Firestore,
  type Transaction
} from "firebase-admin/firestore";

import {
  demoSource
} from "./demoAssistant";

/* ==========================================
   STOCKAI-PRO
   REUSABLE DEVELOPMENT COMPONENT LIBRARY
   ========================================== */

/* ==========================================
   GENERATE VERSIONED COMPONENT
   ========================================== */

function component(
  path: string,

  purpose: string,

  content: object
) {
  const source =
    JSON.stringify(
      content,
      null,
      2
    ) + "\n";

  const id = createHash("sha256")
    .update(
      JSON.stringify([
        path,
        purpose,
        source
      ])
    )
    .digest("hex");

  return Object.freeze({
    id,
    path,
    purpose,
    source
  });
}

/* ==========================================
   APPROVED WEBSITE CONFIGURATION LIBRARY
   ========================================== */

export const library = Object.freeze([
  component(
    "package.json",

    "Next.js dependencies and build scripts",

    {
      name: "stockai-website-demo",

      private: true,

      version: "1.0.0",

      scripts: {
        dev: "next dev",

        build: "next build",

        start: "next start",

        typecheck: "tsc --noEmit"
      },

      dependencies: {
        next: "15.5.31",

        react: "19.3.1",

        "react-dom": "19.3.1"
      },

      devDependencies: {
        typescript: "5.9.3",

        "@types/node": "22.20.8",

        "@types/react": "19.3.4",

        "@types/react-dom": "19.3.0"
      }
    }
  ),

  component(
    "tsconfig.json",

    "Strict TypeScript settings",

    {
      compilerOptions: {
        target: "ES2022",

        lib: [
          "dom",
          "dom.iterable",
          "esnext"
        ],

        strict: true,

        noEmit: true,

        skipLibCheck: true,

        esModuleInterop: true,

        module: "esnext",

        moduleResolution: "bundler",

        resolveJsonModule: true,

        isolatedModules: true,

        jsx: "preserve",

        incremental: true,

        plugins: [
          {
            name: "next"
          }
        ],

        paths: {
          "@/*": [
            "./src/*"
          ]
        }
      },

      include: [
        "next-env.d.ts",

        "**/*.ts",

        "**/*.tsx",

        ".next/types/**/*.ts"
      ],

      exclude: [
        "node_modules"
      ]
    }
  )
]);

/* ==========================================
   VERIFY APPROVED COMPONENT VERSIONS
   ========================================== */

export async function templatesReady(
  db: Firestore,

  tx: Transaction
) {
  const versions = db.collection(
    "coreLibraryVersions"
  );

  const records = await tx.getAll(
    ...library.map(
      template =>
        versions.doc(template.id)
    )
  );

  return library.every(
    template =>
      records.some(
        record =>
          record.id === template.id &&

          record.get("active") === true &&

          record.get("path") ===
            template.path
      )
  );
}

/* ==========================================
   COMPONENT GENERATION INPUT
   ========================================== */

type Input = {
  pages?: unknown;

  file?: {
    path: string;

    purpose: string;

    dependsOn: string[];
  };

  paths?: string[];

  dependencies?: {
    path: string;

    source: string;
  }[];
};

/* ==========================================
   REUSE EXISTING DEVELOPMENT COMPONENTS
   ========================================== */

export async function reuse(
  db: Firestore,

  input: unknown
) {
  const data =
    input as Input | null;

  const file = data?.file;

  const item = library.find(
    template =>
      template.path === file?.path
  );

  /* ========================================
     VALIDATE GENERATION REQUEST
     ======================================== */

  if (
    !file ||

    !Array.isArray(data?.paths) ||

    !data.paths.includes(
      "src/app/page.tsx"
    ) ||

    !data.paths.includes(file.path) ||

    !Array.isArray(
      data.dependencies
    ) ||

    !Array.isArray(
      file.dependsOn
    )
  ) {
    if (item) {
      throw Error(
        "Invalid configuration request"
      );
    }

    return null;
  }

  /* ========================================
     GENERATE LOCAL COMPONENT RESPONSE

     Local component reuse consumes no
     external AI input or output tokens.
     ======================================== */

  const local = (
    source: string
  ) => ({
    incoming: 0,

    outgoing: 0,

    value: {
      path: file.path,

      source
    }
  });

  /* ========================================
     REUSABLE WEBSITE FUNCTIONALITY

     Includes:
     - Product catalogue preview
     - Shopping preview API
     - Financial components
     - CORE assistant
     - Voice interaction
     ======================================== */

  if (!item) {
    const source =
      storeTemplate(file.path) ??

      demoSource(
        file.path,

        data.pages
      );

    return source === null
      ? null
      : local(source);
  }

  /* ========================================
     VERIFY CONFIGURATION DEPENDENCIES
     ======================================== */

  const deps = data.dependencies;

  const valid =
    item.path === "package.json"

      ? (
          !deps.length &&

          !file.dependsOn.length
        )

      : (
          file.dependsOn.length === 1 &&

          file.dependsOn[0] ===
            "package.json" &&

          deps.length === 1 &&

          deps[0]?.path ===
            "package.json" &&

          deps[0].source ===
            library[0].source
        );

  if (
    !valid ||

    item.purpose !== file.purpose ||

    !library.every(
      template =>
        data.paths!.filter(
          path =>
            path === template.path
        ).length === 1
    )
  ) {
    throw Error(
      "Website configuration mismatch"
    );
  }

  /* ========================================
     VERIFY APPROVAL AND RECORD REUSE
     ======================================== */

  return db.runTransaction(
    async tx => {
      if (
        !await templatesReady(
          db,
          tx
        )
      ) {
        throw Error(
          "Website templates unavailable"
        );
      }

      tx.update(
        db.collection(
          "coreLibraryVersions"
        ).doc(item.id),

        {
          uses:
            FieldValue.increment(1),

          lastUse:
            Date.now()
        }
      );

      return local(
        item.source
      );
    }
  );
}
