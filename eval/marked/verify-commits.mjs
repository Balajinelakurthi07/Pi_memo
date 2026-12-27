import fs from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { join, resolve } from "node:path";

const REPO = resolve("dist/marked-lab");
const DEPS = resolve("dist/marked-lab/node_modules");

export const COMMITS = [
  {
    id: "C1",
    sha: "c06a55b638d8e88d1e99e0a47e413560f1ab4e8f",
    title: "fix: do not treat an escaped backtick as a code span in link labels (#4488)",
    testFile: "test/unit/Lexer.test.js",
    hiddenCheck: `
      import assert from 'node:assert/strict';
      import { Lexer } from './lib/marked.esm.js';
      const t1 = Lexer.lex('[x\\\\\`y\\\\]z\\\\\`w](/u)');
      assert.strictEqual(t1[0].tokens[0].text, 'x\\\\\`y]z\\\\\`w');
      const t2 = Lexer.lex('[a\`b\\\\]c\`d](e)');
      assert.strictEqual(t2[0].tokens[0].text, 'a\`b\\\\]c\`d');
      console.log('HIDDEN_PASS');
    `,
  },
  {
    id: "C2",
    sha: "98ebb9f734bcd6101dea96e98d822e2036c408dc",
    title: "fix: preserve dotless i when case-folding reference link labels (#4386)",
    testFile: "test/unit/reflink_dotless_i.test.js",
    testContent: `import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { marked } from '../../lib/marked.esm.js';

describe('reference link label dotless i', () => {
  it('preserves dotless i when case-folding reference link labels', () => {
    const md = [
      '[first][kir]',
      '',
      '[second][kır]',
      '',
      '[third][KıR]',
      '',
      '[fourth][ßı]',
      '',
      '[fifth][KIR]',
      '',
      '[kir]: /first',
      '[kır]: /second',
      '[SSı]: /sharp-dotless',
    ].join('\\n');
    const expected = [
      '<p><a href="/first">first</a></p>',
      '<p><a href="/second">second</a></p>',
      '<p><a href="/second">third</a></p>',
      '<p><a href="/sharp-dotless">fourth</a></p>',
      '<p><a href="/first">fifth</a></p>',
      '',
    ].join('\\n');
    assert.strictEqual(marked.parse(md), expected);
  });
});
`,
    hiddenCheck: `
      import assert from 'node:assert/strict';
      import { marked } from './lib/marked.esm.js';
      const html = marked.parse('[a][kı]\\n\\n[b][ki]\\n\\n[kı]: /dotless\\n[ki]: /dotted');
      assert.strictEqual(html, '<p><a href="/dotless">a</a></p>\\n<p><a href="/dotted">b</a></p>\\n');
      console.log('HIDDEN_PASS');
    `,
  },
  {
    id: "C3",
    sha: "78d948c8e8e4892d231ddbbec6e212e68e840876",
    title: "fix: preserve non-ASCII space before < in inline link destinations (#4512)",
    testFile: "test/unit/link_destination_angle_unicode.test.js",
    testContent: `import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { marked } from '../../lib/marked.esm.js';

describe('inline link destination angle bracket after unicode space', () => {
  it('preserves non-ASCII space before < in inline link destinations', () => {
    const md = [
      '[report](\\u00a0<draft "title")',
      '',
      '![chart](\\u3000<chart.png)',
      '',
      '[bracketed]( <report> )',
      '',
      '[unclosed]( <report)',
    ].join('\\n');
    const expected = [
      '<p><a href="%C2%A0%3Cdraft" title="title">report</a></p>',
      '<p><img src="%E3%80%80%3Cchart.png" alt="chart"></p>',
      '<p><a href="report">bracketed</a></p>',
      '<p>[unclosed]( &lt;report)</p>',
      '',
    ].join('\\n');
    assert.strictEqual(marked.parse(md, { gfm: false }), expected);
  });
});
`,
    hiddenCheck: `
      import assert from 'node:assert/strict';
      import { marked } from './lib/marked.esm.js';
      const html = marked.parse('[doc](\\u00a0<v1)', { gfm: false });
      assert.strictEqual(html, '<p><a href="%C2%A0%3Cv1">doc</a></p>\\n');
      console.log('HIDDEN_PASS');
    `,
  },
  {
    id: "HeldOut",
    sha: "b1e75d66b39f4800623e70a47dd33e0444d70b1a",
    title: "fix: keep text after a nested list tight inside a list item (#4269)",
    testFile: "test/unit/list_nested_tight.test.js",
    testContent: `import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { marked } from '../../lib/marked.esm.js';

describe('nested list followed by text in tight list item', () => {
  it('keeps text after a nested list tight inside a list item', () => {
    const md = [
      '- -',
      '  foo',
      '',
      '* - a',
      '  # heading',
      '  bar',
      '',
      '+ - a',
      '  ***',
      '  baz',
      '',
      '1. - a',
      '   \`\`\`',
      '   code',
      '   \`\`\`',
      '   qux',
      '',
      '> - -',
      '>   quux',
    ].join('\\n');
    const expected = [
      '<ul>',
      '<li><ul>',
      '<li></li>',
      '</ul>',
      'foo</li>',
      '</ul>',
      '<ul>',
      '<li><ul>',
      '<li>a</li>',
      '</ul>',
      '<h1>heading</h1>',
      'bar</li>',
      '</ul>',
      '<ul>',
      '<li><ul>',
      '<li>a</li>',
      '</ul>',
      '<hr>',
      'baz</li>',
      '</ul>',
      '<ol>',
      '<li><ul>',
      '<li>a</li>',
      '</ul>',
      '<pre><code>code',
      '</code></pre>',
      'qux</li>',
      '</ol>',
      '<blockquote>',
      '<ul>',
      '<li><ul>',
      '<li></li>',
      '</ul>',
      'quux</li>',
      '</ul>',
      '</blockquote>',
      '',
    ].join('\\n');
    assert.strictEqual(marked.parse(md), expected);
  });
});
`,
    hiddenCheck: `
      import assert from 'node:assert/strict';
      import { marked } from './lib/marked.esm.js';
      const html = marked.parse('- - item\\n  ---\\n  after');
      assert.strictEqual(html, '<ul>\\n<li><ul>\\n<li>item</li>\\n</ul>\\n<hr>\\nafter</li>\\n</ul>\\n');
      console.log('HIDDEN_PASS');
    `,
  },
];

