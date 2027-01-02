import {
  paidPreviewHost,

  previewPath
} from "./paidPreviewHost.mjs";

export function paidPreviewRuntime(
  image,

  access,

  launch
) {
  const slots =
    new Map();

  let stopped =
    false;

  function discard(
    key,

    slot
  ) {
    if (
      slots.get(key) !== slot
    ) {
      return;
    }

    slots.delete(key);

    clearTimeout(
      slot.timer
    );

    slot.controller.abort();

    slot.host?.close();
  }

  async function page(
    uid,

    key,

    path
  ) {
    if (
      stopped ||

      !previewPath(path)
    ) {
      throw Error(
        "Unavailable"
      );
    }

    const current =
      await access(
        uid,

        key,

        false
      );

    if (stopped) {
      throw Error(
        "Stopped"
      );
    }

    let slot =
      slots.get(key);

    if (
      slot &&

      (
        slot.uid !== uid ||

        slot.digest !== current.digest ||

        slot.host?.closed ||

        Date.now() >= slot.until
      )
    ) {
      discard(
        key,

        slot
      );

      slot = undefined;
    }

    if (!slot) {
      if (
        slots.size >= 2
      ) {
        throw Error(
          "Preview capacity reached"
        );
      }

      const controller =
        new AbortController();

      slot = {
        uid,

        digest:
          current.digest,

        controller,

        until:
          Date.now() + 900000
      };

      slots.set(
        key,

        slot
      );

      slot.timer =
        setTimeout(
          () =>
            discard(
              key,

              slot
            ),

          900000
        );

      slot.timer.unref();

      slot.ready =
        (async () => {
          const snapshot =
            await access(
              uid,

              key,

              true
            );

          if (
            snapshot.digest !==
            current.digest
          ) {
            throw Error(
              "Package changed"
            );
          }

          const host =
            await paidPreviewHost(
              image,

              snapshot,

              controller.signal,

              launch
            );

          if (
            controller.signal.aborted
          ) {
            host.close();

            throw Error(
              "Expired"
            );
          }

          slot.host = host;

          return host;
        })();
    }

    try {
      const host =
        await slot.ready;

      const output =
        await host.page(path);

      const latest =
        await access(
          uid,

          key,

          false
        );

      if (
        latest.digest !==
          slot.digest ||

        host.closed ||

        Date.now() >= slot.until ||

        slots.get(key) !== slot
      ) {
        throw Error(
          "Expired"
        );
      }

      return output;

    } catch (error) {
      discard(
        key,

        slot
      );

      throw error;
    }
  }

  return {
    page,

    close() {
      stopped = true;

      for (
        const [key, slot] of slots
      ) {
        discard(
          key,

          slot
        );
      }
    }
  };
}
