"use client";

import {
  useState
} from "react";

import type {
  User
} from "firebase/auth";

import {
  type RegistrarConfig
} from "@/lib/domainQuote";

export default function ProviderControls({
  user
}: {
  user: User;
}) {
  const [config, set] =
    useState<RegistrarConfig>();

  const [message, say] =
    useState("");

  const [busy, lock] =
    useState(false);

  async function run(
    value?: RegistrarConfig
  ) {
    lock(true);

    try {
      const res = await fetch(
        "/api/admin/website-integrations?section=registrar",

        {
          method:
            value ? "POST" : "GET",

          headers: {
            Authorization:
              "Bearer " +
              (await user.getIdToken()),

            "Content-Type":
              "application/json",
          },

          body: value
            ? JSON.stringify(value)
            : undefined,

          cache: "no-store",
        }
      );

      const data = await res.json();

      if (!res.ok)
        throw Error(data.error);

      set(data.config);

      say(
        (value ? "Saved. " : "") +

        (
          data.config.enabled
            ? "Registration enabled."
            : "Registration disabled."
        ) +

        (
          data.configured
            ? ""
            : " Server credentials required."
        )
      );

    } catch (e) {
      say(String(e));

    } finally {
      lock(false);
    }
  }

  const [onboarding, update] =
    useState<boolean>();

  const [note, report] =
    useState("");

  async function merchants(
    enabled?: boolean
  ) {
    lock(true);

    try {
      const res = await fetch(
        "/api/admin/website-integrations?section=merchants",

        {
          method:
            enabled === undefined
              ? "GET"
              : "POST",

          headers: {
            Authorization:
              "Bearer " +
              await user.getIdToken(),

            "Content-Type":
              "application/json",
          },

          cache: "no-store",

          body:
            enabled === undefined
              ? undefined
              : JSON.stringify({
                  enabled
                }),
        }
      );

      const data = await res.json();

      if (!res.ok)
        throw Error(data.error);

      update(data.enabled);

      report(
        (
          data.enabled
            ? "Enabled"
            : "Paused"
        ) +

        (
          data.ready
            ? ""
            : " · Server configuration incomplete"
        )
      );

    } catch (e) {
      report(String(e));

    } finally {
      lock(false);
    }
  }

  return (
    <>
      <details
        className="
          rounded-xl
          border
          border-slate-700
          bg-slate-950
          p-4
        "
      >
        <summary>
          Merchant Paystack onboarding
        </summary>

        <p>
          Control setup invitations and new
          key submissions. Existing payment
          connections continue working.
        </p>

        <button
          disabled={busy}

          className="
            p-2
            text-cyan-200
          "

          onClick={() => merchants()}
        >
          Check status
        </button>

        {onboarding !== undefined && (
          <button
            disabled={busy}

            className="
              p-2
              text-cyan-200
            "

            onClick={() =>
              merchants(!onboarding)
            }
          >
            {onboarding
              ? "Pause"
              : "Enable"}{" "}

            onboarding
          </button>
        )}

        <p role="status">
          {note}
        </p>
      </details>

      <details
        className="
          rounded-xl
          border
          border-slate-700
          bg-slate-950
          p-4
        "
      >
        <summary>
          Domains.co.za reseller settings
        </summary>

        <fieldset
          disabled={busy}

          className="
            space-y-4
            [&_input]:bg-slate-800
            [&_input]:p-2
            [&_button]:text-cyan-200
            [&_button]:p-2
          "
        >
          <button
            onClick={() => run()}
          >
            Load current settings
          </button>

          <p role="status">
            {message}
          </p>

          {config && (
            <form
              key={config.version}

              className="space-y-3"

              onSubmit={(e) => {
                e.preventDefault();

                const f = new FormData(
                  e.currentTarget
                );

                const rates =
                  config.rates.map(
                    (_, i) => ({
                      suffix:
                        String(
                          f.get(
                            "suffix" + i
                          )
                        ),

                      cost:
                        Math.round(
                          Number(
                            f.get(
                              "cost" + i
                            )
                          ) * 100
                        ),

                      price:
                        Math.round(
                          Number(
                            f.get(
                              "price" + i
                            )
                          ) * 100
                        ),

                      renewal:
                        Math.round(
                          Number(
                            f.get(
                              "renewal" + i
                            )
                          ) * 100
                        ),
                    })
                  );

                const enabled =
                  f.has("enabled");

                if (
                  enabled &&

                  !confirm(
                    "Enable paid registrations with these nameservers and rates? Saving changes invalidates earlier unpaid registration quotes."
                  )
                ) {
                  return;
                }

                void run({
                  ...config,

                  rates,

                  enabled,

                  managed:
                    f.has("managed"),

                  ns1:
                    String(f.get("ns1")),

                  ns2:
                    String(f.get("ns2")),
                });
              }}
            >
              <p>
                Use nameservers for your
                configured DNS provider.
                The registrar login stays
                on the server. Enter rand
                amounts for one year.
              </p>

              <label className="block">
                <input
                  type="checkbox"

                  name="managed"

                  defaultChecked={
                    config.managed
                  }
                />{" "}

                Use Domains.co.za Premium DNS
                for automatic verification and
                website routing. Include any
                provider charges in the annual
                price. Leave unchecked for
                custom nameservers and manual
                DNS records.
              </label>

              {(
                [
                  "ns1",
                  "ns2"
                ] as const
              ).map((k) => (
                <label key={k}>
                  {k}{" "}

                  <input
                    name={k}

                    defaultValue={
                      config[k]
                    }
                  />
                </label>
              ))}

              {config.rates.map(
                (r, i) => (
                  <div key={i}>
                    {(
                      [
                        "suffix",
                        "cost",
                        "price",
                        "renewal"
                      ] as const
                    ).map((k) => (
                      <label key={k}>
                        {k}{" "}

                        <input
                          className="w-28"

                          required

                          name={k + i}

                          type={
                            k === "suffix"
                              ? "text"
                              : "number"
                          }

                          step="0.01"

                          min="0.01"

                          defaultValue={
                            k === "suffix"
                              ? r.suffix
                              : r[k] / 100
                          }
                        />
                      </label>
                    ))}
                  </div>
                )
              )}

              <button
                type="button"

                disabled={
                  config.rates.length >= 6
                }

                onClick={() =>
                  set({
                    ...config,

                    rates: [
                      ...config.rates,

                      {
                        suffix: "",
                        cost: 0,
                        price: 0,
                        renewal: 0,
                      },
                    ],
                  })
                }
              >
                Add suffix
              </button>

              <button
                type="button"

                onClick={() =>
                  set({
                    ...config,

                    rates:
                      config.rates.slice(
                        0,
                        -1
                      ),
                  })
                }
              >
                Remove last
              </button>

              <p>
                Supported suffixes include
                co.za, net.za, org.za, com,
                net and org.
              </p>

              <label>
                <input
                  type="checkbox"

                  name="enabled"

                  defaultChecked={
                    config.enabled
                  }
                />{" "}

                Activate new registrations
              </label>

              <button>
                Save registrar settings
              </button>
            </form>
          )}
        </fieldset>
      </details>
    </>
  );
}
