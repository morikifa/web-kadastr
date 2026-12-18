'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const phpParser = require('php-parser');

const root = path.resolve(__dirname, '..');
const skipped = new Set(['.git', 'node_modules', '.venv', '.arena', '.arena-inspect', 'data']);
const javascriptFiles = [];
const phpFiles = [];

function walk(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (skipped.has(entry.name)) continue;
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(absolute);
    else if (entry.name.endsWith('.js')) javascriptFiles.push(absolute);
    else if (entry.name.endsWith('.php')) phpFiles.push(absolute);
  }
}
walk(root);

let failures = 0;
for (const file of javascriptFiles) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) {
    failures += 1;
    console.error(`JavaScript syntax: ${path.relative(root, file)}\n${result.stderr}`);
  }
}

const engine = new phpParser.Engine({
  parser: { extractDoc: true, php7: true },
  ast: { withPositions: true },
});
for (const file of phpFiles) {
  try {
    engine.parseCode(fs.readFileSync(file, 'utf8'), file);
  } catch (error) {
    failures += 1;
    console.error(`PHP syntax: ${path.relative(root, file)}\n${error.message}`);
  }
}

if (failures) {
  console.error(`Check failed: ${failures} file(s) with errors.`);
  process.exitCode = 1;
} else {
  console.log(`Check passed: ${javascriptFiles.length} JavaScript and ${phpFiles.length} PHP files.`);
}
