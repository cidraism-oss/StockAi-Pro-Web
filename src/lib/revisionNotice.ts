import type {
  Firestore
} from "firebase-admin/firestore";

import {
  currentPreview
} from "./paidPreviewDecision";

type API =
  Parameters<typeof currentPreview>[2];

type Send = (
  uid: string,

  id: string,

  reminder: boolean
) => Promise<string>;

export async function revisionNotice(
  db: Firestore,

  api: API,

  key: string,

  send: Send
) {
  if (
    !/^[a-f0-9]{64}$/.test(key)
  ) {
    throw Error(
      "Invalid key"
    );
  }

  const ref = db.doc(
    "paidRevisionNotices/" + key
  );

  const claim =
    await db.runTransaction(
      async tx => {
        const [
          pkg,

          status
        ] = await tx.getAll(
          db.doc(
            "paidRevisionPreviewPackages/" +
            key
          ),

          ref
        );

        const uid =
          pkg.get("owner");

        const row =
          status.data();

        const now =
          Date.now();

        if (
          pkg.get("state") !==
            "pending_preview" ||

          row?.claim ||

          row?.remindedAt ||

          (
            row?.sentAt &&

            now - row.sentAt <
              48 * 3600000
          )
        ) {
          return null;
        }

        const {
          p
        } = await currentPreview(
          db,

          tx,

          api,

          uid,

          key
        );

        if (
          row &&

          row.digest !== p.digest
        ) {
          throw Error(
            "Preview changed"
          );
        }

        const reminder =
          !!row?.sentAt;

        const id =
          "paid-revision-" +

          key +

          (
            reminder

              ? "-reminder"

              : "-ready"
          );

        tx.set(
          ref,

          {
            claim:
              id,

            claimedAt:
              now,

            digest:
              p.digest
          },

          {
            merge: true
          }
        );

        return {
          id,

          uid,

          reminder
        };
      }
    );

  if (!claim) {
    return false;
  }

  try {
    const messageId =
      await send(
        claim.uid,

        claim.id,

        claim.reminder
      );

    if (!messageId) {
      throw Error(
        "Unconfirmed delivery"
      );
    }

    await ref.update({
      claim:
        null,

      state:
        "accepted",

      [
        claim.reminder

          ? "reminderId"

          : "messageId"
      ]:
        messageId,

      [
        claim.reminder

          ? "remindedAt"

          : "sentAt"
      ]:
        Date.now()
    });

    return true;

  } catch {
    await ref.update({
      state:
        "check_delivery"
    });

    throw Error(
      "Check delivery before retrying"
    );
  }
}
