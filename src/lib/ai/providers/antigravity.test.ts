import { describe, expect, it } from "vitest";

import { extractAgyOutputText, parseAgyModelsOutput, resolveAgyBinary } from "./antigravity";

describe("Antigravity CLI provider helpers", () => {
  it("extracts text from JSON envelopes, raw JSON schemas, and plain text", () => {
    expect(extractAgyOutputText('{"result":"Hello from agy"}')).toBe("Hello from agy");
    expect(extractAgyOutputText('{"response":"Reply text"}')).toBe("Reply text");
    expect(extractAgyOutputText('{"outcome":"draft","text":"Nice"}')).toBe('{"outcome":"draft","text":"Nice"}');
    expect(extractAgyOutputText("Plain text answer")).toBe("Plain text answer");
  });

  it("parses model slugs from `agy models` output", () => {
    const sample = [
      "Fetching available models...",
      "Available models:",
      "  * gemini-2.5-pro    (default)",
      "  - gemini-2.5-flash  fast",
      "  claude-sonnet-4-5",
    ].join("\n");
    expect(parseAgyModelsOutput(sample)).toEqual(["gemini-2.5-pro", "gemini-2.5-flash", "claude-sonnet-4-5"]);
  });

  it("honors explicit custom binary path", () => {
    expect(resolveAgyBinary("C:\\custom\\agy.exe")).toBe("C:\\custom\\agy.exe");
  });
});
