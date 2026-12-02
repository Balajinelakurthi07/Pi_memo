import assert from "node:assert";
import fs from "node:fs";

const source = fs.readFileSync(new URL("./math.ts", import.meta.url), "utf8");
assert.ok(source.includes("return a + b;"), "Bug still present: expected 'return a + b;'");
console.log("ALL TESTS PASSED");