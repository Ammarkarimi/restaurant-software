import { test } from "node:test";
import assert from "node:assert/strict";
import { csvText } from "../api";

test("backup CSV keeps text safe for Excel and quotes commas", () => {
  assert.equal(csvText([["name", "note"], ["=HYPERLINK(\"x\")", "a, b"], ["-12.50", null]]), 'name,note\n"\'=HYPERLINK(""x"")","a, b"\n-12.50,');
});
