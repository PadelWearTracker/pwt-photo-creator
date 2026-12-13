import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8').replaceAll('\r\n', '\n');

test('the Pages hub opens all six licensed offline editors under a project subpath', () => {
    execFileSync(process.execPath, ['generate.mjs', '--pages'], { cwd: root });
    const hub = read('dist/index.html');
    const project = new URL('https://example.test/pwt-photo-creator/');
    const links = [...hub.matchAll(/<a href="([^"]+)" lang="([^"]+)" hreflang="([^"]+)"/g)];
    assert.deepEqual(links.map(([, , language]) => language).sort(), ['de', 'en', 'es', 'fr', 'it', 'pt-PT']);
    const licenses = [read('LICENSE').trim(), read('BRAND.md').trim()];
    for (const notice of licenses) assert.ok(hub.includes(notice));
    for (const [, href, language, target] of links) {
        assert.equal(target, language);
        assert.equal(new URL(href, project).href, project.href + href);
        const html = read('dist/' + href);
        assert.equal(html, read('offline/' + href));
        assert.ok(html.includes(`<html lang="${language}">`));
        for (const notice of licenses) assert.ok(html.includes(notice));
    }
    assert.deepEqual(readdirSync(new URL('dist/', root)).sort(), ['index.html', ...links.map(([, href]) => href)].sort());
});
