const parse = require(
  require("node:path").resolve(process.argv[2], "index.js"),
);
let results = [];
for (const [suffix, multiplier] of [
  ["ms", 1],
  ["s", 1000],
  ["m", 60000],
  ["h", 3600000],
  ["d", 86400000],
  ["w", 604800000],
]) {
  for (const n of [
    "0",
    "1",
    "-1",
    "9.5",
    "-9.5",
    "10.5",
    "-20.25",
    "-1234.125",
    ".5",
    "-.5",
    "1234",
    "-1234",
  ]) {
    const input = n + suffix,
      want = Number(n) * multiplier,
      got = parse(input);
    results.push({ input, want, got, passed: got === want });
  }
}
for (const input of [
  "x",
  "--10m",
  "5.6.7s",
  "-10.5q",
  "-",
  "10h 4m",
  "-.",
  "2 seconds ago",
]) {
  const got = parse(input);
  results.push({ input, want: "undefined", got, passed: got === undefined });
}
console.log(
  JSON.stringify(
    { cases: results.length, failures: results.filter((r) => !r.passed) },
    null,
    2,
  ),
);
