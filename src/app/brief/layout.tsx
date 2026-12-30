"use client";

import {
  useEffect,
  useState
} from "react";

import {
  onAuthStateChanged,
  type User
} from "firebase/auth";

import {
  clientAuth
} from "@/lib/clientAuth";

import {
  featurePlan
} from "@/lib/featurePlan";

import WebsiteBilling from "../customer-portal/WebsiteBilling";

/* ==========================================
   STOCKAI-PRO
   WEBSITE FEATURE AND INTEGRATION REVIEW
   ========================================== */

function Features({
  user
}: {
  user: User;
}) {
  const [
    plan,
    setPlan
  ] = useState<
    ReturnType<typeof featurePlan>
  >();

  const [busy, lock] =
    useState(false);

  const [notice, say] =
    useState("");

  /* ========================================
     LOAD LATEST SAVED CUSTOMER BRIEF
     ======================================== */

  async function load() {
    if (busy) {
      return;
    }

    lock(true);

    setPlan(undefined);

    say("");

    try {
      const token =
        await user.getIdToken();

      async function read(
        version?: number
      ) {
        const res = await fetch(
          "/api/portal/brief" +

          (
            version
              ? "?version=" + version
              : ""
          ),

          {
            headers: {
              Authorization:
                "Bearer " + token
            },

            cache: "no-store"
          }
        );

        const data =
          await res.json();

        if (!res.ok) {
          throw Error(
            data.error ||
            "Could not read the brief."
          );
        }

        return data;
      }

      const {
        latest
      } = await read();

      if (!latest) {
        throw Error(
          "Save your first scope version above."
        );
      }

      const data =
        await read(latest);

      /* ====================================
         VERIFY CUSTOMER AND BRIEF VERSION
         ==================================== */

      if (
        data.latest !== latest ||

        data.record?.version !==
          latest ||

        data.record.owner !==
          user.uid
      ) {
        throw Error(
          "The saved version changed. Refresh this review."
        );
      }

      setPlan(
        featurePlan(
          data.record
        )
      );
    } catch (e) {
      say(
        e instanceof Error

          ? e.message

          : "Please retry."
      );
    } finally {
      lock(false);
    }
  }

  /* ========================================
     FEATURE REVIEW INTERFACE
     ======================================== */

  return (
    <section
      className="
        mx-auto
        mb-12
        max-w-3xl
        space-y-5
        rounded-xl
        border
        border-cyan-900
        bg-slate-950/90
        p-6
        text-white
      "
    >
      <h2
        className="
          text-2xl
          font-semibold
        "
      >
        Features and integrations
      </h2>

      <p>
        This review always uses the
        latest saved version, even when
        viewing an older brief above.
        Refresh after saving changes.
        Never enter credentials here.
      </p>

      <button
        disabled={busy}

        onClick={load}

        className="
          rounded
          bg-cyan-300
          px-4
          py-2
          text-black
        "
      >
        {plan
          ? "Refresh latest review"
          : "Review latest saved scope"}
      </button>

      <p role="status">
        {busy
          ? "Checking saved scope…"
          : notice}
      </p>

      {plan && (
        <>
          <h3
            className="
              text-xl
              text-cyan-200
            "
          >
            Version {plan.version}

            {" · "}

            {plan.items.length}

            {" "}

            possible features
          </h3>

          <p>
            These suggestions may miss
            requirements. All capabilities,
            provider access, setup costs
            and recurring fees need
            verification. No services
            have been ordered.
          </p>

          {/* IDENTIFIED WEBSITE FEATURES */}

          {plan.items.map(
            item => (
              <article
                key={item.id}

                className="
                  space-y-2
                  rounded-xl
                  bg-slate-900
                  p-4
                "
              >
                <h4
                  className="
                    font-semibold
                    text-cyan-200
                  "
                >
                  {item.title}

                  {" · "}

                  {item.kind}
                </h4>

                <p>
                  Suggested from{" "}

                  {item.reasons.join(", ")}
                </p>

                <p>
                  Setup · {item.setup}
                </p>

                <p>
                  Potential ongoing cost

                  {" · "}

                  {item.recurring}
                </p>

                {!!item.dependencies.length && (
                  <p>
                    Related requirements

                    {" · "}

                    {item.dependencies
                      .map(
                        id =>
                          plan.items.find(
                            x => x.id === id
                          )?.title
                      )
                      .join(", ")}
                  </p>
                )}
              </article>
            )
          )}

          {/* INTEGRATION REQUIREMENTS */}

          {!!plan.reviewLinks.length && (
            <div>
              <h3 className="font-semibold">
                Integration requests
                to verify
              </h3>

              {plan.reviewLinks.map(
                t => (
                  <p
                    key={t}
                    className="break-words"
                  >
                    {t}
                  </p>
                )
              )}
            </div>
          )}

          {/* OUTSTANDING CHECKS */}

          {!!plan.checks.length && (
            <div className="text-amber-200">
              <h3 className="font-semibold">
                Open checks
              </h3>

              {plan.checks.map(
                t => (
                  <p
                    key={t}
                    className="break-words"
                  >
                    {t}
                  </p>
                )
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}

/* ==========================================
   AUTHENTICATED WEBSITE BRIEF LAYOUT
   ========================================== */

export default function BriefLayout({
  children
}: {
  children: React.ReactNode;
}) {
  const [user, setUser] =
    useState<User | null>(null);

  useEffect(() => {
    const auth = clientAuth();

    if (auth) {
      return onAuthStateChanged(
        auth,
        setUser
      );
    }
  }, []);

  return (
    <>
      {/* EXISTING BRIEF AND QUOTATION */}

      {children}

      {/* CUSTOMER INVOICE INFORMATION */}

      <WebsiteBilling />

      {/* EXISTING FEATURE REVIEW */}

      {user && (
        <Features
          key={user.uid}
          user={user}
        />
      )}
    </>
  );
}
