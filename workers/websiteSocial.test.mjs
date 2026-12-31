import test from "node:test";
import assert from "node:assert/strict";

import {
  cleanLinks,
  publicLinks,
  keys,
} from "../src/lib/socialLinks.ts";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   SOCIAL MEDIA INTEGRATION TESTS
   ========================================== */

/* ==========================================
   GENERATE DEFAULT SOCIAL CONFIGURATION
   ========================================== */

const links = () =>
  Object.fromEntries(
    keys.map((k) => [
      k,
      {
        enabled: false,
        url: "",
      },
    ]),
  );

/* ==========================================
   TEST 1
   DEFAULT SOCIAL MEDIA VISIBILITY
   ========================================== */

test(
  "No social links are published by default",
  () => {
    /* ALL SOCIAL SWITCHES DISABLED */

    assert.deepEqual(
      publicLinks(links()),
      [],
    );

    /* NO CONFIGURATION AVAILABLE */

    assert.deepEqual(
      publicLinks(undefined),
      [],
    );
  },
);

/* ==========================================
   TEST 2
   SOCIAL MEDIA ACTIVATION AND PRIVACY
   ========================================== */

test(
  "Disabled addresses stay private while toggling social buttons",
  () => {
    const input = links();

    /* SAVE INSTAGRAM WITHOUT ACTIVATING */

    input.instagram.url =
      "https://www.instagram.com/stockai/";

    /* ACTIVATE WHATSAPP */

    input.whatsapp = {
      enabled: true,

      url: "https://wa.me/27123456789",
    };

    /* ONLY WHATSAPP SHOULD BE PUBLIC */

    assert.deepEqual(
      publicLinks(input),
      [
        {
          label: "WhatsApp",

          url: input.whatsapp.url,
        },
      ],
    );

    /* ACTIVATE INSTAGRAM */

    input.instagram.enabled = true;

    /* VERIFY NORMALISED INSTAGRAM ADDRESS */

    assert.equal(
      publicLinks(input)[0].url,

      "https://instagram.com/stockai",
    );

    /* DEACTIVATE INSTAGRAM */

    input.instagram.enabled = false;

    /* WHATSAPP MUST REMAIN ACTIVE */

    assert.equal(
      publicLinks(input).length,
      1,
    );
  },
);

/* ==========================================
   TEST 3
   SOCIAL MEDIA ADDRESS VALIDATION
   ========================================== */

test(
  "Reject invalid URLs, unknown networks and incomplete switches",
  () => {
    const data = links();

    /* INVALID SOCIAL MEDIA ADDRESSES */

    for (const url of [
      "",

      "http://x.com/name",

      "https://x.com.bad.org/name",

      "https://x.com/name?a=b",

      "https://user@x.com/name",

      "javascript:alert(1)",
    ]) {
      data.x = {
        enabled: true,

        url,
      };

      /* INVALID ADDRESS MUST BE REJECTED */

      assert.throws(
        () => cleanLinks(data),
      );
    }

    /* REJECT UNKNOWN SOCIAL NETWORKS */

    assert.throws(
      () =>
        cleanLinks({
          ...links(),

          unknown: {},
        }),
    );

    /* REJECT INCOMPLETE CONFIGURATION */

    assert.throws(
      () => cleanLinks({}),
    );
  },
);
