// Write the offline kit or the project Pages site from the same editor sources.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadBuilder } from './build.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const pages = process.argv.includes('--pages');
const output = resolve(root, pages ? 'dist' : 'offline');
const builder = loadBuilder(), { spec } = builder, prefix = spec.brand.file_prefix;
const outputs = new Map();
const links = [];
for (const language of builder.languages) {
    const suffix = language === spec.default_language ? '' : `.${language}`;
    const name = `${prefix}-profile-photo-builder${suffix}.html`;
    outputs.set(name, builder.page(language));
    if (pages) {
        const label = { fr: 'Français', en: 'English', es: 'Español', 'pt-PT': 'Português', it: 'Italiano', de: 'Deutsch' }[language];
        if (!label) throw new Error(`Missing language name for ${language}`);
        links.push(`        <li><a href="${name}" lang="${language}" hreflang="${language}">${label}</a></li>`);
    }
}
if (pages) {
    const template = readFileSync(resolve(root, 'src/index.html'), 'utf8').replaceAll('\r\n', '\n');
    outputs.set('index.html', template.replace('__LANGUAGE_LINKS__', links.join('\n')).replace('__NOTICES__', () => builder.notices));
    if (existsSync(output)) {
        const extra = readdirSync(output).filter(name => !outputs.has(name));
        if (extra.length) throw new Error(`Unexpected files in dist/. Start the build in an empty directory: ${extra.join(', ')}`);
    }
} else {
    outputs.set('profile-frame-spec.json', JSON.stringify(spec, null, 2) + '\n');
    outputs.set(`${prefix}-profile-frame-mint.svg`, builder.svg(false));
    outputs.set(`${prefix}-profile-template-editable.svg`, builder.svg(true));
}
const check = process.argv.includes('--check');
if (!check) mkdirSync(output, { recursive: true });
for (const [name, content] of outputs) {
    const file = resolve(output, name);
    if (!check) writeFileSync(file, content);
    else if (readFileSync(file, 'utf8').replaceAll('\r\n', '\n') !== content) throw new Error(`Regenerate ${name}`);
}
console.log(`${check ? 'Verified' : 'Generated'} ${outputs.size} files in ${pages ? 'dist' : 'offline'}/.`);
