import { getApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue } from "firebase-admin/firestore";
import { Resend } from "resend";

import { identity } from "@/lib/identity";
import { safeId } from "@/lib/projectFinance";

import {
  Blocked,
  readJson,
  fingerprint
} from "@/lib/uploadShield";

import {
  AccessDenied,
  checkAccount,
  productionAccess,
  validGrants
} from "@/lib/productionAccess";

/* ==========================================
   STOCKAI CORE STAFF MANAGEMENT
   ========================================== */

function reply(
  data: object,
  status = 200
) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store"
    }
  });
}

export async function POST(req: Request) {
  try {
    const user = await identity(req);

    if (user?.role !== "customer") {
      throw new AccessDenied();
    }

    const { db, uid } = user;

    const {
      action,
      project,
      subject,
      version,
      grants,
      email,
      id,
      issued: expected
    } = await readJson(req, 8192) ?? {};

    const auth = getAuth(
      getApp("stockai-web")
    );

    const mailbox =
      user.email.trim().toLowerCase();

    const recipient = fingerprint(mailbox);

    const invites = db.collection(
      "coreStaffInvites"
    );

    const now = FieldValue.serverTimestamp();

    /* ======================================
       RETRIEVE EMPLOYEE INVITATIONS
       ====================================== */

    if (action === "inbox") {
      const page = await invites
        .where("recipient", "==", recipient)
        .where("state", "==", "pending")
        .get();

      return reply({
        items: page.docs
          .filter(
            d => d.get("expires") > Date.now()
          )
          .map(d => ({
            id: d.id,
            issued: d.get("issued"),
            project: d.get("project"),
            sender: d.get("sender"),
            grants: d.get("grants"),
            expires: d.get("expires")
          }))
      });
    }

    /* ======================================
       ACCEPT OR DECLINE AN INVITATION
       ====================================== */

    if (
      action === "accept" ||
      action === "decline"
    ) {
      if (
        typeof id !== "string" ||
        !/^[a-f0-9]{64}$/.test(id)
      ) {
        throw new AccessDenied();
      }

      const account = await auth.getUser(uid);

      if (
        account.disabled ||
        !account.emailVerified ||
        account.email?.trim().toLowerCase() !==
          mailbox
      ) {
        throw new AccessDenied();
      }

      await db.runTransaction(async tx => {
        const ref = invites.doc(id);

        const d = (
          await tx.get(ref)
        ).data();

        if (
          !d ||
          d.issued !== expected ||
          d.recipient !== recipient ||
          d.state !== "pending" ||
          d.owner === uid ||
          !Number.isSafeInteger(d.expires) ||
          d.expires <= Date.now() ||
          !safeId(d.owner) ||
          !safeId(d.project)
        ) {
          throw new AccessDenied();
        }

        if (action === "decline") {
          tx.update(ref, {
            state: "declined",
            updatedAt: now
          });

          return;
        }

        /* VERIFY EMPLOYER AUTHORITY */

        const {
          root,
          approved
        } = await productionAccess(
          db,
          tx,
          d.owner,
          d.owner,
          d.project,
          "manage",
          "auth"
        );

        await checkAccount(
          db,
          tx,
          uid
        );

        const member = root
          .collection("members")
          .doc(uid);

        if (
          (await tx.get(member)).exists ||
          !validGrants(d.grants, approved) ||
          !d.grants.length
        ) {
          throw new Blocked(
            "Membership exists or permissions changed.",
            409
          );
        }

        /* CREATE EMPLOYEE MEMBERSHIP */

        tx.create(member, {
          owner: d.owner,
          project: d.project,
          subject: uid,
          email: mailbox,
          role: "staff",
          active: true,
          version: 1,
          grants: d.grants,
          createdAt: now,
          updatedAt: now
        });

        tx.update(ref, {
          state: "accepted",
          subject: uid,
          updatedAt: now
        });

        tx.create(
          root.collection("auditEvents").doc(),
          {
            actor: uid,
            action: "staff_accepted",
            target: "members/" + uid,
            createdAt: now
          }
        );
      });

      return reply({
        message:
          action === "accept"
            ? "Invitation accepted."
            : "Invitation declined."
      });
    }

    /* ======================================
       VERIFY CUSTOMER PROJECT
       ====================================== */

    if (!safeId(project)) {
      throw new Blocked(
        "Select a project."
      );
    }

    const manage = () =>
      db.runTransaction(tx =>
        productionAccess(
          db,
          tx,
          uid,
          uid,
          project,
          "manage",
          "auth"
        )
      );

    /* ======================================
       RETRIEVE EMPLOYEES AND INVITATIONS
       ====================================== */

    if (action === "list") {
      const result =
        await db.runTransaction(async tx => {
          const {
            root,
            approved
          } = await productionAccess(
            db,
            tx,
            uid,
            uid,
            project,
            "manage",
            "auth"
          );

          const staff = await tx.get(
            root
              .collection("members")
              .where("role", "==", "staff")
          );

          const pending = await tx.get(
            invites
              .where("owner", "==", uid)
              .where("project", "==", project)
              .where("state", "==", "pending")
          );

          return {
            approved,

            staff: staff.docs.map(d => ({
              subject: d.id,

              email:
                d.get("email") || d.id,

              grants:
                d.get("grants") ?? [],

              active:
                d.get("active") === true,

              version:
                d.get("version")
            })),

            pending: pending.docs
              .filter(
                d =>
                  d.get("expires") > Date.now()
              )
              .map(d => ({
                id: d.id,
                issued: d.get("issued"),
                email: d.get("email"),
                expires: d.get("expires")
              }))
          };
        });

      return reply(result);
    }

    /* ======================================
       CANCEL AN OUTSTANDING INVITATION
       ====================================== */

    if (action === "cancel") {
      if (
        typeof id !== "string" ||
        !/^[a-f0-9]{64}$/.test(id)
      ) {
        throw new AccessDenied();
      }

      await db.runTransaction(async tx => {
        const { root } =
          await productionAccess(
            db,
            tx,
            uid,
            uid,
            project,
            "manage",
            "auth"
          );

        const ref = invites.doc(id);

        const d = (
          await tx.get(ref)
        ).data();

        if (
          !d ||
          d.issued !== expected ||
          d.owner !== uid ||
          d.project !== project ||
          d.state !== "pending"
        ) {
          throw new AccessDenied();
        }

        tx.update(ref, {
          state: "cancelled",
          updatedAt: now
        });

        tx.create(
          root.collection("auditEvents").doc(),
          {
            actor: uid,
            action: "staff_invite_cancelled",
            target: "invites/" + id,
            createdAt: now
          }
        );
      });

      return reply({
        message: "Invitation cancelled."
      });
    }

    /* ======================================
       CREATE NEW EMPLOYEE INVITATION
       ====================================== */

    if (action === "invite") {
      const to =
        typeof email === "string"
          ? email.trim().toLowerCase()
          : "";

      if (
        to.length > 254 ||

        !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(
          to
        ) ||

        to === mailbox
      ) {
        throw new Blocked(
          "Enter a different valid email address."
        );
      }

      const {
        RESEND_API_KEY,
        RESEND_FROM,
        STAFF_MAIL_ENABLED
      } = process.env;

      const send =
        STAFF_MAIL_ENABLED === "true" &&
        !!RESEND_API_KEY &&
        !!RESEND_FROM;

      const ref = invites.doc(
        fingerprint(
          JSON.stringify([
            uid,
            project,
            to
          ])
        )
      );

      const issued = Date.now();

      await db.runTransaction(async tx => {
        const {
          root,
          approved
        } = await productionAccess(
          db,
          tx,
          uid,
          uid,
          project,
          "manage",
          "auth"
        );

        /* VERIFY REQUESTED PERMISSIONS */

        if (
          !validGrants(grants, approved) ||
          !grants.length
        ) {
          throw new Blocked(
            "Check permissions."
          );
        }

        /* PREVENT INVITATION ABUSE */

        const rate = db.doc(
          "coreStaffInviteLimits/" + uid
        );

        const [
          old,
          limits
        ] = await tx.getAll(
          ref,
          rate
        );

        if (
          old.get("state") === "pending" &&
          old.get("expires") > issued
        ) {
          throw new Blocked(
            "An invitation is already pending.",
            409
          );
        }

        const sameDay =
          limits.get("day") ===
          Math.floor(issued / 86400000);

        const count = sameDay
          ? limits.get("count")
          : 0;

        if (
          count >= 30 ||

          limits.get("last") >
            issued - 10000
        ) {
          throw new Blocked(
            "Invitation limit reached. Try later.",
            429
          );
        }

        tx.set(rate, {
          day: Math.floor(
            issued / 86400000
          ),

          count: count + 1,

          last: issued
        });

        /* SAVE SEVEN-DAY INVITATION */

        tx.set(ref, {
          issued,

          owner: uid,

          project,

          email: to,

          recipient:
            fingerprint(to),

          sender: mailbox,

          grants,

          state: "pending",

          expires:
            issued + 7 * 86400000,

          createdAt: now
        });

        tx.create(
          root.collection("auditEvents").doc(),
          {
            actor: uid,
            action: "staff_invited",
            target: "invites/" + ref.id,
            createdAt: now
          }
        );
      });

      /* ====================================
         SEND INVITATION THROUGH RESEND
         ==================================== */

      if (send) {
        try {
          const result =
            await new Resend(
              RESEND_API_KEY
            ).emails.send(
              {
                from: RESEND_FROM,

                to,

                subject:
                  "StockAI-Pro staff invitation",

                text:
                  "You have a staff invitation. " +
                  "Sign in or register with this email address, " +
                  "verify it and open Staff access within seven days.\n" +
                  "https://www.stockai-pro.co.za/customer-portal/staff"
              },

              {
                idempotencyKey:
                  "staff-" +
                  ref.id +
                  "-" +
                  issued
              }
            );

          if (result.data?.id) {
            return reply({
              message:
                "Invitation saved. Email accepted by Resend."
            });
          }
        } catch {
          // The invitation remains available
          // inside the authenticated portal.
        }
      }

      return reply({
        message:
          "Invitation saved in the portal. Email delivery was not confirmed."
      });
    }

    /* ======================================
       MANAGE EXISTING EMPLOYEE PERMISSIONS
       ====================================== */

    if (
      !safeId(subject) ||

      subject === uid ||

      ![
        "status",
        "grant",
        "suspend"
      ].includes(action)
    ) {
      throw new Blocked(
        "Invalid staff request."
      );
    }

    if (action === "grant") {
      await manage();

      const account = await auth
        .getUser(subject)
        .catch(() => null);

      if (
        !account ||
        account.disabled ||
        !account.emailVerified
      ) {
        throw new AccessDenied();
      }
    }

    const result =
      await db.runTransaction(async tx => {
        const {
          root,
          approved
        } = await productionAccess(
          db,
          tx,
          uid,
          uid,
          project,
          "manage",
          "auth"
        );

        const ref = root
          .collection("members")
          .doc(subject);

        const row = await tx.get(ref);

        /* REQUIRE EXISTING MEMBERSHIP */

        if (!row.exists) {
          throw new Blocked(
            "An accepted invitation is required.",
            409
          );
        }

        const current =
          row.get("version");

        if (
          row.get("owner") !== uid ||

          row.get("project") !== project ||

          row.get("subject") !== subject ||

          row.get("role") !== "staff" ||

          !Number.isSafeInteger(current) ||

          current < 1
        ) {
          throw new AccessDenied();
        }

        if (action === "status") {
          return {
            state: "status",

            version: current,

            approved,

            active:
              row.get("active") === true,

            grants:
              row.get("grants") ?? []
          };
        }

        /* PREVENT CONFLICTING UPDATES */

        if (
          version !== current ||

          current >= Number.MAX_SAFE_INTEGER
        ) {
          throw new Blocked(
            "Staff record changed. Refresh and retry.",
            409
          );
        }

        const active =
          action === "grant";

        if (active) {
          if (
            !validGrants(grants, approved) ||
            !grants.length
          ) {
            throw new Blocked(
              "Check permissions."
            );
          }

          await checkAccount(
            db,
            tx,
            subject
          );
        }

        /* APPLY UPDATED PERMISSIONS */

        tx.update(ref, {
          active,

          grants:
            active ? grants : [],

          version:
            current + 1,

          updatedAt: now
        });

        /* RECORD SECURITY AUDIT EVENT */

        tx.create(
          root.collection("auditEvents").doc(),
          {
            actor: uid,

            action:
              active
                ? "staff_granted"
                : "staff_suspended",

            target:
              "members/" + subject,

            createdAt: now
          }
        );

        return {
          state:
            active
              ? "granted"
              : "suspended",

          version:
            current + 1,

          message:
            "Staff access updated."
        };
      });

    return reply(result);

  } catch (error) {
    if (error instanceof Blocked) {
      return reply(
        {
          message: error.message
        },
        error.status
      );
    }

    if (error instanceof AccessDenied) {
      return reply(
        {
          message:
            "Access unavailable for this account or project."
        },
        403
      );
    }

    return reply(
      {
        message:
          "Staff service unavailable."
      },
      503
    );
  }
}
