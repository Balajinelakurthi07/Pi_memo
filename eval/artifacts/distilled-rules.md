# Pi-Memo Learned Rules

## Rule R-01 (confidence: 1.00 | stack: any | sources: ep_1796195052446_1,ep_1796195591941_4)
- **Triggers:** Missing script, npm error, npm run, package.json
- **Diagnosis:** The agent attempted to run an npm script (such as 'test') that is not defined in the project's package.json file, failing because the specified script does not exist.
- **Rule:** Always check package.json to verify available scripts before executing npm run commands.

## Rule R-02 (confidence: 0.95 | stack: any | sources: ep_1796195167608_3)
- **Triggers:** import, export, module, util.mjs, assert
- **Diagnosis:** The agent attempted to import a function from a local module before inspecting its contents or verifying its existence and export structure, causing a module resolution or export mismatch failure.
- **Rule:** Always read the target module file using the read tool to verify exported functions and their exact names before attempting to import them in test scripts or other code.

## Rule R-03 (confidence: 0.95 | stack: any | sources: ep_1796195591941_4)
- **Triggers:** AssertionError, ERR_ASSERTION, strictly deep-equal, paginate.mjs
- **Diagnosis:** The test failed because an assertion expected an array containing the elements [1, 2], but the function implementation returned [1] due to an incorrect slice boundary calculation. The agent successfully corrected the code logic in 'paginate.mjs' to fix the strict deep-equal assertion error.
- **Rule:** Carefully check slice and pagination index boundaries against test expectations before running assertions to prevent AssertionError [ERR_ASSERTION].

## Rule R-04 (confidence: 0.95 | stack: any | sources: ep_1796195595142_5,ep_1796195655375_6)
- **Triggers:** AssertionError, test, mutable default, mul, append_item
- **Diagnosis:** The software engineering agent wrote incorrect initial implementations that failed unit tests due to logical errors or improper handling of mutable default arguments, requiring subsequent code edits to satisfy test assertions.
- **Rule:** Carefully review existing test specifications and requirements before writing code, paying special attention to function signatures, expected outputs, and common pitfalls like mutable default arguments.

## Rule R-05 (confidence: 0.95 | stack: any | sources: ep_1796195655375_6)
- **Triggers:** No module named pytest, pytest, ModuleNotFoundError, python3
- **Diagnosis:** The Python environment lacks the pytest testing framework, causing test execution commands to fail with a ModuleNotFoundError.
- **Rule:** Install pytest using pip or use the correct virtual environment Python interpreter before running tests.

## Rule R-06 (confidence: 0.95 | stack: any | sources: ep_1796195715546_7)
- **Triggers:** test_cfg, ImportError, _FailedTest, unittest
- **Diagnosis:** The test execution failed due to an ImportError when unittest attempted to load the test module, indicating that the test file name or module path was incorrectly specified or missing necessary dependencies/imports.
- **Rule:** Verify the existence and correct path of the test file before running unittest, and inspect its imports for missing dependencies.

## Rule R-07 (confidence: 0.95 | stack: any | sources: ep_1796195776372_8)
- **Triggers:** Failed to import test module, ImportError, _FailedTest, unittest
- **Diagnosis:** The test execution failed because unittest encountered an ImportError when trying to load the test module test_text, typically caused by incorrect file paths, missing dependencies, or syntax errors preventing module import.
- **Rule:** Verify the test file path and ensure all required dependencies and module imports are correctly defined and accessible in the python environment before running unittest.
