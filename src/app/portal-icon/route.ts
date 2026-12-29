import { createElement } from "react";

import {
  ImageResponse
} from "next/og";

export function GET(req: Request) {
  const size = Number(
    new URL(req.url)
      .searchParams
      .get("size")
  );

  if (![180, 192, 512].includes(size)) {
    return new Response(null, {
      status: 400
    });
  }

  const icon = createElement(
    "div",
    {
      style: {
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: size,
        height: size,
        backgroundColor: "#020617"
      }
    },

    createElement(
      "div",
      {
        style: {
          display: "flex",
          alignItems: "center",
          justifyContent: "center",

          width: size * 0.76,
          height: size * 0.76,

          borderRadius: "50%",

          border:
            Math.round(size / 48) +
            "px solid #22d3ee",

          color: "#a5f3fc",

          fontSize:
            Math.round(size * 0.31),

          fontWeight: 700
        }
      },

      "SAI"
    )
  );

  return new ImageResponse(
    icon,
    {
      width: size,
      height: size,

      headers: {
        "Cache-Control":
          "public, max-age=86400"
      }
    }
  );
}
