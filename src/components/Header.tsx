"use client";

import Link from "next/link";

import {
  usePathname
} from "next/navigation";

import {
  useEffect,
  useRef,
  useState
} from "react";

import {
  LanguageSelector,
  useLanguage
} from "../i18n/Language";

export default function Header() {
  const path = usePathname();

  const { t } = useLanguage();

  const [menu, setMenu] =
    useState(false);

  const [engines, setEngines] =
    useState(false);

  const bar =
    useRef<HTMLElement>(null);

  const trigger =
    useRef<HTMLButtonElement>(null);

  const engineButton =
    useRef<HTMLButtonElement>(null);

  function close() {
    setMenu(false);
    setEngines(false);
  }

  useEffect(() => {
    close();

    function outside(
      event: PointerEvent
    ) {
      if (
        !bar.current?.contains(
          event.target as Node
        )
      ) {
        close();
      }
    }

    document.addEventListener(
      "pointerdown",
      outside
    );

    return () => {
      document.removeEventListener(
        "pointerdown",
        outside
      );
    };
  }, [path]);

  function item(
    href: string,
    label: string
  ) {
    return (
      <Link
        href={href}
        onClick={close}
        aria-current={
          path === href
            ? "page"
            : undefined
        }
        className="
          block
          rounded-lg
          px-2
          py-2
          text-slate-200
          hover:bg-white/10
          hover:text-cyan-200
          aria-[current=page]:text-cyan-300
        "
      >
        {label}
      </Link>
    );
  }

  return (
    <header
      ref={bar}
      onBlur={(event) => {
        if (
          !event.currentTarget.contains(
            event.relatedTarget
          )
        ) {
          close();
        }
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") {
          return;
        }

        if (engines) {
          setEngines(false);

          engineButton.current?.focus();
        } else if (menu) {
          close();

          trigger.current?.focus();
        }
      }}
      className="
        sticky
        top-0
        z-50
        border-b
        border-white/10
        bg-[#050510]/95
        backdrop-blur-xl
      "
    >
      <div
        className="
          mx-auto
          flex
          min-h-16
          max-w-[1800px]
          items-center
          gap-2
          px-3
          py-2
          sm:px-6
        "
      >
        {/* COMPANY LOGO */}

        <Link
          href="/"
          onClick={close}
          className="
            mr-auto
            shrink-0
            text-lg
            font-black
          "
        >
          StockAI
          <span className="text-violet-300">
            -Pro
          </span>
        </Link>

        {/* LANGUAGE SELECTOR */}

        <div
          className="
            max-w-[28vw]
            text-sm
            2xl:order-last
            [&_select]:w-full
          "
        >
          <LanguageSelector />
        </div>

        {/* MOBILE MENU BUTTON */}

        <button
          type="button"
          ref={trigger}
          aria-controls="site-nav"
          aria-expanded={menu}
          aria-label="Navigation"
          className="
            rounded-lg
            border
            border-white/20
            px-3
            py-2
            2xl:hidden
          "
          onClick={() => {
            setMenu(!menu);
            setEngines(false);
          }}
        >
          {menu ? "✕" : "☰"}
        </button>

        {/* MAIN NAVIGATION */}

        <nav
          id="site-nav"
          aria-label="StockAI-Pro"
          className={
            (menu ? "flex" : "hidden") +
            " absolute inset-x-0 top-full max-h-[75dvh] flex-col overflow-y-auto bg-[#080b20] p-4 text-sm shadow-xl 2xl:static 2xl:flex 2xl:max-h-none 2xl:flex-row 2xl:flex-wrap 2xl:items-center 2xl:justify-center 2xl:overflow-visible 2xl:bg-transparent 2xl:p-0 2xl:shadow-none"
          }
        >
          {item(
            "/",
            t("home")
          )}

          {item(
            "/stockai-core",
            "StockAI CORE"
          )}

          {/* DEVELOPMENT ENGINES */}

          <div className="relative">
            <button
              type="button"
              ref={engineButton}
              aria-controls="engine-links"
              aria-expanded={engines}
              onClick={() => {
                setEngines(!engines);
              }}
              className="
                w-full
                rounded-lg
                px-2
                py-2
                text-left
                font-semibold
                text-cyan-200
                hover:bg-white/10
              "
            >
              {t("engines")}{" "}
              {engines ? "▴" : "▾"}
            </button>

            <div
              id="engine-links"
              hidden={!engines}
              className="
                rounded-xl
                border
                border-white/15
                bg-slate-950
                p-2
                shadow-2xl
                2xl:absolute
                2xl:left-0
                2xl:top-full
                2xl:w-64
              "
            >
              {item(
                "/engines/website",
                t("website")
              )}

              {item(
                "/engines/apps",
                t("apps")
              )}

              {item(
                "/engines/software",
                t("software")
              )}

              {item(
                "/engines/complete-business",
                t("business")
              )}
            </div>
          </div>

          {/* EXISTING SOFTWARE */}

          {item(
            "/solutions",
            t("solutions")
          )}

          {/* INDUSTRIES */}

          {item(
            "/industries",
            t("industries")
          )}

          {/* PRICING */}

          {item(
            "/pricing",
            t("pricing")
          )}

          {/* PARTNERS */}

          {item(
            "/partners",
            t("partners")
          )}

          {/* ABOUT */}

          {item(
            "/about",
            t("about")
          )}

          {/* CONTACT */}

          {item(
            "/contact",
            t("contact")
          )}

          {/* ACCOUNT ACCESS */}

          {item(
            "/signin",
            t("signIn")
          )}

          {/* GET STARTED */}

          <Link
            href="/get-started"
            onClick={close}
            className="
              rounded-xl
              bg-gradient-to-r
              from-blue-700
              to-violet-700
              px-4
              py-2
              text-center
              font-bold
              text-white
            "
          >
            {t("getStarted")} →
          </Link>
        </nav>
      </div>
    </header>
  );
}
