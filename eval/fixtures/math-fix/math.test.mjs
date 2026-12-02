import assert from "node:assert";
import { add, sub, multiply, divide } from "./math.ts";

assert.strictEqual(add(2, 3), 5, "add(2, 3) should be 5");
assert.strictEqual(sub(5, 3), 2, "sub(5, 3) should be 2");
assert.strictEqual(multiply(4, 3), 12, "multiply(4, 3) should be 12");
assert.strictEqual(divide(10, 2), 5, "divide(10, 2) should be 5");
assert.throws(() => divide(10, 0), { message: "Cannot divide by zero" });
console.log("ALL TESTS PASSED");
