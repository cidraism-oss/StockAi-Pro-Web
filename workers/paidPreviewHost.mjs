import {
  startDemo
} from "./demoHost.mjs";

import {
  digest
} from "./paidCandidate.mjs";

export function previewPath(path) {
  return (
    typeof path === "string" &&

    path.length <= 512 &&

    (
      /^\/(?:page-(?:[2-9]|[1-9]\d|100)\/?)?$/.test(
        path
      ) ||

      /^\/_next\/static\/(?:[\w-]+\/)*[\w-]+(?:\.[\w-]+)*\.(?:css|woff2|png|jpg|jpeg|webp|gif)$/.test(
        path
      )
    )
  );
}

export async function paidPreviewHost(
  image,

  snapshot,

  signal,

  launch = startDemo
) {
  signal.throwIfAborted();

  if (
    digest([
      snapshot.base,

      [...snapshot.files]
    ]) !== snapshot.digest
  ) {
    throw Error(
      "Snapshot changed"
    );
  }

  const host =
    await launch(
      image,

      snapshot,

      signal
    );

  return {
    close:
      () => host.close(),

    get closed() {
      return (
        host.closed ||

        signal.aborted
      );
    },

    async page(path) {
      signal.throwIfAborted();

      if (
        !previewPath(path)
      ) {
        throw Error(
          "Invalid path"
        );
      }

      const result =
        await host.page(path);

      signal.throwIfAborted();

      const asset =
        path.startsWith(
          "/_next/"
        );

      const allowed =
        asset

          ? [
              "text/css",

              "font/woff2",

              "image/png",

              "image/jpeg",

              "image/webp",

              "image/gif"
            ]

          : [
              "text/html"
            ];

      if (
        result.status !== 200 ||

        !allowed.includes(
          result.type
        ) ||

        !Buffer.isBuffer(
          result.body
        ) ||

        !result.body.length ||

        result.body.length >
          4194304
      ) {
        throw Error(
          "Invalid preview response"
        );
      }

      return {
        body:
          result.body,

        type:
          result.type
      };
    }
  };
}
