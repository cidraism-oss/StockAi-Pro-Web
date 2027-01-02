"use client";

import {
  PhoneAuthProvider,
  PhoneMultiFactorGenerator,
  RecaptchaVerifier,
  TotpMultiFactorGenerator,
  type Auth,
  type MultiFactorResolver
} from "firebase/auth";

/* ==========================================
   STOCKAI-PRO
   MULTI-FACTOR VERIFICATION SERVICE
   ========================================== */

/* ==========================================
   PREPARE SMS VERIFICATION
   ========================================== */

export function smsChallenge(
  auth: Auth,
  resolver: MultiFactorResolver,
  index: number,
  box: HTMLElement
) {
  const hint = resolver.hints[index];

  if (
    hint?.factorId !== "phone"
  ) {
    throw Error(
      "Select an enrolled phone."
    );
  }

  /* ========================================
     INITIALISE FIREBASE RECAPTCHA
     ======================================== */

  const verifier = new RecaptchaVerifier(
    auth,
    box,
    {
      size: "normal"
    }
  );

  return {
    clear: () =>
      verifier.clear(),

    send: () =>
      new PhoneAuthProvider(
        auth
      ).verifyPhoneNumber(
        {
          multiFactorHint: hint,

          session:
            resolver.session
        },

        verifier
      )
  };
}

/* ==========================================
   COMPLETE SECOND-FACTOR AUTHENTICATION
   ========================================== */

export function finishFactor(
  resolver: MultiFactorResolver,
  index: number,
  id: string,
  code: string
) {
  const hint =
    resolver.hints[index];

  if (
    !hint ||

    !/^\d{6}$/.test(code)
  ) {
    throw Error(
      "Check the code."
    );
  }

  /* ========================================
     AUTHENTICATOR APPLICATION
     ======================================== */

  if (
    hint.factorId === "totp"
  ) {
    return resolver.resolveSignIn(
      TotpMultiFactorGenerator
        .assertionForSignIn(
          hint.uid,
          code
        )
    );
  }

  /* ========================================
     SMS VERIFICATION
     ======================================== */

  if (
    hint.factorId !== "phone" ||
    !id
  ) {
    throw Error(
      "Request a code first."
    );
  }

  return resolver.resolveSignIn(
    PhoneMultiFactorGenerator.assertion(
      PhoneAuthProvider.credential(
        id,
        code
      )
    )
  );
}
