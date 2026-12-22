import {
  registerHooks
} from "node:module";

import {
  pathToFileURL
} from "node:url";

const root = pathToFileURL(
  process.cwd() + "/"
).href;

registerHooks({
  resolve(name, context, next) {
    try {
      return next(name, context);

    } catch (error) {
      if (
        error.code !== "ERR_MODULE_NOT_FOUND" ||

        !context.parentURL?.startsWith(root) ||

        !/^(?:\.\.?\/)+[\w/-]+$/.test(name)
      ) {
        throw error;
      }

      const url = new URL(
        name + ".ts",

        context.parentURL
      );

      if (
        !url.href.startsWith(
          root + "src/"
        )
      ) {
        throw error;
      }

      return next(
        url.href,
        context
      );
    }
  }
});
