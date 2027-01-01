"use client";

import {
  useEffect,
  useRef,
  useState
} from "react";

import {
  usePathname,
  useRouter
} from "next/navigation";

import {
  useLanguage
} from "../i18n/Language";

import VoiceSites from "./VoiceSites";

import {
  voiceCapability,
  spokenActions,
  voiceCommand,
  destinations,
  type Destination
} from "../lib/voiceCommands";

import {
  voicePath
} from "../lib/voiceActions";

import {
  useVoiceInput
} from "./CoreVoice";

export default function UniversalVoiceController() {
  const path = usePathname();

  if (
    !path ||
    /^\/(admin|admin-portal|rep-portal|partner-portal|partner-dashboard|website-payment|activate|shop|book|r|demo)(\/|$)/.test(
      path
    )
  ) {
    return null;
  }

  return <Panel key={path} />;
}

function Panel() {
  const router = useRouter();

  const { lang } = useLanguage();

  const [open, setOpen] =
    useState(false);

  const [text, setText] =
    useState("");

  const [target, setTarget] =
    useState<Destination | null>(null);

  const [action, setAction] =
    useState<
      ReturnType<typeof voiceCapability>
    >(null);

  const [busy, setBusy] =
    useState(false);

  const epoch = useRef(0);

  const v = useVoiceInput(parse);

  const t = v.t;

  useEffect(
    () => () => {
      epoch.current++;
    },
    []
  );

  function close() {
    epoch.current++;

    setAction(null);

    v.stop("");

    setBusy(false);
    setTarget(null);
    setText("");
    setOpen(false);
  }

  function parse(value: string) {
    const id = voiceCommand(
      value,
      lang
    );

    if (id === "cancel") {
      return close();
    }

    const cap = voiceCapability(value);

    setAction(cap);

    v.stop(
      id || cap
        ? ""
        : "Choose a command below."
    );

    setTarget(id);

    setText(id ? value : "");
  }

  async function go(id: Destination) {
    const ticket = ++epoch.current;

    setBusy(true);

    try {
      let path = voicePath(id);

      if (!path) {
        const { clientAuth } =
          await import("../lib/clientAuth");

        const auth = clientAuth();

        await auth?.authStateReady();

        const user = auth?.currentUser;

        if (!user) throw Error();

        const token =
          await user.getIdToken();

        if (ticket !== epoch.current) {
          return;
        }

        const res = await fetch(
          "/api/portal/voice-command",
          {
            method: "POST",

            cache: "no-store",

            headers: {
              Authorization:
                "Bearer " + token,

              "Content-Type":
                "application/json"
            },

            body: JSON.stringify({ id })
          }
        );

        if (
          !res.ok ||
          auth?.currentUser?.uid !== user.uid
        ) {
          throw Error();
        }

        path = (await res.json()).path;
      }

      if (
        !path ||
        path !== voicePath(id, true)
      ) {
        throw Error();
      }

      if (ticket === epoch.current) {
        close();

        router.push(path);
      }
    } catch {
      if (ticket === epoch.current) {
        setBusy(false);

        v.say(
          "Check your customer sign-in and connection, then try again."
        );
      }
    }
  }

  const button =
    "rounded-lg border border-cyan-800 px-3 py-2 text-cyan-100 hover:bg-cyan-900";

  return (
    <aside
      aria-label="CORE navigation"
      className="fixed bottom-4 right-4 z-50 text-sm text-white"
    >
      {!open ? (
        <button
          className={
            button +
            " bg-slate-950 shadow-xl"
          }
          type="button"
          onClick={() => setOpen(true)}
        >
          CORE · {t.voice}
        </button>
      ) : (
        <section
          onKeyDown={e => {
            if (e.key === "Escape") {
              close();
            }
          }}
          className="max-h-[75dvh] w-[min(22rem,90vw)] space-y-3 overflow-auto rounded-2xl border border-cyan-800 bg-slate-950 p-4 shadow-xl"
        >
          <div className="flex items-center justify-between">
            <strong>
              CORE · {t.locale}
            </strong>

            <button
              type="button"
              className={button}
              onClick={close}
            >
              {t.cancel}
            </button>
          </div>

          {action ? (
            <VoiceSites
              id={action}
              back={() => setAction(null)}
            />
          ) : (
            <>
              <p>
                Choose or type a command.
                Browser speech may use an
                external service. Avoid
                private details.
              </p>

              {target ? (
                <button
                  className={button}
                  type="button"
                  disabled={busy}
                  onClick={() => go(target)}
                >
                  {busy
                    ? "…"
                    : t.open +
                      " · " +
                      t.labels[target]}
                </button>
              ) : (
                <>
                  <form
                    className="flex gap-2"
                    onSubmit={e => {
                      e.preventDefault();

                      parse(text);
                    }}
                  >
                    <input
                      aria-label="Command"
                      className="min-w-0 flex-1 rounded-lg bg-slate-800 p-2"
                      maxLength={120}
                      value={text}
                      placeholder={
                        t.labels.dashboard
                      }
                      onChange={e =>
                        setText(
                          e.target.value
                        )
                      }
                    />

                    <button
                      className={button}
                      type="submit"
                      aria-label="Check command"
                    >
                      →
                    </button>
                  </form>

                  {v.available && (
                    <button
                      className={button}
                      type="button"
                      onClick={() =>
                        v.active
                          ? v.stop()
                          : v.listen()
                      }
                    >
                      {v.active
                        ? t.stop
                        : t.listen}
                    </button>
                  )}

                  <div className="flex flex-wrap gap-2">
                    {destinations.map(id => (
                      <button
                        key={id}
                        className={button}
                        type="button"
                        onClick={() => {
                          v.stop("");

                          setTarget(id);
                        }}
                      >
                        {t.labels[id]}
                      </button>
                    ))}
                  </div>

                  <p>
                    Website controls · English
                  </p>

                  <div className="flex flex-wrap gap-2">
                    {Object.keys(
                      spokenActions
                    ).map(name => (
                      <button
                        key={name}
                        className={button}
                        type="button"
                        onClick={() =>
                          parse(name)
                        }
                      >
                        {name}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </>
          )}

          <p role="status">
            {v.status}
          </p>
        </section>
      )}
    </aside>
  );
}