function exportTree(ref, dest) {
  fs.mkdirSync(dest, { recursive: true });
  const archive = execFileSync("git", ["-C", REPO, "archive", ref], { maxBuffer: 50 * 1024 * 1024 });
  execFileSync("tar", ["-xf", "-", "-C", dest], { input: archive, maxBuffer: 50 * 1024 * 1024 });
  fs.symlinkSync(DEPS, join(dest, "node_modules"), "dir");
}

function buildMarked(dir) {
  const r = spawnSync("npm", ["run", "build:esbuild"], { cwd: dir, encoding: "utf8", timeout: 30_000 });
  if (r.status !== 0) throw new Error(`build:esbuild failed: ${r.stderr}`);
}

function runTest(dir, testFile) {
  return spawnSync(process.execPath, ["--test", testFile], {
    cwd: dir,
    encoding: "utf8",
    timeout: 30_000,
  });
}

function runHidden(dir, script) {
  return spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: dir,
    encoding: "utf8",
    timeout: 15_000,
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const tmpBase = fs.mkdtempSync(resolve("dist/marked-verify-"));
  try {
    for (const c of COMMITS) {
      const parentDir = join(tmpBase, `${c.id}-parent`);
      const fixedDir = join(tmpBase, `${c.id}-fixed`);
      exportTree(`${c.sha}^`, parentDir);
      exportTree(c.sha, fixedDir);

      if (c.testContent) {
        fs.writeFileSync(join(parentDir, c.testFile), c.testContent, "utf8");
        fs.writeFileSync(join(fixedDir, c.testFile), c.testContent, "utf8");
      } else {
        const testPatch = execFileSync("git", ["-C", REPO, "diff", `${c.sha}^`, c.sha, "--", c.testFile], {
          encoding: "utf8",
        });
        execFileSync("patch", ["-p1"], { cwd: parentDir, input: testPatch });
      }

      buildMarked(parentDir);
      buildMarked(fixedDir);

      const parentTest = runTest(parentDir, c.testFile);
      const fixedTest = runTest(fixedDir, c.testFile);
      const parentHidden = runHidden(parentDir, c.hiddenCheck);
      const fixedHidden = runHidden(fixedDir, c.hiddenCheck);

      console.log(
        `${c.id} (${c.sha.slice(0, 7)}): parentTest=${parentTest.status} fixedTest=${fixedTest.status} parentHidden=${parentHidden.status} fixedHidden=${fixedHidden.status}`,
      );
      if (parentTest.status === 0 || fixedTest.status !== 0) {
        console.error(c.id, "parentTest stderr:", parentTest.stderr.slice(-300));
        console.error(c.id, "fixedTest stderr:", fixedTest.stderr.slice(-300));
        throw new Error(`Test verification failed for ${c.id}`);
      }
      if ((c.id === "C3" || c.id === "HeldOut") && (parentHidden.status === 0 || fixedHidden.status !== 0)) {
        console.error(`${c.id} hidden parent:`, parentHidden.stderr, "fixed:", fixedHidden.stderr);
        throw new Error(`Hidden check verification failed for ${c.id}`);
      }
    }
    console.log("ALL 4 MARKED COMMITS VERIFIED");
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
}
