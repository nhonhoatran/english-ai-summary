import { describe, it, expect } from "vitest";
import { extractJsonText } from "./extract-json-text";

describe("extractJsonText", () => {
  it("returns plain JSON unchanged", () => {
    expect(extractJsonText('{"a":1}')).toBe('{"a":1}');
  });

  it("unwraps a ```json fence", () => {
    expect(extractJsonText('```json\n{"a":1}\n```')).toBe('{"a":1}');
  });

  it("unwraps a bare ``` fence", () => {
    expect(extractJsonText('```\n[{"a":1}]\n```')).toBe('[{"a":1}]');
  });

  it("drops a preamble before an object", () => {
    expect(extractJsonText('Sure! Here you go: {"a":1}')).toBe('{"a":1}');
  });

  it("drops trailing commentary after an array", () => {
    expect(extractJsonText('[{"a":1}] Hope that helps!')).toBe('[{"a":1}]');
  });

  it("keeps nested braces intact", () => {
    expect(extractJsonText('{"a":{"b":[1,2]}}')).toBe('{"a":{"b":[1,2]}}');
  });

  it("returns trimmed text when no JSON is present", () => {
    expect(extractJsonText("  not json  ")).toBe("not json");
  });
});
