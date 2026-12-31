import "server-only";

import { platformTemplate } from "./websiteProviderScope";
import { storeTemplate } from "./websiteStorefront";

import {
  FieldValue,
  type Firestore,
  type Transaction
} from "firebase-admin/firestore";

import { demoSource } from "./demoAssistant";

import {
  digest,
  type Scope
} from "./knowledgePrivacy";

import {
  readComponent
} from "./codeKnowledge";

/* ==========================================
   STOCKAI-CORE COMPONENT LIBRARY
   ========================================== */

function component(
  path: string,
  purpose: string,
  content: object
) {
  const source =
    JSON.stringify(content, null, 2) + "\n";

  const id = digest([
    path,
    purpose,
    source
  ]);

  return Object.freeze({
    id,
    path,
    purpose,
    source
  });
}

/* ==========================================
   APPROVED WEBSITE CONFIGURATION TEMPLATES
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
   VERIFY APPROVED TEMPLATE VERSIONS
   ========================================== */

export async function templatesReady(
  db: Firestore,
  tx: Transaction
) {
  const versions =
    db.collection("coreLibraryVersions");

  const records = await tx.getAll(
    ...library.map(
      t => versions.doc(t.id)
    )
  );

  return library.every(
    t =>
      records.some(
        r =>
          r.id === t.id &&
          r.get("active") === true &&
          r.get("path") === t.path
      )
  );
}

/* ==========================================
   COMPONENT GENERATION INPUT
   ========================================== */

type Input = {
  pages?: unknown;

  requirements?: unknown;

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
   AUTOMATIC INTERNAL COMPONENT RETRIEVAL

   Trusted scope must originate from an
   authorised server-side worker.
   ========================================== */

export async function reuse(
  db: Firestore,

  input: unknown,

  trusted?: {
    scope: Scope;
    key: string;
  }
) {
  const data = input as Input | null;

  const file = data?.file;

  const item = library.find(
    t => t.path === file?.path
  );

  if (
    !file ||
    typeof file.path !== "string" ||

    !Array.isArray(data?.paths) ||

    !data.paths.includes(
      "src/app/page.tsx"
    ) ||

    !data.paths.includes(file.path) ||

    !Array.isArray(data.dependencies) ||

    !Array.isArray(file.dependsOn)
  ) {
    if (item) {
      throw Error(
        "Invalid configuration request"
      );
    }

    return null;
  }

  /* INTERNAL REUSE INCURS NO EXTERNAL TOKENS */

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
     NATIVE AND APPROVED LEARNED COMPONENTS
     ======================================== */

  if (!item) {
    const native =
      platformTemplate(
        file.path,
        data.requirements
      ) ??

      storeTemplate(file.path) ??

      demoSource(
        file.path,
        data.pages
      );

    if (native !== null) {
      return local(native);
    }

    if (
      !trusted ||

      !/^src\/(?:app|components)\/[a-zA-Z0-9_/-]+\.tsx$/.test(
        file.path
      )
    ) {
      return null;
    }

    const source =
      await readComponent(
        db,
        trusted.scope,
        file.path,
        trusted.key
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
      t =>
        data.paths!.filter(
          p => p === t.path
        ).length === 1
    )
  ) {
    throw Error(
      "Website configuration mismatch"
    );
  }

  /* ========================================
     RECORD VALIDATED TEMPLATE REUSE
     ======================================== */

  return db.runTransaction(
    async tx => {
      if (
        !await templatesReady(db, tx)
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
          uses: FieldValue.increment(1),
          lastUse: Date.now()
        }
      );

      return local(item.source);
    }
  );
}
