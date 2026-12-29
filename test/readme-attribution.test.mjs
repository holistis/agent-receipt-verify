import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// The people who reproduced results wrote an open proposal, not the x402 specification.
const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8").replace(/\s+/g, " ");

test("README never credits a confirmation to the author of the specification", () => {
  assert.doesNotMatch(readme, /author of the (x402 )?(payment )?specification|spec author/i);
});
