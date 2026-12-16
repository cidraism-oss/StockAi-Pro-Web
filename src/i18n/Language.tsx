"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode
} from "react";

import {
  codes,
  languages,
  languageOf,
  formats,
  translate,
  type Language,
  type Message
} from "./translations";

const storageKey = "stockai-lang";

type LanguageState = {
  lang: Language;
  setLanguage: (value: string) => void;
};

const Context = createContext<
  LanguageState | null
>(null);

export function LanguageProvider({
  children
}: {
  children: ReactNode;
}) {
  const [lang, setLang] =
    useState<Language>("en");

  useEffect(() => {
    function restore() {
      try {
        const saved =
          window.localStorage.getItem(
            storageKey
          );

        setLang(languageOf(saved));
      } catch {
        // Language selection still works in memory.
      }
    }

    function sync(event: StorageEvent) {
      if (
        event.key === storageKey ||
        event.key === null
      ) {
        restore();
      }
    }

    restore();

    window.addEventListener(
      "storage",
      sync
    );

    return () => {
      window.removeEventListener(
        "storage",
        sync
      );
    };
  }, []);

  useEffect(() => {
    document.documentElement.lang =
      languages[lang][1];
  }, [lang]);

  function setLanguage(value: string) {
    const next = languageOf(value);

    setLang(next);

    try {
      window.localStorage.setItem(
        storageKey,
        next
      );
    } catch {
      // Storage may be unavailable in private browsers.
    }
  }

  return (
    <Context.Provider
      value={{
        lang,
        setLanguage
      }}
    >
      {children}
    </Context.Provider>
  );
}

export function useLanguage() {
  const state = useContext(Context);

  if (!state) {
    throw new Error(
      "LanguageProvider is missing"
    );
  }

  return {
    ...state,

    locale: languages[state.lang][1],

    t: (key: Message) =>
      translate(state.lang, key),

    ...formats(state.lang)
  };
}

export function Text({
  id
}: {
  id: Message;
}) {
  const { t } = useLanguage();

  return <>{t(id)}</>;
}

export function LanguageSelector() {
  const {
    lang,
    setLanguage,
    t
  } = useLanguage();

  return (
    <select
      aria-label={t("language")}
      value={lang}
      onChange={event =>
        setLanguage(
          event.currentTarget.value
        )
      }
      className="
        max-w-32
        rounded-lg
        border
        border-white/20
        bg-slate-950
        px-2
        py-2
        text-sm
        text-white
        focus:ring-2
        focus:ring-cyan-300
      "
    >
      {codes.map(code => (
        <option
          key={code}
          value={code}
          lang={languages[code][1]}
        >
          {languages[code][0]}
        </option>
      ))}
    </select>
  );
}
