"use client";

import {
  useEffect,
  useState
} from "react";

import {
  usePathname
} from "next/navigation";

type InstallEvent = Event & {
  prompt(): Promise<void>;

  userChoice: Promise<{
    outcome: "accepted" | "dismissed";
  }>;
};

export default function InstallDashboard() {
  const path = usePathname();

  const [offer, setOffer] =
    useState<InstallEvent | null>(null);

  const [installed, setInstalled] =
    useState(false);

  const [help, setHelp] =
    useState(false);

  const [busy, setBusy] =
    useState(false);

  useEffect(() => {
    const media = window.matchMedia(
      "(display-mode: standalone)"
    );

    const ios = navigator as Navigator & {
      standalone?: boolean;
    };

    function done() {
      setInstalled(true);
      setOffer(null);
    }

    function capture(event: Event) {
      if (!("prompt" in event)) {
        return;
      }

      event.preventDefault();

      setOffer(
        event as InstallEvent
      );
    }

    if (
      media.matches ||
      ios.standalone
    ) {
      done();
    }

    window.addEventListener(
      "beforeinstallprompt",
      capture
    );

    window.addEventListener(
      "appinstalled",
      done
    );

    return () => {
      window.removeEventListener(
        "beforeinstallprompt",
        capture
      );

      window.removeEventListener(
        "appinstalled",
        done
      );
    };
  }, []);

  async function install() {
    if (!offer) {
      setHelp(!help);

      return;
    }

    setBusy(true);

    setOffer(null);

    try {
      await offer.prompt();

      const choice =
        await offer.userChoice;

      setHelp(
        choice.outcome === "dismissed"
      );
    } catch {
      setHelp(true);
    } finally {
      setBusy(false);
    }
  }

  if (
    installed ||
    path !== "/customer-portal"
  ) {
    return null;
  }

  return (
    <section
      className="
        mx-auto
        max-w-6xl
        px-6
        py-4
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
          text-white
        "
      >
        <div
          className="
            flex
            flex-wrap
            items-center
            justify-between
            gap-4
          "
        >
          <div>
            <h2
              className="
                text-lg
                font-semibold
              "
            >
              Your dashboard on this device
            </h2>

            <p
              className="
                text-sm
                text-slate-300
              "
            >
              Open your portal from your
              desktop or home screen.
              Internet required.
            </p>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={install}
            className="
              rounded-xl
              bg-cyan-300
              px-5
              py-3
              font-semibold
              text-slate-950
              disabled:opacity-60
            "
          >
            {busy
              ? "Opening…"
              : help && !offer
                ? "Hide instructions"
                : "Install dashboard"}
          </button>
        </div>

        {help && (
          <ul
            className="
              mt-4
              list-disc
              space-y-2
              pl-5
              text-sm
              text-cyan-100
            "
          >
            <li>
              iPhone or iPad — Open this page
              in Safari, tap Share and choose
              Add to Home Screen. Enable Open
              as Web App if shown, then tap Add.
            </li>

            <li>
              Android — Open the Chrome menu
              and choose Add to Home screen
              or Install app.
            </li>

            <li>
              Computer — Look for the install
              icon in Chrome or Edge’s address
              bar, or check the browser menu
              for an install option.
            </li>

            <li>
              If installation is unavailable,
              bookmark this dashboard for
              quick access.
            </li>
          </ul>
        )}
      </div>
    </section>
  );
}
