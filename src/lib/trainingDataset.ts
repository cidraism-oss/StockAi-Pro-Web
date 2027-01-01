import "server-only";

import ts from "typescript";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  digest,
  scopeKey,
  type Scope
} from "./knowledgePrivacy";

import {
  readComponent
} from "./codeKnowledge";

export type Selection = {
  path: string;

  key: string;
};

const allowed = new Set(
  (
    "main section header footer article nav aside div span p h1 h2 h3 ul ol li form label input button a img figure table tr td"
  ).split(" ")
);

export function layoutSample(
  source: string
) {
  if (
    Buffer.byteLength(source) >
      200000
  ) {
    return null;
  }

  const file =
    ts.createSourceFile(
      "layout.tsx",

      source,

      ts.ScriptTarget.Latest,

      true
    );

  const tags: string[] = [];

  function visit(
    n: ts.Node
  ) {
    if (tags.length > 512) {
      return;
    }

    if (
      ts.isJsxElement(n) ||

      ts.isJsxSelfClosingElement(n)
    ) {
      const name = (
        ts.isJsxElement(n)
          ? n.openingElement
          : n
      ).tagName.getText(file);

      if (!allowed.has(name)) {
        return;
      }

      const leaf =
        ts.isJsxSelfClosingElement(n);

      tags.push(
        "<" +
        name +
        (
          leaf
            ? "/>"
            : ">"
        )
      );

      if (!leaf) {
        n.children.forEach(
          visit
        );

        tags.push(
          "</" +
          name +
          ">"
        );
      }
    } else {
      ts.forEachChild(
        n,
        visit
      );
    }
  }

  visit(file);

  if (
    tags.length < 4 ||
    tags.length > 512
  ) {
    return null;
  }

  return {
    task:
      "layout-structure-v1",

    structure:
      tags.join("")
  };
}

export function permission(
  db: Firestore,

  s: Scope
) {
  return db.doc(
    "websiteTrainingConsent/" +
      scopeKey(s)
  );
}

export async function dataset(
  db: Firestore,

  s: Scope,

  items: Selection[]
) {
  if (
    !Array.isArray(items) ||

    !items.length ||

    items.length > 32
  ) {
    throw Error(
      "Select 1 to 32 components"
    );
  }

  const consent =
    await permission(
      db,
      s
    ).get();

  const version =
    consent.get("version");

  if (
    consent.get("allowed") !== true ||

    !Number.isSafeInteger(version) ||

    version < 1
  ) {
    throw Error(
      "Training consent required"
    );
  }

  const samples =
    new Map<
      string,

      NonNullable<
        ReturnType<
          typeof layoutSample
        >
      >
    >();

  for (const item of items) {
    const source =
      await readComponent(
        db,

        s,

        item.path,

        item.key
      );

    if (!source) {
      throw Error(
        "Approval missing or expired"
      );
    }

    const sample =
      layoutSample(source);

    if (!sample) {
      throw Error(
        "Unsupported layout"
      );
    }

    samples.set(
      digest(sample),
      sample
    );
  }

  const values = [
    ...samples.values()
  ];

  return {
    version,

    values,

    hash: digest([
      scopeKey(s),
      version,
      values
    ])
  };
}
