"use client";

import {
  useState,
  useEffect
} from "react";

import {
  clientAuth
} from "@/lib/clientAuth";

import {
  onAuthStateChanged,
  type User
} from "firebase/auth";

import {
  type Settings,
  empty
} from "@/lib/fulfilment";

export default function Fulfilment() {
  const [user, set] =
    useState<User | null>(null);

  useEffect(() => {
    const auth = clientAuth();

    if (auth) {
      return onAuthStateChanged(
        auth,
        set
      );
    }
  }, []);

  return user
    ? (
        <Panel
          user={user}
          key={user.uid}
        />
      )
    : null;
}

function Panel({
  user
}: {
  user: User;
}) {
  const [sites, list] = useState<
    {
      title: string;
      id: string;
    }[]
  >([]);

  const [project, select] =
    useState("");

  const [version, setVersion] =
    useState<string>();

  const [s, set] =
    useState<Settings>(empty);

  const [busy, lock] =
    useState(false);

  const [message, say] =
    useState("");

  async function run(
    action: string
  ) {
    lock(true);

    say("");

    try {
      const token =
        await user.getIdToken();

      const res = await fetch(
        "/api/portal" +
        (
          action === "list"
            ? ""
            : "/fulfilment"
        ),

        {
          method:
            action === "list"
              ? "GET"
              : "POST",

          headers: {
            Authorization:
              "Bearer " + token,

            "Content-Type":
              "application/json"
          },

          body:
            action === "list"
              ? undefined
              : JSON.stringify({
                  project,

                  action,

                  version,

                  settings:
                    s
                })
        }
      );

      const data = await res.json();

      if (!res.ok) {
        throw Error(
          data.message ||
          "Unable to load settings."
        );
      }

      if (action === "list") {
        list(
          data.projects.filter(
            (p: {
              test: boolean;
            }) => !p.test
          )
        );

        return;
      }

      set(data.settings);

      setVersion(data.version);

      say(
        action === "save"
          ? "Saved for new orders."
          : ""
      );
    } catch (e) {
      say(String(e));
    } finally {
      lock(false);
    }
  }

  useEffect(() => {
    void run("list");
  }, []);

  if (!sites.length) {
    return null;
  }

  return (
    <details className="rounded-xl border border-slate-700 bg-slate-950 p-4 text-white">
      <summary>
        Shop collection and courier delivery
      </summary>

      <fieldset
        disabled={busy}
        className="space-y-3 [&_input]:bg-slate-800 [&_input]:p-2 [&_button]:text-cyan-200 [&_button]:p-2"
      >
        <select
          aria-label="Website"
          className="bg-slate-800"
          value={project}
          onChange={(e) => {
            select(e.target.value);

            setVersion(undefined);

            say("");
          }}
        >
          <option value="">
            Select website
          </option>

          {sites.map((p) => (
            <option
              value={p.id}
              key={p.id}
            >
              {p.title}
            </option>
          ))}
        </select>

        <button
          disabled={!project}
          onClick={() => run("read")}
        >
          Load shop settings
        </button>

        {version !== undefined && (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();

              void run("save");
            }}
          >
            <label>
              <input
                type="checkbox"
                checked={s.enabled}
                onChange={(e) =>
                  set({
                    ...s,

                    enabled:
                      e.target.checked
                  })
                }
              />{" "}

              Offer delivery alongside
              free collection
            </label>

            <div>
              <label>
                Collection address and contact{" "}

                <input
                  value={s.pickup}
                  required={s.enabled}
                  onChange={(e) =>
                    set({
                      ...s,

                      pickup:
                        e.target.value
                    })
                  }
                />
              </label>

              <label>
                Courier email{" "}

                <input
                  type="email"
                  value={s.courier}
                  required={s.enabled}
                  onChange={(e) =>
                    set({
                      ...s,

                      courier:
                        e.target.value
                    })
                  }
                />
              </label>
            </div>

            <p>
              Flat delivery rates per order.
              Shoppers select a service.
            </p>

            {s.rates.map((r, i) => (
              <div key={i}>
                <label>
                  Service{" "}

                  <input
                    required
                    value={r.label}
                    onChange={(e) =>
                      set({
                        ...s,

                        rates:
                          s.rates.map(
                            (x, j) =>
                              j === i
                                ? {
                                    ...x,

                                    label:
                                      e.target.value
                                  }
                                : x
                          )
                      })
                    }
                  />
                </label>

                <label>
                  R{" "}

                  <input
                    type="number"
                    required
                    min="0"
                    step="0.01"
                    defaultValue={
                      r.minor / 100
                    }
                    key={
                      version +
                      "-" +
                      s.rates.length +
                      "-" +
                      i
                    }
                    onChange={(e) =>
                      set({
                        ...s,

                        rates:
                          s.rates.map(
                            (x, j) =>
                              j === i
                                ? {
                                    ...x,

                                    minor:
                                      Math.round(
                                        Number(
                                          e.target.value
                                        ) * 100
                                      )
                                  }
                                : x
                          )
                      })
                    }
                  />
                </label>

                <button
                  type="button"
                  onClick={() =>
                    set({
                      ...s,

                      rates:
                        s.rates.filter(
                          (_, j) => j !== i
                        )
                    })
                  }
                >
                  Remove rate
                </button>
              </div>
            ))}

            <button
              type="button"
              onClick={() =>
                set({
                  ...s,

                  rates: [
                    ...s.rates,

                    {
                      label: "",
                      minor: 0
                    }
                  ]
                })
              }
            >
              Add rate
            </button>

            <p>
              One parcel per unit. Enter packed
              dimensions in cm and weight in
              grams. Products without measurements
              are collection only.
            </p>

            {s.parcels.map((p, i) => (
              <div key={i}>
                {(
                  [
                    "sku",
                    "length",
                    "width",
                    "height",
                    "grams"
                  ] as const
                ).map(
                  (k) => (
                    <label key={k}>
                      {k}{" "}

                      <input
                        className="w-28"
                        required
                        type={
                          k === "sku"
                            ? "text"
                            : "number"
                        }
                        min={1}
                        value={p[k] || ""}
                        onChange={(e) =>
                          set({
                            ...s,

                            parcels:
                              s.parcels.map(
                                (x, j) =>
                                  j === i
                                    ? {
                                        ...x,

                                        [k]:
                                          k === "sku"
                                            ? e.target.value
                                            : Number(
                                                e.target.value
                                              )
                                      }
                                    : x
                              )
                          })
                        }
                      />
                    </label>
                  )
                )}
                
                <button
                  type="button"
                  onClick={() =>
                    set({
                      ...s,

                      parcels:
                        s.parcels.filter(
                          (_, j) => j !== i
                        )
                    })
                  }
                >
                  Remove parcel
                </button>
              </div>
            ))}

            <button
              type="button"
              onClick={() =>
                set({
                  ...s,

                  parcels: [
                    ...s.parcels,

                    {
                      sku: "",

                      grams: 0,

                      length: 0,

                      width: 0,

                      height: 0
                    }
                  ]
                })
              }
            >
              Add parcel
            </button>

            <button>
              Save settings
            </button>
          </form>
        )}
      </fieldset>

      <p role="status">
        {message}
      </p>
    </details>
  );
}
