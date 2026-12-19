import "server-only";

import {
  demoSource
} from "./demoAssistant";

import {
  createHash
} from "node:crypto";

import {
  FieldValue,
  type Firestore
} from "firebase-admin/firestore";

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

  const id =
    createHash("sha256")
      .update(
        JSON.stringify([
          path,
          purpose,
          source
        ])
      )
      .digest("hex");

  return {
    id,
    path,
    purpose,
    source
  };
}

export const library = [
  component(
    "package.json",

    "Next.js dependencies and build scripts",

    {
      name:
        "stockai-website-demo",

      private: true,

      version: "1.0.0",

      scripts: {
        dev:
          "next dev",

        build:
          "next build",

        start:
          "next start",

        typecheck:
          "tsc --noEmit"
      },

      dependencies: {
        next:
          "15.5.31",

        react:
          "19.3.1",

        "react-dom":
          "19.3.1"
      },

      devDependencies: {
        typescript:
          "5.9.3",

        "@types/node":
          "22.20.8",

        "@types/react":
          "19.3.4",

        "@types/react-dom":
          "19.3.0"
      }
    }
  ),

  component(
    "tsconfig.json",

    "Strict TypeScript settings",

    {
      compilerOptions: {
        target:
          "ES2022",

        lib: [
          "dom",
          "dom.iterable",
          "esnext"
        ],

        strict: true,

        noEmit: true,

        skipLibCheck: true,

        esModuleInterop: true,

        module:
          "esnext",

        moduleResolution:
          "bundler",

        resolveJsonModule: true,

        isolatedModules: true,

        jsx:
          "preserve",

        incremental: true,

        plugins: [
          {
            name:
              "next"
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
];

export async function reuse(
  db: Firestore,
  input: unknown
) {
  const data = input as {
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
  } | null;

  const file =
    data?.file;

  if (
    !file ||

    !Array.isArray(data?.paths) ||

    !data.paths.includes(
      "src/app/page.tsx"
    ) ||

    !data.paths.includes(
      file.path
    ) ||

    !Array.isArray(
      data.dependencies
    ) ||

    !Array.isArray(
      file.dependsOn
    )
  ) {
    return null;
  }

  const source =
    demoSource(
      file.path,
      data.pages
    );

  if (source !== null) {
    return {
      incoming: 0,

      outgoing: 0,

      value: {
        path:
          file.path,

        source
      }
    };
  }

  const item = library.find(
    c =>
      c.path === file.path &&

      c.purpose === file.purpose
  );

  if (!item) {
    return null;
  }

  const deps =
    data.dependencies;

  if (
    item.path === "package.json"
  ) {
    if (
      deps.length ||

      file.dependsOn.length
    ) {
      return null;
    }
  } else if (
    file.dependsOn.length !== 1 ||

    file.dependsOn[0] !==
      "package.json" ||

    deps.length !== 1 ||

    deps[0]?.path !==
      "package.json" ||

    deps[0].source !==
      library[0].source
  ) {
    return null;
  }

  const ref = db.collection(
    "coreLibraryVersions"
  ).doc(item.id);

  return db.runTransaction(
    async tx => {
      const record =
        await tx.get(ref);

      if (
        record.get("active") !== true ||

        record.get("path") !==
          item.path
      ) {
        return null;
      }

      tx.update(
        ref,
        {
          uses:
            FieldValue.increment(1),

          lastUse:
            Date.now()
        }
      );

      return {
        incoming: 0,

        outgoing: 0,

        value: {
          path:
            item.path,

          source:
            item.source
        }
      };
    }
  );
}
