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
} from "./clientAuth";

export type Project = {
  id: string;
  title: string;
  test: boolean;
};

export const button =
  "rounded-lg bg-cyan-200 px-4 py-2 font-semibold text-slate-950 hover:bg-cyan-100 disabled:opacity-50";

export const input =
  "w-full rounded-lg border border-slate-600 bg-slate-800 p-3 text-white";

export function usePortalUser() {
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

  return user;
}

export async function portal(
  user: User,
  path = "",
  body?: object
) {
  const token = await user.getIdToken();

  const check = () => {
    if (
      clientAuth()?.currentUser?.uid !==
      user.uid
    ) {
      throw Error("Sign in again.");
    }
  };

  check();

  const url =
    path === "/payment"
      ? "/api/shop/payment"
      : "/api/portal" + path;

  const res = await fetch(url, {
    method: body ? "POST" : "GET",

    cache: "no-store",

    redirect: "error",

    headers: {
      Authorization: "Bearer " + token,

      "Content-Type": "application/json"
    },

    body:
      body
        ? JSON.stringify(body)
        : undefined
  });

  const data = await res.json();

  check();

  if (!res.ok) {
    throw Error(
      data.message ||
      "Request failed."
    );
  }

  return data;
}

export function useProjects(
  user: User
) {
  const [projects, list] =
    useState<Project[]>([]);

  const [error, fail] =
    useState("");

  useEffect(() => {
    let active = true;

    portal(user)
      .then(d => {
        if (active) {
          list(
            d.projects.filter(
              (p: Project) => !p.test
            )
          );
        }
      })
      .catch(e => {
        if (active) {
          fail(e.message);
        }
      });

    return () => {
      active = false;
    };
  }, [user]);

  return {
    projects,
    error
  };
}

export function money(
  n: number,
  currency: string
) {
  const fmt = new Intl.NumberFormat(
    "en-ZA",
    {
      style: "currency",

      currency,

      currencyDisplay: "code"
    }
  );

  return fmt.format(
    n /
      10 ** (
        fmt.resolvedOptions()
          .maximumFractionDigits ?? 2
      )
  );
}
