"use client";

import {
  useEffect,
  useState,
  type FormEvent
} from "react";

import {
  onAuthStateChanged,
  type User
} from "firebase/auth";

import {
  usePathname
} from "next/navigation";

import {
  clientAuth
} from "@/lib/clientAuth";

/* ==========================================
   CUSTOMER BILLING PROFILE
   ========================================== */

type Profile = {
  version: string;
  billingName: string;
  billingAddress: string;
  vatRegistered: boolean | null;
  vatNumber: string;
};

const field = `
  mt-1
  block
  w-full
  rounded-xl
  border
  border-white/20
  bg-slate-900
  p-3
`;

/* ==========================================
   AUTHENTICATED BILLING COMPONENT
   ========================================== */

export default function WebsiteBilling() {
  const path = usePathname();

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

  if (
    !user?.emailVerified ||

    (
      path !== "/customer-portal" &&
      path !== "/brief"
    )
  ) {
    return null;
  }

  return (
    <Editor
      key={user.uid}
      user={user}
    />
  );
}

/* ==========================================
   CUSTOMER BILLING EDITOR
   ========================================== */

function Editor({
  user
}: {
  user: User;
}) {
  const [profile, setProfile] =
    useState<Profile | null>(null);

  const [busy, setBusy] =
    useState(false);

  const [notice, setNotice] =
    useState("");

  /* ========================================
     RETRIEVE OR SAVE BILLING INFORMATION
     ======================================== */

  async function request(
    save: boolean
  ) {
    if (busy) {
      return;
    }

    setBusy(true);

    setNotice("");

    try {
      const token =
        await user.getIdToken();

      if (
        clientAuth()?.currentUser?.uid !==
        user.uid
      ) {
        return;
      }

      const res = await fetch(
        "/api/portal/website-billing",

        {
          method: save
            ? "POST"
            : "GET",

          cache: "no-store",

          headers: {
            Authorization:
              "Bearer " + token,

            "Content-Type":
              "application/json"
          },

          body: save
            ? JSON.stringify(profile)
            : undefined
        }
      );

      const data = await res.json();

      if (!res.ok) {
        setNotice(
          data.error ||
          "Please try again."
        );

        return;
      }

      if (save) {
        setProfile(null);

        setNotice(
          "Billing details saved. Previously issued invoices stay unchanged."
        );
      } else {
        setProfile(data);
      }
    } catch {
      setNotice(
        "Could not confirm your billing details. Please reload them."
      );
    } finally {
      setBusy(false);
    }
  }

  function submit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    void request(true);
  }

  /* ========================================
     BILLING PROFILE INTERFACE
     ======================================== */

  return (
    <section
      className="
        mx-auto
        max-w-6xl
        px-6
        py-4
        text-white
        print:hidden
      "
    >
      <div
        className="
          rounded-2xl
          border
          border-cyan-300/20
          bg-slate-950/80
          p-5
        "
      >
        <h2
          className="
            text-lg
            font-semibold
          "
        >
          Website invoice details
        </h2>

        <p
          className="
            mt-1
            text-sm
            text-slate-300
          "
        >
          Check your billing address and
          South African VAT status before paying.
        </p>

        <button
          type="button"
          disabled={busy}
          onClick={() => request(false)}
          className="
            mt-3
            text-cyan-200
            underline
          "
        >
          {profile
            ? "Discard changes and reload"
            : "View or edit billing details"}
        </button>

        {profile && (
          <form onSubmit={submit}>
            <fieldset
              disabled={busy}
              className="
                mt-4
                max-w-xl
                space-y-4
              "
            >
              {/* INVOICE NAME */}

              <label className="block">
                Name or company on invoice

                <input
                  className={field}
                  required
                  maxLength={180}
                  value={profile.billingName}

                  onChange={e =>
                    setProfile({
                      ...profile,

                      billingName:
                        e.target.value
                    })
                  }
                />
              </label>

              {/* BILLING ADDRESS */}

              <label className="block">
                Billing address

                <textarea
                  className={field}
                  required
                  rows={3}
                  maxLength={320}
                  value={profile.billingAddress}

                  onChange={e =>
                    setProfile({
                      ...profile,

                      billingAddress:
                        e.target.value
                    })
                  }
                />
              </label>

              {/* VAT REGISTRATION STATUS */}

              <label className="block">
                Registered for South African VAT?

                <select
                  className={field}
                  required

                  value={String(
                    profile.vatRegistered ?? ""
                  )}

                  onChange={e =>
                    setProfile({
                      ...profile,

                      vatRegistered:
                        e.target.value === "true",

                      vatNumber: ""
                    })
                  }
                >
                  <option
                    value=""
                    disabled
                  >
                    Select your status
                  </option>

                  <option value="false">
                    No
                  </option>

                  <option value="true">
                    Yes
                  </option>
                </select>
              </label>

              {/* VAT NUMBER */}

              {profile.vatRegistered && (
                <label className="block">
                  South African VAT number

                  <input
                    className={field}
                    required
                    inputMode="numeric"
                    pattern="4[0-9]{9}"
                    maxLength={10}
                    value={profile.vatNumber}

                    onChange={e =>
                      setProfile({
                        ...profile,

                        vatNumber:
                          e.target.value
                      })
                    }
                  />
                </label>
              )}

              {/* SAVE BILLING PROFILE */}

              <button
                className="
                  rounded-xl
                  bg-cyan-300
                  px-5
                  py-3
                  font-semibold
                  text-slate-950
                "
              >
                Save billing details
              </button>
            </fieldset>
          </form>
        )}

        <p
          className="
            mt-2
            text-cyan-100
          "
          role="status"
        >
          {busy
            ? "Please wait…"
            : notice}
        </p>
      </div>
    </section>
  );
}
