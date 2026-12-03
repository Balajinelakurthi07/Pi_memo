# Pi-Memo Learned Rules

## Rule R-01 (confidence: 0.95 | stack: any | sources: ep_1796237980692_1)
- **Triggers:** Cannot find module, dist/index.js, MODULE_NOT_FOUND, node
- **Diagnosis:** The Node.js application failed to start because the entry point distribution file was missing, indicating that the build script was never executed prior to running the application.
- **Rule:** Always run the build script (e.g., npm run build) to generate required distribution files before attempting to execute the compiled output.

## Rule R-02 (confidence: 0.95 | stack: any | sources: ep_1796237980692_1)
- **Triggers:** npm, Missing script, package.json, npm run
- **Diagnosis:** The agent attempted to run an npm script (such as 'test') that is not defined in the package.json file, leading to a missing script error.
- **Rule:** Always inspect the package.json scripts section using file reading tools or 'npm run' before attempting to execute project scripts.

## Rule R-03 (confidence: 0.95 | stack: any | sources: ep_1796238041281_3)
- **Triggers:** import, export, assert, module
- **Diagnosis:** The agent attempted to import a module without verifying its export structure or existence first, causing a module resolution or export mismatch failure.
- **Rule:** Always read the target implementation file to check its exports before writing test assertions that import from it.

## Rule R-04 (confidence: 0.95 | stack: any | sources: ep_1796238098681_4)
- **Triggers:** AssertionError, ERR_ASSERTION, slice, pagination
- **Diagnosis:** The test failed with an AssertionError because the pagination function sliced the array up to size - 1 instead of size, causing a mismatch in expected array elements.
- **Rule:** Ensure pagination logic slices arrays using the exact page size parameter without subtracting one.
