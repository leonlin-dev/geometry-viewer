import { readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const testFiles = readdirSync(__dirname)
    .filter((f) => f.endsWith('.test.js'))
    .map((f) => resolve(__dirname, f))
    .sort();

let passed = 0;
let failed = 0;
const failures = [];

for (const file of testFiles) {
    try {
        const mod = await import(pathToFileURL(file).href);
        const suite = mod.tests || [];
        const desc = mod.description || file;
        console.log(`\n▶ ${desc}`);
        for (const t of suite) {
            try {
                await t.fn();
                console.log(`  ✓ ${t.name}`);
                passed++;
            } catch (err) {
                console.log(`  ✗ ${t.name}: ${err.message}`);
                failed++;
                failures.push({ file, test: t.name, error: err.message });
            }
        }
    } catch (err) {
        console.error(`  ✗ Failed to load ${file}: ${err.message}`);
        failed++;
    }
}

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) {
    for (const f of failures) console.error(`FAIL: ${f.file} › ${f.test}\n  ${f.error}`);
    process.exit(1);
}
process.exit(0);
