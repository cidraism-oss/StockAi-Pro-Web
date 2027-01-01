import "./testImports.mjs";

import test from "node:test";

import assert from "node:assert/strict";

const { codes } = await import(
  "../src/i18n/translations.ts"
);

const { voiceText } = await import(
  "../src/lib/voiceTranslations.ts"
);

const {
  voiceCommand,
  destinations
} = await import(
  "../src/lib/voiceCommands.ts"
);

const { voicePath } = await import(
  "../src/lib/voiceActions.ts"
);

test(
  "displayed voice destinations resolve in every language",
  () => {
    for (const lang of codes) {
      const t = voiceText(lang);

      for (const id of destinations) {
        assert.equal(
          voiceCommand(
            t.labels[id],
            lang
          ),
          id
        );

        assert.equal(
          voiceCommand(
            t.open +
              " " +
              t.labels[id],
            lang
          ),
          id
        );
      }

      assert.equal(
        voiceCommand(t.cancel, lang),
        "cancel"
      );
    }
  }
);

test(
  "spoken commands tolerate spacing and punctuation",
  () => {
    assert.equal(
      voiceCommand(
        " CORE   open orders! "
      ),
      "orders"
    );

    assert.equal(
      voiceCommand(
        "Go to business profile."
      ),
      "profile"
    );

    assert.equal(
      voiceCommand("Core cancel"),
      "cancel"
    );
  }
);

test(
  "private destinations need a customer account",
  () => {
    for (
      const id of [
        "dashboard",
        "staff",
        "orders",
        "memory",
        "brief",
        "interview",
        "profile"
      ]
    ) {
      assert.equal(
        voicePath(id),
        null
      );

      assert.ok(
        voicePath(id, true)
          .startsWith("/")
      );
    }

    assert.equal(
      voicePath("home"),
      "/"
    );
  }
);

test(
  "commands cannot write, choose arbitrary routes or combine actions",
  () => {
    for (
      const value of [
        "delete orders",
        "pay",
        "confirm",
        "/admin",
        "https://example.org",
        "__proto__",
        "constructor",
        "open orders and staff",
        "orders\n",
        "a".repeat(121),
        null,
        {}
      ]
    ) {
      assert.equal(
        voiceCommand(value),
        null
      );

      assert.equal(
        voicePath(value, true),
        null
      );
    }
  }
);

test(
  "voice actions are registered and cannot confirm changes",
  async () => {
    const {
      voiceCapability,
      spokenActions
    } = await import(
      "../src/lib/voiceCommands.ts"
    );

    const {
      capabilities
    } = await import(
      "../src/lib/aiCapabilities.ts"
    );

    for (
      const [phrase, id] of
        Object.entries(spokenActions)
    ) {
      assert.equal(
        voiceCapability(
          "Core " + phrase + "!"
        ),
        id
      );

      assert.ok(
        Object.hasOwn(
          capabilities,
          id
        )
      );

      assert.equal(
        voiceCommand(phrase),
        null
      );

      assert.equal(
        voicePath(id, true),
        null
      );
    }

    for (
      const value of [
        "confirm",
        "enable cart and confirm",
        "cart.enable",
        "enable cart\n",
        "constructor",
        null
      ]
    ) {
      assert.equal(
        voiceCapability(value),
        null
      );
    }
  }
);
