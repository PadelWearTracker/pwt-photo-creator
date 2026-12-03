// Write the standalone profile kit from the builder sources.
// Usage: node generate.mjs [--check]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadBuilder } from './build.mjs';

const output = resolve(dirname(fileURLToPath(import.meta.url)), 'offline');
const builder = loadBuilder(), { spec } = builder, prefix = spec.brand.file_prefix;
const outputs = new Map([
    ['profile-frame-spec.json', JSON.stringify(spec, null, 2) + '\n'],
    [`${prefix}-profile-frame-mint.svg`, builder.svg(false)],
    [`${prefix}-profile-template-editable.svg`, builder.svg(true)],
    // One offline page per language; the default language keeps the plain name.
    ...builder.languages.map(language => [
        `${prefix}-profile-photo-builder${language === spec.default_language ? '' : `.${language}`}.html`, builder.page(language)]),
]);
const check = process.argv.includes('--check');
if (!check) mkdirSync(output, { recursive: true });
for (const [name, content] of outputs) {
    const file = resolve(output, name);
    if (!check) writeFileSync(file, content);
    else if (readFileSync(file, 'utf8').replaceAll('\r\n', '\n') !== content) throw new Error(`Regenerate ${name}`);
}
console.log(`${check ? 'Verified' : 'Generated'} profile assets (${outputs.size}).`);
