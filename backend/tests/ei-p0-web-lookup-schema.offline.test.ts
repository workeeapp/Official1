/**
 * EI-P0 / EI-A2 — web_lookup present in LLM.action.json (schema parity).
 * Parser/engine already accept metadata.web_lookup; this closes the schema hole.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseReplyMetadata } from "@workee/shared";

const root = resolve(import.meta.dirname, "../..");
const action = JSON.parse(
  readFileSync(resolve(root, "LLM.action.json"), "utf8"),
) as {
  response_format: {
    json_schema: {
      schema: {
        properties: {
          metadata: {
            properties: Record<string, unknown>;
          };
        };
      };
    };
  };
};

describe("EI-P0 web_lookup schema parity", () => {
  it("LLM.action.json exposes web_lookup beside other live domains", () => {
    const metaProps =
      action.response_format.json_schema.schema.properties.metadata.properties;
    expect(metaProps).toHaveProperty("weather");
    expect(metaProps).toHaveProperty("web_lookup");
    const web = metaProps.web_lookup as {
      type: unknown;
      properties: Record<string, unknown>;
      required?: string[];
    };
    expect(web.type).toEqual(["object", "null"]);
    expect(web.properties).toHaveProperty("query");
    expect(web.properties).toHaveProperty("canonical_query");
    expect(web.properties).toHaveProperty("cache_scope");
    expect(web.properties).toHaveProperty("force_refresh");
    expect(web.required).toEqual(["query"]);
  });

  it("parser still accepts snake_case web_lookup from model JSON", () => {
    const reply = JSON.stringify({
      responses: [{ text: "", buttons: [] }],
      metadata: {
        web_lookup: {
          query: "מה הבירה של יפן",
          canonical_query: "capital of Japan",
          cache_scope: "global",
        },
      },
    });
    const meta = parseReplyMetadata(reply);
    expect(meta.webLookup?.query).toContain("יפן");
    expect(meta.webLookup?.canonicalQuery).toBe("capital of Japan");
    expect(meta.webLookup?.cacheScope).toBe("global");
  });
});

