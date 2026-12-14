import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdirSync, readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const sharp = require('sharp');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const builderUrl = (language = 'fr') => pathToFileURL(resolve(root, `offline/padelwear-profile-photo-builder${language === 'fr' ? '' : `.${language}`}.html`)).href;
const configPath = resolve(root, 'config.json');
const evidence = process.env.PADEL_EVIDENCE_DIR ?? resolve(root, 'test-results');
mkdirSync(evidence, { recursive: true });
const photo = async (color, name, format = 'png', width = 1600, height = 1000) => ({
    name, mimeType: `image/${format}`,
    buffer: await sharp({ create: { width, height, channels: typeof color === 'object' && color.alpha !== undefined ? 4 : 3, background: color } })
        .toFormat(format).toBuffer(),
});
const cropPhoto = async orientation => {
    // Distinct markers identify the upper square of a portrait, the middle
    // square of a landscape, and the whole square input without stretching.
    const width = orientation === 'landscape' ? 1600 : 1000;
    const height = orientation === 'portrait' ? 1600 : 1000;
    const rect = (x, y, w, h, fill) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`;
    const blocks = orientation === 'portrait'
        ? [rect(0, 1000, 1000, 600, '#ff8800'), rect(450, 50, 100, 100, '#b040d0'),
            rect(450, 450, 100, 100, '#30a050'), rect(450, 850, 100, 100, '#20c0d0')]
        : orientation === 'landscape'
            ? [rect(0, 0, 300, 1000, '#ff0000'), rect(1300, 0, 300, 1000, '#ff8800'),
                rect(350, 450, 100, 100, '#b040d0'), rect(750, 450, 100, 100, '#30a050'), rect(1150, 450, 100, 100, '#20c0d0')]
            : [rect(50, 450, 100, 100, '#b040d0'), rect(450, 450, 100, 100, '#30a050'), rect(850, 450, 100, 100, '#20c0d0')];
    // These sit outside the circular avatar. The mint surround must cover them
    // without moving the interior markers or changing the output dimensions.
    blocks.push(rect(20, height - 180, 100, 100, '#e5c040'), rect(width - 140, height - 140, 100, 100, '#d04080'));
    return {
        name: `${orientation}.png`, mimeType: 'image/png',
        buffer: await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${rect(0, 0, width, height, '#287bca')}${blocks.join('')}</svg>`)).png().toBuffer(),
    };
};
async function withPage(run, { init, language = 'fr', ...options } = {}) {
    // Pixel-exact comparisons need one rasterizer: a GPU canvas and the software
    // canvas Chromium falls back to after a readback differ at anti-aliased edges.
    const browser = await chromium.launch({ executablePath: process.env.PADEL_CHROMIUM_EXECUTABLE || chromium.executablePath(),
        args: ['--disable-accelerated-2d-canvas'] });
    try {
        const page = await browser.newPage({ viewport: { width: 1200, height: 1000 }, ...options });
        if (init) await page.addInitScript(init);
        const network = [], errors = [];
        page.on('request', r => { if (/^https?:/.test(r.url())) network.push(r.url()); });
        page.on('pageerror', e => errors.push(e.message));
        await page.goto(builderUrl(language));
        await run(page);
        assert.deepEqual(network, [], 'Photo builder must remain offline');
        assert.deepEqual(errors, []);
    } finally { await browser.close(); }
}
async function ready(page) {
    await page.waitForFunction(() => !document.getElementById('download').disabled);
}
async function exportedImage(page, name) {
    const download = page.waitForEvent('download');await page.locator('#download').click();
    const target = resolve(evidence, name), saved = await download;await saved.saveAs(target);
    const result = await sharp(target).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return { ...result, filename: saved.suggestedFilename() };
}
async function matchesPreview(page, name) {
    const preview = await page.locator('#fullPreview').evaluate(e => e.toDataURL('image/png'));
    const expected = await sharp(Buffer.from(preview.split(',')[1], 'base64')).ensureAlpha().raw().toBuffer();
    const exported = await exportedImage(page, name);
    assert.deepEqual([exported.info.width, exported.info.height], [1024, 1024]);
    assert.equal(Buffer.compare(exported.data, expected), 0, 'The downloaded image must match the current visible style');
    return exported;
}

test('downloaded profile signatures preserve only the official lettering in both themes', async () => withPage(async page => {
    await page.locator('.themes > summary').click();
    const canonical = readFileSync(resolve(root, 'assets/padelwear-tracker-logo.svg'), 'utf8');
    const config = JSON.parse(readFileSync(configPath, 'utf8'));
    const width = 479, height = 480, comparisons = [];
    await page.locator('#file').setInputFiles(await photo('#287bca', 'brand.png', 'png', width, height));await ready(page);
    for (const mode of ['playtomic', 'pista-circle', 'pista-hexagon']) {
        const pista = mode.startsWith('pista');
        await page.locator(pista ? '#platformPista' : '#platformPlaytomic').check();
        if (pista) await page.locator(mode.endsWith('hexagon') ? '#shapeHexagon' : '#shapeCircle').check();
        for (const theme of ['mint', 'green']) {
            await page.locator(theme === 'mint' ? '#signatureMint' : '#signatureGreen').check();await ready(page);
            const output = await exportedImage(page, `profile-canonical-${mode}-${theme}.png`);
            assert.deepEqual([output.info.width, output.info.height], [width, height]);
            // Read the master SVG independently of the generated spec. Render its
            // original type at one scale, clipping the icon from the reference.
            const reference = await page.evaluate(({ canonical, config, theme, width, height, mode }) => {
                const svg = new DOMParser().parseFromString(canonical, 'image/svg+xml').documentElement;
                const h = mode === 'playtomic' ? config.signature : config.platforms.pista.shapes[mode.split('-')[1]].signature;
                const card = { x: h.x - 8, y: h.y - 8, width: h.width + 16, height: h.width * 240 / 1434 + 16, radius: 8 };
                const side = Math.min(width, height), scale = side / config.canvas;
                const align = mode === 'playtomic' ? 1 : 0.5;
                const offsetX = (width - side) * align, offsetY = (height - side) * align;
                const canvas = document.createElement('canvas');canvas.width = width;canvas.height = height;
                const c = canvas.getContext('2d');c.fillStyle = config.colors.mint;c.fillRect(0, 0, width, height);
                c.translate(offsetX, offsetY);c.scale(scale, scale);
                if (theme !== 'mint') {
                    c.fillStyle = config.colors[theme];c.beginPath();c.roundRect(card.x, card.y, card.width, card.height, card.radius);c.fill();
                }
                const factor = h.width / 1434;
                c.translate(h.x - 406 * factor, h.y - 136 * factor);c.scale(factor, factor);
                c.beginPath();c.rect(370, 0, 1500, 416);c.clip();
                c.fillStyle = config.colors[theme === 'mint' ? 'green' : 'mint'];
                for (const path of svg.querySelectorAll('path')) c.fill(new Path2D(path.getAttribute('d')), path.getAttribute('fill-rule') || 'nonzero');
                const x = Math.floor(offsetX + card.x * scale), y = Math.floor(offsetY + card.y * scale);
                const w = Math.ceil(offsetX + (card.x + card.width) * scale) - x;
                const hgt = Math.ceil(offsetY + (card.y + card.height) * scale) - y;
                return { x, y, w, h: hgt, pixels: [...c.getImageData(x, y, w, hgt).data] };
            }, { canonical, config, theme, width, height, mode });
            let mismatches = 0;
            for (let y = 0; y < reference.h; y++) for (let x = 0; x < reference.w; x++) {
                const actual = ((y + reference.y) * width + x + reference.x) * 4, expected = (y * reference.w + x) * 4;
                if ([0, 1, 2, 3].some(k => output.data[actual + k] !== reference.pixels[expected + k])) mismatches++;
            }
            comparisons.push({ mode, theme, mismatches });
        }
    }
    assert.deepEqual(comparisons, comparisons.map(sample => ({ ...sample, mismatches: 0 })),
        'The two lines of the master lettering must retain their proportions and spacing');
}));

test('upload and opaque original-size download work offline with automatic framing', async () => withPage(async page => {
    assert.equal(await page.locator('#download').isDisabled(), true);
    assert.deepEqual(await page.locator('input,button,select').evaluateAll(elements => elements.map(e => e.id).sort()),
        ['file', 'download', 'platformPlaytomic', 'platformPista', 'shapeCircle', 'shapeHexagon', 'badgeMint', 'badgeGreen', 'ringMint', 'ringGreen', 'ringGold', 'backgroundMint', 'backgroundGreen',
            'positionLeft', 'positionCenter', 'positionRight', 'sizeSmall', 'sizeMedium', 'sizeLarge',
            'signatureMint', 'signatureGreen', 'showSignature', 'showOutline', 'resetTheme'].sort());
    assert.equal(await page.locator('input[type="range"],#zoom,#reset').count(), 0, 'Style choices must not add manual crop controls');
    assert.equal(await page.locator('#badgeMint').isVisible(), false);
    assert.deepEqual(await page.locator('[data-theme]:checked').evaluateAll(inputs => inputs.map(input => input.id)),
        ['positionLeft', 'sizeMedium', 'badgeMint', 'ringMint', 'backgroundMint', 'signatureMint']);
    assert.equal(await page.locator('#fullPreview').isVisible(), false);
    assert.equal(await page.locator('#exportSize').textContent(), '');
    for (const id of ['fullPreview', 'preview', 'hexPreview']) {
        const canvas = page.locator(`#${id}`);
        assert.equal(await canvas.getAttribute('role'), 'img');
        assert.equal(await canvas.getAttribute('tabindex'), null);
        const style = await canvas.evaluate(e => ({ cursor: getComputedStyle(e).cursor, touchAction: getComputedStyle(e).touchAction }));
        assert.ok(!['grab', 'grabbing', 'move'].includes(style.cursor), 'Previews must not suggest manual positioning');
        assert.notEqual(style.touchAction, 'none', 'Read-only previews must allow normal touch navigation');
    }
    await page.locator('#file').setInputFiles(await photo('#287bca', 'photo.jpg', 'jpeg'));
    await ready(page);
    await page.screenshot({ path: resolve(evidence, 'builder-desktop.png') });
    const download = page.waitForEvent('download');
    await page.locator('#download').click();
    const saved = await download;
    assert.equal(saved.suggestedFilename(), 'padelwear-playtomic-1600x1000.jpg', 'A photo source stays a JPEG at its own size');
    assert.equal(await page.locator('#exportSize').textContent(), '1600 × 1000 · JPEG');
    const target = resolve(evidence, 'profile-export-jpeg-input.jpg');await saved.saveAs(target);
    assert.equal((await sharp(target).metadata()).format, 'jpeg');
    const { data, info } = await sharp(target).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    assert.equal(info.width, 1600);assert.equal(info.height, 1000);
    let transparentPixels = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) transparentPixels++;
    assert.equal(transparentPixels, 0, 'The whole exported photo must remain opaque');
    const center = (500 * info.width + 800) * 4;
    for (const [i, expected] of [40, 123, 202].entries()) assert.ok(Math.abs(data[center + i] - expected) <= 2);
    assert.equal(data[center + 3], 255);
    await page.setViewportSize({ width: 390, height: 950 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: resolve(evidence, 'builder-mobile.png'), fullPage: true });
}));

test('the drop zone accepts a photo, supports replacement and recovers from a bad file', async () => withPage(async page => {
    const picker = page.locator('.upload'), input = page.locator('#file');
    assert.equal(await picker.locator('.drop-hint').innerText(), 'or drag and drop a photo here');
    await picker.drop({ files: await photo('#287bca', 'dropped.png', 'png', 1024, 1024) });await ready(page);
    assert.equal(await input.evaluate(element => element.files[0].name), 'dropped.png');
    assert.equal(await picker.locator('.replace').isVisible(), true);
    assert.equal(await picker.evaluate(element => element.classList.contains('dragging')), false);
    await matchesPreview(page, 'profile-dropped.png');
    await input.setInputFiles(await photo('#ff0000', 'replacement.png'));await ready(page);
    assert.equal(await page.locator('#fileName').textContent(), 'replacement.png');
    await input.drop({ files: { name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('invalid') } });
    await page.waitForFunction(() => !loading);
    assert.equal(await page.locator('#download').isDisabled(), true);
    assert.equal(await picker.locator('.choose').isVisible(), true);
    assert.equal(await page.locator('#fileName').textContent(), '');
    assert.match(await page.locator('#status').textContent(), /could not be opened/);
}, { language: 'en' }));

// Right-hand centre, bottom-centre height and disc radius in the 1024px export.
const badgeLayouts = {
    playtomic: { Small: [780, 780, 891, 112], Medium: [768, 768, 874, 129], Large: [756, 756, 857, 146] },
    pista: { Small: [776, 700, 836, 96], Medium: [765, 692, 822, 110], Large: [752, 683, 807, 125] },
    premium: { Small: [750, 586, 755, 96], Medium: [742, 572, 741, 110], Large: [733, 557, 726, 125] },
};
for (const [mode, sizes] of Object.entries(badgeLayouts)) {
    test(`${mode} preserves the upright PWT badge at every size and position in previews and downloads`, async () => withPage(async page => {
        assert.equal(await page.locator('#positionLeft').isChecked(), true);
        assert.equal(await page.locator('#sizeMedium').isChecked(), true);
        if (mode !== 'playtomic') await page.locator('#platformPista').check();
        if (mode === 'premium') await page.locator('#shapeHexagon').check();
        await page.locator('#file').setInputFiles(await photo('#287bca', 'positions.png', 'png', 1024, 1024));
        await ready(page);
        const region = {
            playtomic: { left: 796, top: 949, width: 214, height: 50 },
            pista: { left: 753, top: 897, width: 212, height: 49 },
            premium: { left: 733, top: 864, width: 176, height: 43 },
        }[mode];
        let signature;
        for (const [size, [x, y, bottom, radius]] of Object.entries(sizes)) {
            await page.locator('#size' + size).check();
            const positions = { Right: [x, y], Left: [1024 - x, y], Center: [512, bottom] };
            let original;
            for (const [position, [cx, cy]] of Object.entries(positions)) {
                await page.locator('#position' + position).check();await ready(page);
                const { data, info } = await matchesPreview(page, `profile-${mode}-${size}-${position}.png`);
                const pixel = (x, y) => [...data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 3)];
                const corner = await sharp(data, { raw: info }).extract(region).raw().toBuffer();
                signature ??= corner;
                assert.ok(corner.equals(signature), 'Logo size and placement must not change the background signature');
                assert.deepEqual(pixel(cx, cy - radius - 10), [40, 123, 202], 'Photo just above the badge');
                assert.deepEqual(pixel(cx, cy - radius - 4), [226, 239, 229], 'The default badge stays mint to its edge');
                const half = Math.ceil(radius * 0.66);
                const mark = await sharp(data, { raw: info }).extract({ left: cx - half, top: cy - half, width: 2 * half, height: 2 * half }).raw().toBuffer();
                if (position === 'Right') {
                    original = mark;
                    const firstInk = mark.findIndex((v, i) => i % 4 === 0 && v < 100);
                    const top = Math.floor(firstInk / (2 * half * info.channels));
                    assert.ok(top >= 0 && Math.abs(half - top - radius * 0.636) < 2, 'The symbol must grow with the disc');
                } else {
                    // Translating a vector path can round edge antialiasing differently.
                    const delta = mark.map((v, i) => Math.abs(v - original[i]));
                    assert.ok(delta.every(d => d <= 4) && delta.filter(d => d > 2).length <= 12, `${mode} ${size} ${position} must move the upright badge intact`);
                }
                for (const [other, [px, py]] of Object.entries(positions)) {
                    if (other !== position) assert.deepEqual(pixel(px, py), [40, 123, 202], 'Only one badge should cover the photo');
                }
            }
        }
        await page.locator(mode === 'playtomic' ? '#platformPista' : '#platformPlaytomic').check();
        assert.equal(await page.locator('#positionCenter').isChecked(), true);
        assert.equal(await page.locator('#sizeLarge').isChecked(), true);
        await page.locator('.themes > summary').click();
        await page.locator('#resetTheme').click();
        assert.equal(await page.locator('#positionLeft').isChecked(), true);
        assert.equal(await page.locator('#sizeMedium').isChecked(), true);
    }));
}

test('Pista has separate circle and rounded-hex exports while Playtomic stays the default', async () => withPage(async page => {
    await page.locator('.themes > summary').click();
    assert.equal(await page.locator('#platformPlaytomic').isChecked(), true);
    for (const id of ['pistaShapeOptions', 'hexPreviewGroup']) assert.equal(await page.locator(`#${id}`).isHidden(), true);
    await page.locator('#file').setInputFiles(await photo('#287bca', 'platforms.png', 'png', 1024, 1024));await ready(page);
    const playtomic = await page.locator('#fullPreview').evaluate(e => e.toDataURL());
    assert.equal((await matchesPreview(page, 'profile-default-platform.png')).filename, 'padelwear-playtomic-1024x1024.png');

    await page.locator('#platformPista').check();await ready(page);
    assert.equal(await page.locator('#pistaShapeOptions').isVisible(), true);
    assert.equal(await page.locator('#shapeCircle').isChecked(), true);
    assert.equal(await page.locator('#circlePreviewGroup').isVisible(), true);
    assert.equal(await page.locator('#hexPreviewGroup').isHidden(), true);
    const circleDefault = await page.locator('#fullPreview').evaluate(e => e.toDataURL());
    await page.locator('#backgroundGreen').check();await ready(page);
    const circle = await page.evaluate(() => {
        const full = document.getElementById('fullPreview'), c = full.getContext('2d');
        const pixel = (x, y) => [...c.getImageData(x, y, 1, 1).data];
        const radius = Math.sqrt(3) * 256, inset = 512 - radius;
        const projected = document.createElement('canvas');projected.width = projected.height = 1024;
        const projection = projected.getContext('2d');projection.imageSmoothingEnabled = true;projection.imageSmoothingQuality = 'high';
        projection.drawImage(full, inset, inset, radius * 2, radius * 2, 0, 0, 1024, 1024);
        const expected = projection.getImageData(0, 0, 1024, 1024).data;
        const avatar = document.getElementById('preview').getContext('2d').getImageData(0, 0, 1024, 1024).data;
        let mismatches = 0;
        for (let y = 0; y < 1024; y++) for (let x = 0; x < 1024; x++) {
            if (Math.hypot(x + 0.5 - 512, y + 0.5 - 512) >= 510) continue;
            const i = (y * 1024 + x) * 4;
            for (let k = 0; k < 4; k++) if (expected[i + k] !== avatar[i + k]) mismatches++;
        }
        return { mismatches, outside: pixel(512, 70), ring: pixel(512, 84), photo: pixel(512, 112),
            leftRing: pixel(90, 512), noHexWing: pixel(50, 512), badge: pixel(259, 590), rim: pixel(259, 578) };
    });
    const mint = [226, 239, 229, 255], green = [8, 56, 33, 255], blue = [40, 123, 202, 255];
    assert.equal(circle.mismatches, 0, 'Circular avatar must sample the circle guide from the complete export');
    for (const key of ['outside', 'noHexWing']) assert.deepEqual(circle[key], green, key);
    for (const key of ['ring', 'leftRing', 'rim', 'badge']) assert.deepEqual(circle[key], mint, key);
    assert.deepEqual(circle.photo, blue, 'A circle export has one inward circular band, then the fitted photo');
    assert.equal((await matchesPreview(page, 'profile-pista-circle.png')).filename, 'padelwear-pista-circle-1024x1024.png');

    await page.locator('#shapeHexagon').check();await ready(page);
    assert.equal(await page.locator('#circlePreviewGroup').isHidden(), true);
    assert.equal(await page.locator('#hexPreviewGroup').isVisible(), true);
    assert.equal(await page.locator('#premiumPreview').isVisible(), true);
    const hexagon = await page.evaluate(() => {
        const full = document.getElementById('fullPreview'), c = full.getContext('2d');
        const pixel = (x, y) => [...c.getImageData(x, y, 1, 1).data];
        const composition = c.getImageData(0, 0, 1024, 1024).data;
        const hex = document.getElementById('hexPreview').getContext('2d').getImageData(0, 0, 1024, 1024).data;
        const header = document.createElement('canvas');header.width = header.height = 1024;
        drawSignature(header.getContext('2d'), 1024, 1024);
        const signature = header.getContext('2d').getImageData(0, 0, 1024, 1024).data;
        let hexMismatches = 0, signaturePixels = 0, signatureLeaks = 0, signatureChanged = 0, badgeClipped = 0;
        for (let y = 0; y < 1024; y++) for (let x = 0; x < 1024; x++) {
            const i = (y * 1024 + x) * 4;
            if (Math.max(Math.abs(y - 511.5), Math.sqrt(0.75) * Math.abs(x - 511.5) + Math.abs(y - 511.5) / 2) < 330) for (let k = 0; k < 4; k++) if (hex[i + k] !== composition[i + k]) hexMismatches++;
            if (signature[i + 3] > 0) {
                signaturePixels++;
                // The preview adds a gold border outside the image mask.
                if (hex[i + 3] === 255 && (hex[i] !== 255 || hex[i + 1] !== 181 || hex[i + 2] !== 17)) signatureLeaks++;
                if (signature[i + 3] === 255) for (let k = 0; k < 4; k++) if (signature[i + k] !== composition[i + k]) signatureChanged++;
            }
            if (Math.hypot(x + 0.5 - 282, y + 0.5 - 572) < 117 && (hex[i + 3] !== 255 || hex[i] !== composition[i])) badgeClipped++;
        }
        const alpha = (x, y) => hex[(y * 1024 + x) * 4 + 3];
        const previewBox = document.getElementById('profilePreview').getBoundingClientRect();
        const premiumBox = document.getElementById('premiumPreview').getBoundingClientRect();
        return { hexMismatches, signaturePixels, signatureLeaks, signatureChanged, badgeClipped,
            badgeBottom: previewBox.top + (640 + 178 * 1.449) / 1306 * previewBox.height, premiumTop: premiumBox.top,
            outside: pixel(512, 90), ring: pixel(512, 160), photo: pixel(512, 176), photoWing: pixel(160, 512),
            badge: pixel(282, 470), rim: pixel(282, 458), lowerRing: pixel(512, 860),
            empty: [[5, 512], [1018, 512], [512, 20], [100, 100]].map(([x, y]) => alpha(x, y)),
            filled: [[90, 512], [934, 512], [512, 140]].map(([x, y]) => alpha(x, y)) };
    });
    assert.deepEqual(hexagon.outside, green, 'Hex mode must remove the former circular outline');
    for (const key of ['ring', 'lowerRing']) assert.deepEqual(hexagon[key], [255, 181, 17, 255], key);
    assert.deepEqual(hexagon.rim, mint, 'Gold must stop at the badge');
    for (const key of ['photo', 'photoWing']) assert.deepEqual(hexagon[key], blue, 'Photo must fill the rounded hexagon rather than a circle inside it');
    assert.deepEqual(hexagon.badge, mint);
    assert.deepEqual(hexagon.empty, [0, 0, 0, 0], 'Hex corners must use the rounded Pista mask');
    assert.deepEqual(hexagon.filled, [255, 255, 255]);
    assert.equal(hexagon.hexMismatches, 0, 'Hex avatar must sample the actual export');
    assert.ok(hexagon.signaturePixels > 100, 'The corner signature and contrasting panel must be present');
    assert.equal(hexagon.signatureLeaks, 0, 'The complete signature must disappear from the match avatar mask');
    assert.equal(hexagon.signatureChanged, 0, 'The full composition must retain the corner signature and its panel');
    assert.equal(hexagon.badgeClipped, 0, 'The complete raised badge must survive the rounded hex crop');
    assert.ok(hexagon.badgeBottom < hexagon.premiumTop - 1, 'The badge must clear the simulated native Premium label');
    assert.equal((await matchesPreview(page, 'profile-pista-hexagon.png')).filename, 'padelwear-pista-hexagon-1024x1024.png');

    await page.locator('#resetTheme').click();await ready(page);
    assert.equal(await page.locator('#platformPista').isChecked(), true);
    assert.equal(await page.locator('#shapeHexagon').isChecked(), true, 'Style reset must retain the selected shape');
    assert.equal(await page.locator('#fileName').textContent(), 'platforms.png');
    const hexDefault = await page.locator('#fullPreview').evaluate(e => e.toDataURL());
    assert.notEqual(hexDefault, circleDefault, 'Circle and hexagon selections must produce distinct files');
    await page.locator('#shapeCircle').check();await ready(page);
    assert.equal(await page.locator('#premiumPreview').isHidden(), true);
    assert.equal(await page.locator('#fullPreview').evaluate(e => e.toDataURL()), circleDefault);
    await page.locator('#shapeHexagon').check();await ready(page);
    assert.equal(await page.locator('#fullPreview').evaluate(e => e.toDataURL()), hexDefault);
    await page.setViewportSize({ width: 390, height: 950 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'The selected avatar preview must fit a phone screen');
    await page.locator('#platformPlaytomic').check();await ready(page);
    for (const id of ['pistaShapeOptions', 'hexPreviewGroup']) assert.equal(await page.locator(`#${id}`).isHidden(), true);
    assert.equal(await page.locator('#fullPreview').evaluate(e => e.toDataURL()), playtomic, 'Returning to Playtomic must restore the original composition exactly');
    assert.equal((await matchesPreview(page, 'profile-playtomic-roundtrip.png')).filename, 'padelwear-playtomic-1024x1024.png');
}));

test('Premium includes a thin border in the saved file and Activities, separate from the native match border', async () => withPage(async page => {
    await page.click('.themes > summary');
    await page.check('#ringGreen');
    await page.check('#platformPista');
    assert.equal(await page.isHidden('#ringGold'), true);
    await page.check('#shapeHexagon');
    assert.equal(await page.isChecked('#ringGold'), true);
    await page.setInputFiles('#file', await photo('#287bca', 'premium.png', 'png', 1024, 1024));
    const gold = [255, 181, 17], mint = [226, 239, 229], green = [8, 56, 33];
    for (const [id, color] of [['Gold', gold], ['Green', green], ['Mint', mint]]) {
        await page.check('#ring' + id);await ready(page);
        const { data } = await matchesPreview(page, `premium-${id}.png`);
        const at = y => Array.from(data.subarray((1024 * y + 512) * 4, (1024 * y + 512) * 4 + 3));
        assert.deepEqual(at(145), mint, 'Outer background is unchanged');
        assert.deepEqual(at(165), color);
        assert.deepEqual(at(171), [40, 123, 202], 'The portrait reaches the inner edge');
        const views = await page.evaluate(() => {
            const at = (id, y) => {
                const c = document.getElementById(id);
                return [...c.getContext('2d').getImageData(c.width / 2, y, 1, 1).data].slice(0, 3);
            };
            return [at('activityPreview', 51), at('activityPreview', 55), at('hexPreview', 165),
                at('hexPreview', 140), at('profilePreview', 94)];
        });
        assert.deepEqual(views, [color, [40, 123, 202], color, gold, color]);
        if (id === 'Gold') {
            await page.check('#badgeGreen');await ready(page);
            const dark = await matchesPreview(page, 'premium-gold-green-badge.png');
            const rim = (458 * 1024 + 282) * 4;
            assert.deepEqual([...dark.data.subarray(rim, rim + 3)], green, 'The dark badge also has no gold circle');
            await page.check('#badgeMint');
        }
    }
    await page.check('#platformPlaytomic');
    assert.equal(await page.isHidden('#ringGold'), true);
    assert.equal(await page.isChecked('#ringGreen'), true);
    await page.check('#platformPista');
    assert.equal(await page.isChecked('#ringMint'), true);
    await page.click('#resetTheme');
    assert.equal(await page.isChecked('#ringGold'), true);
    await page.check('#shapeCircle');
    assert.equal(await page.isChecked('#ringMint'), true);
}));

test('only the open profile shows the official name, including with a contrasting panel', async () => withPage(async page => {
    await page.locator('.themes > summary').click();
    await page.check('#platformPista');
    await page.setInputFiles('#file', await photo('#287bca', 'profile.png', 'png', 1024, 1024));
    for (const hex of [false, true]) {
        await page.check(hex ? '#shapeHexagon' : '#shapeCircle');
        for (const theme of ['Mint', 'Green']) {
            await page.check('#showSignature');
            await page.check('#signature' + theme);await ready(page);
            const compare = await page.evaluate(hex => {
                const views = [hex ? 'hexPreview' : 'preview', 'activityPreview', 'profilePreview'];
                const snapshot = id => {
                    const c = document.getElementById(id), copy = document.createElement('canvas');
                    copy.width = c.width;copy.height = c.height;
                    const ctx = copy.getContext('2d');
                    if (!hex && id !== 'profilePreview') {
                        ctx.arc(c.width / 2, c.height / 2, c.width / 2, 0, 2 * Math.PI);ctx.clip();
                    }
                    ctx.drawImage(c, 0, 0);
                    return copy.toDataURL();
                };
                const before = views.map(snapshot);
                document.getElementById('showSignature').click();
                return views.map((id, i) => snapshot(id) === before[i]);
            }, hex);
            assert.deepEqual(compare, [true, true, false], 'Match and Activities must keep identical pixels');
            await ready(page);
        }
    }
}));

test('Pista and Playtomic retain the same subject width inside the circular frame', async () => withPage(async page => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><rect width="1024" height="1024" fill="#287bca"/><rect x="312" width="400" height="1024" fill="#ecbe40"/></svg>';
    await page.setInputFiles('#file', { name: 'stripe.png', mimeType: 'image/png', buffer: await sharp(Buffer.from(svg)).png().toBuffer() });
    for (const [app, diameter] of [['Playtomic', 972], ['Pista', 826]]) {
        await page.check('#platform' + app);await ready(page);
        const { data } = await matchesPreview(page, app + '-stripe.png');
        let stripe = 0, photoWidth = 0;
        for (let x = 0; x < 1024; x++) {
            const i = (512 * 1024 + x) * 4;
            if (data[i] > 190 && data[i + 2] < 100) stripe++;
            if (data[i] < 100 || data[i + 2] < 100) photoWidth++;
        }
        assert.ok(Math.abs(photoWidth - diameter) < 2, 'The ring and import guides stay in place');
        assert.ok(Math.abs(stripe / photoWidth - 400 / 972) < 0.003, 'Square sources should keep the same framing');
    }
}));

test('both Pista shapes preserve the centred photo and original rectangular dimensions', async () => withPage(async page => {
    const config = JSON.parse(readFileSync(configPath, 'utf8'));
    await page.locator('#platformPista').check();
    for (const shape of ['circle', 'hexagon']) {
        await page.locator(shape === 'circle' ? '#shapeCircle' : '#shapeHexagon').check();
        for (const [width, height] of [[800, 1200], [1200, 800], [479, 480]]) {
            const side = Math.min(width, height);
            const marker = (x, y, fill) => `<rect x="${x - 40}" y="${y - 40}" width="80" height="80" fill="${fill}"/>`;
            const source = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#287bca"/>${marker(width / 2, side / 2, '#b040d0')}${marker(width / 2, height / 2, '#30a050')}</svg>`;
            await page.locator('#file').setInputFiles({ name: 'centred.png', mimeType: 'image/png', buffer: await sharp(Buffer.from(source)).png().toBuffer() });await ready(page);
            const id = shape === 'circle' ? 'preview' : 'hexPreview';
            const centre = await page.locator(`#${id}`).evaluate(e => [...e.getContext('2d').getImageData(512, 512, 1, 1).data]);
            assert.deepEqual(centre, [48, 160, 80, 255], `${id} must sample the original image centre`);
            const output = await exportedImage(page, `profile-pista-${shape}-${width}x${height}.png`);
            assert.deepEqual([output.info.width, output.info.height], [width, height], 'The full file must keep its dimensions and proportions');
            assert.equal(output.filename, `padelwear-pista-${shape}-${width}x${height}.png`);
            const pixel = (x, y) => [...output.data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)];
            assert.deepEqual(pixel(Math.floor(width / 2), Math.floor(height / 2)), [48, 160, 80, 255], 'Export must preserve the source centre without recropping the photo');
            assert.deepEqual(pixel(10, height - 10), [226, 239, 229, 255], 'The rectangular file must retain its mint exterior');
            const scale = side / config.canvas, h = config.platforms.pista.shapes[shape].signature;
            const left = (width - side) / 2 + h.x * scale, top = (height - side) / 2 + h.y * scale;
            let cornerLogoPixels = 0;
            for (let y = Math.floor(top); y < Math.ceil(top + 34 * scale); y++) {
                for (let x = Math.floor(left); x < Math.ceil(left + h.width * scale); x++) {
                    if (pixel(x, y).every((value, channel) => value === [8, 56, 33, 255][channel])) cornerLogoPixels++;
                }
            }
            assert.ok(cornerLogoPixels > 0, 'The name follows the lower right of the centred Pista square');
        }
    }
}));

test('switching Pista shapes and apps while encoding cannot publish an obsolete file', async () => withPage(async page => {
    await page.locator('#file').setInputFiles(await photo('#287bca', 'switch-shapes.png', 'png', 1024, 1024));await ready(page);
    await page.evaluate(() => {
        const original = HTMLCanvasElement.prototype.toBlob;
        globalThis.pendingEncodes = [];
        HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
            const job = { ready: false, released: false, blob: null,
                release() { if (this.ready && !this.released) { this.released = true;callback(this.blob); } } };
            pendingEncodes.push(job);
            original.call(this, blob => { job.blob = blob;job.ready = true; }, type, quality);
        };
    });
    await page.locator('#platformPista').check();
    assert.equal(await page.locator('#download').isDisabled(), true);
    await page.locator('#shapeHexagon').check();
    await page.waitForFunction(() => pendingEncodes.length === 1 && pendingEncodes[0].ready);
    await page.evaluate(() => pendingEncodes[0].release());
    assert.equal(await page.locator('#download').isDisabled(), true, 'A completed circle encode must not unlock a hexagon download');
    assert.equal(await page.evaluate(() => exportFile === null), true);
    await page.waitForFunction(() => pendingEncodes.length === 2 && pendingEncodes[1].ready);
    await page.evaluate(() => pendingEncodes[1].release());await ready(page);
    assert.equal((await matchesPreview(page, 'profile-latest-pista-hexagon.png')).filename, 'padelwear-pista-hexagon-1024x1024.png');

    await page.locator('#shapeCircle').check();
    await page.locator('#platformPlaytomic').check();
    await page.waitForFunction(() => pendingEncodes.length === 3 && pendingEncodes[2].ready);
    await page.evaluate(() => pendingEncodes[2].release());
    assert.equal(await page.locator('#download').isDisabled(), true, 'A Pista encode must not unlock a Playtomic download');
    await page.waitForFunction(() => pendingEncodes.length === 4 && pendingEncodes[3].ready);
    await page.evaluate(() => pendingEncodes[3].release());await ready(page);
    assert.equal((await matchesPreview(page, 'profile-latest-playtomic.png')).filename, 'padelwear-playtomic-1024x1024.png');
}));

test('each theme selector updates its own visible colours and the actual download', async () => withPage(async page => {
    await page.locator('.themes > summary').click();
    await page.locator('#file').setInputFiles(await photo('#287bca', 'themes.png', 'png', 1024, 1024));await ready(page);
    const mint = [226, 239, 229, 255], green = [8, 56, 33, 255];
    const cases = [
        { id: 'badgeGreen', badge: green, icon: mint, ring: mint, background: mint, panel: mint, lettering: green },
        { id: 'badgeMint', badge: mint, icon: green, ring: mint, background: mint, panel: mint, lettering: green },
        { id: 'ringGreen', badge: mint, icon: green, ring: green, background: mint, panel: mint, lettering: green },
        { id: 'backgroundGreen', badge: mint, icon: green, ring: green, background: green, panel: mint, lettering: green },
        { id: 'signatureGreen', badge: mint, icon: green, ring: green, background: green, panel: green, lettering: mint },
    ];
    for (const choice of cases) {
        await page.locator(`#${choice.id}`).check();await ready(page);
        const sample = await page.evaluate(({ icon, lettering }) => {
            const c = document.getElementById('fullPreview').getContext('2d');
            const pixel = (x, y) => [...c.getImageData(x, y, 1, 1).data];
            const data = c.getImageData(0, 0, 1024, 1024).data;
            let iconPixels = 0, letteringPixels = 0;
            for (let y = 668; y < 868; y++) for (let x = 156; x < 356; x++) {
                if (Math.hypot(x + 0.5 - 256, y + 0.5 - 768) > 100) continue;
                const i = (y * 1024 + x) * 4;
                if (icon.every((value, channel) => data[i + channel] === value)) iconPixels++;
            }
            for (let y = 957; y < 991; y++) for (let x = 804; x < 1002; x++) {
                const i = (y * 1024 + x) * 4;
                if (lettering.every((value, channel) => data[i + channel] === value)) letteringPixels++;
            }
            return { badge: pixel(256, 647), ring: pixel(512, 20), rim: pixel(256, 635),
                background: pixel(10, 1000), panel: pixel(800, 970), portrait: pixel(512, 512), iconPixels, letteringPixels };
        }, { icon: choice.icon, lettering: choice.lettering });
        for (const key of ['badge', 'ring', 'background', 'panel']) assert.deepEqual(sample[key], choice[key], `${choice.id}: ${key}`);
        assert.deepEqual(sample.rim, choice.ring, 'The badge rim should match the selected ring colour');
        assert.deepEqual(sample.portrait, [40, 123, 202, 255], 'Styling must not change photo content or framing');
        assert.ok(sample.iconPixels > 100, 'The badge symbol must contrast with its selected background');
        assert.ok(sample.letteringPixels > 100, 'The corner lettering must contrast with its own background');
        await matchesPreview(page, `profile-theme-${choice.id}.png`);
    }
}));

test('signature and outline switches are reversible and style reset keeps the selected photo', async () => withPage(async page => {
    await page.locator('.themes > summary').click();
    await page.locator('#file').setInputFiles(await photo('#287bca', 'keep-this-photo.png', 'png', 1024, 1024));await ready(page);
    const initial = await page.locator('#fullPreview').evaluate(e => e.toDataURL());
    for (const id of ['badgeGreen', 'ringGreen', 'backgroundGreen']) { await page.locator(`#${id}`).check();await ready(page); }
    await page.locator('#showSignature').uncheck();await ready(page);
    await page.locator('#showOutline').uncheck();await ready(page);
    const hidden = await page.evaluate(() => {
        const c = document.getElementById('fullPreview').getContext('2d');
        const corner = c.getImageData(796, 949, 214, 50).data;
        let strayPixels = 0;
        for (let i = 0; i < corner.length; i += 4) {
            if (corner[i] !== 8 || corner[i + 1] !== 56 || corner[i + 2] !== 33 || corner[i + 3] !== 255) strayPixels++;
        }
        return { strayPixels, outerEdge: [...c.getImageData(512, 1, 1, 1).data] };
    });
    assert.equal(hidden.strayPixels, 0, 'Hiding the signature must remove its lettering and contrasting panel');
    assert.deepEqual(hidden.outerEdge, [8, 56, 33, 255], 'Hiding the fine outline must leave the plain selected ring colour');
    await matchesPreview(page, 'profile-theme-hidden-options.png');
    await page.locator('#resetTheme').click();await ready(page);
    for (const id of ['badgeMint', 'ringMint', 'backgroundMint', 'signatureMint', 'showSignature', 'showOutline']) {
        assert.equal(await page.locator(`#${id}`).isChecked(), true, `${id} should return to its default`);
    }
    assert.equal(await page.locator('#fileName').textContent(), 'keep-this-photo.png');
    assert.equal(await page.locator('#fullPreview').evaluate(e => e.toDataURL()), initial, 'Reset must restore the original style without replacing the photo');
    await matchesPreview(page, 'profile-theme-reset.png');
}));

test('rapid style changes and a decoding replacement cannot publish an obsolete export', async () => withPage(async page => {
    await page.locator('.themes > summary').click();
    await page.locator('#file').setInputFiles(await photo('#287bca', 'first-style.png', 'png', 1024, 1024));await ready(page);
    await page.evaluate(() => {
        const original = HTMLCanvasElement.prototype.toBlob;
        globalThis.pendingEncodes = [];
        HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
            const job = { ready: false, released: false, blob: null,
                release() { if (this.ready && !this.released) { this.released = true;callback(this.blob); } } };
            pendingEncodes.push(job);
            original.call(this, blob => { job.blob = blob;job.ready = true; }, type, quality);
        };
    });
    await page.locator('#badgeGreen').check();
    assert.equal(await page.locator('#download').isDisabled(), true);
    await page.locator('#ringGreen').check();
    await page.waitForFunction(() => pendingEncodes.length === 1 && pendingEncodes[0].ready);
    await page.evaluate(() => pendingEncodes[0].release());
    assert.equal(await page.locator('#download').isDisabled(), true, 'A stale completion must not unlock download');
    assert.equal(await page.evaluate(() => exportFile === null), true);
    await page.waitForFunction(() => pendingEncodes.length === 2 && pendingEncodes[1].ready);
    await page.evaluate(() => pendingEncodes[1].release());await ready(page);
    await matchesPreview(page, 'profile-theme-latest-style.png');

    await page.locator('#backgroundGreen').check();
    await page.waitForFunction(() => pendingEncodes.length === 3 && pendingEncodes[2].ready);
    await page.evaluate(() => {
        const original = Image.prototype.decode;
        Image.prototype.decode = async function () {
            await new Promise(resolve => { globalThis.releaseReplacement = resolve; });
            return original.call(this);
        };
    });
    await page.locator('#file').setInputFiles(await photo('#ff0000', 'replacement.png', 'png', 1024, 1024));
    await page.locator('#signatureGreen').check();
    await page.evaluate(() => pendingEncodes[2].release());
    assert.equal(await page.locator('#download').isDisabled(), true, 'An old photo export must not escape while a replacement decodes');
    assert.equal(await page.evaluate(() => exportFile === null), true);
    const previousJobs = await page.evaluate(() => pendingEncodes.length);
    await page.evaluate(() => releaseReplacement());
    await page.waitForFunction(count => pendingEncodes.length > count && pendingEncodes.at(-1).ready, previousJobs);
    await page.evaluate(() => pendingEncodes.at(-1).release());await ready(page);
    await page.evaluate(() => pendingEncodes.forEach(job => job.release()));
    assert.equal(await page.locator('#fileName').textContent(), 'replacement.png');
    const latest = await matchesPreview(page, 'profile-theme-latest-photo.png');
    const pixel = (x, y) => [...latest.data.subarray((y * latest.info.width + x) * 4, (y * latest.info.width + x) * 4 + 4)];
    assert.deepEqual(pixel(512, 512), [255, 0, 0, 255], 'The newest photo must survive style changes during decoding');
    assert.deepEqual(pixel(10, 1000), [8, 56, 33, 255], 'The latest background choice must reach the download');
    assert.deepEqual(pixel(256, 647), [8, 56, 33, 255], 'The latest badge choice must reach the download');
}));

test('the ring follows the avatar and the dark signature sits on mint outside the circle', async () => withPage(async page => {
    await page.locator('#file').setInputFiles(await photo('#287bca', 'flat.png'));
    await ready(page);
    const pixels = await page.evaluate(() => {
        const fullCanvas = document.getElementById('fullPreview');
        const avatar = document.getElementById('preview').getContext('2d').getImageData(0, 0, 1024, 1024).data;
        const projected = document.createElement('canvas');projected.width = projected.height = 1024;
        const side = Math.min(fullCanvas.width, fullCanvas.height);
        const projection = projected.getContext('2d');projection.imageSmoothingEnabled = true;projection.imageSmoothingQuality = 'high';
        projection.drawImage(fullCanvas, (fullCanvas.width - side) / 2, 0, side, side, 0, 0, 1024, 1024);
        const expected = projected.getContext('2d').getImageData(0, 0, 1024, 1024).data;
        const header = document.createElement('canvas');header.width = header.height = 1024;
        drawSignature(header.getContext('2d'), 1024, 1024);
        const onlyHeader = header.getContext('2d').getImageData(0, 0, 1024, 1024).data;
        let mismatches = 0, signatureLeaks = 0, visibleWordmark = 0;
        for (let y = 0; y < 1024; y++) for (let x = 0; x < 1024; x++) {
            const i = (y * 1024 + x) * 4;
            const radius = Math.hypot(x + 0.5 - 512, y + 0.5 - 512);
            for (let k = 0; k < 4; k++) if (expected[i + k] !== avatar[i + k]) mismatches++;
            // Include the lettering's anti-aliased edges when checking that
            // the entire signature disappears in the circular avatar.
            if (onlyHeader[i + 3] !== 0 && radius < 512) signatureLeaks++;
            if (onlyHeader[i] === 8 && onlyHeader[i + 1] === 56 && onlyHeader[i + 2] === 33 && onlyHeader[i + 3] === 255) {
                visibleWordmark++;
            }
        }
        const pixel = (x, y) => [...avatar.slice((y * 1024 + x) * 4, (y * 1024 + x) * 4 + 4)];
        let white = 0;
        for (let i = 0; i < avatar.length; i += 4) if (avatar[i] === 255 && avatar[i + 1] === 255 && avatar[i + 2] === 255) white++;
        const full = fullCanvas.getContext('2d').getImageData(0, 0, fullCanvas.width, fullCanvas.height).data;
        let actualWordmark = 0;
        // This landscape's bottom-right signature sits wholly right of the avatar
        // crop, so no dark ring or badge pixel can impersonate missing lettering.
        for (let y = Math.floor(side * 945 / 1024); y < side; y++) for (let x = Math.ceil((fullCanvas.width + side) / 2); x < fullCanvas.width; x++) {
            const i = (y * fullCanvas.width + x) * 4;
            if (full[i] === 8 && full[i + 1] === 56 && full[i + 2] === 33) actualWordmark++;
        }
        const backgroundIndex = (Math.floor(side * 970 / 1024) * fullCanvas.width + fullCanvas.width - Math.floor(side * 224 / 1024)) * 4;
        return { mismatches, signatureLeaks, visibleWordmark, actualWordmark,
            signatureBackground: [...full.slice(backgroundIndex, backgroundIndex + 4)],
            standaloneBackgroundAlpha: onlyHeader[(970 * 1024 + 800) * 4 + 3],
            topPhoto: pixel(512, 60), white,
            innerPhoto: [[512, 28], [28, 512]].map(([x, y]) => pixel(x, y)),
            badgeExterior: pixel(256, 628),
            outerOutline: [[512, 1], [1, 512], [1022, 512], [512, 1022]].map(([x, y]) => pixel(x, y)),
            disc: pixel(256, 647), rim: pixel(256, 635),
            edge: [[512, 0], [0, 512], [1023, 512], [512, 1023]].map(([x, y]) => pixel(x, y)),
            ring: [[512, 20], [20, 512], [1003, 512], [512, 1003]].map(([x, y]) => pixel(x, y)) };
    });
    assert.equal(pixels.mismatches, 0, 'The avatar must be the upper-center square projected from the complete image');
    assert.equal(pixels.signatureLeaks, 0, 'The complete signature must stay outside the circular crop');
    assert.ok(pixels.visibleWordmark > 100, 'The signature must contain dark green brand lettering');
    assert.ok(pixels.actualWordmark > 100, 'The dark green lettering must be included in the actual composition');
    assert.equal(pixels.standaloneBackgroundAlpha, 0, 'The signature must not draw a separate card behind the logo');
    assert.deepEqual(pixels.signatureBackground, [226, 239, 229, 255], 'Mint must continue behind the logo with no dark rectangular card');
    assert.deepEqual(pixels.topPhoto, [40, 123, 202, 255], 'The photo immediately below the top ring must remain unobscured');
    for (const pixel of pixels.edge) {
        assert.equal(pixel[3], 255);
        assert.notDeepEqual(pixel.slice(0, 3), [40, 123, 202], 'The ring must meet the avatar edge without a photo gap');
    }
    for (const pixel of pixels.ring) assert.deepEqual(pixel, [226, 239, 229, 255], 'Mint ring has the same thickness on all four sides');
    const near = (pixel, expected, message) => assert.ok(expected.every((value, i) => Math.abs(pixel[i] - value) <= 14), `${message}: ${pixel}`);
    for (const pixel of pixels.innerPhoto) near(pixel, [40, 123, 202], 'The photo must meet the mint ring directly, without a dark inner outline');
    near(pixels.badgeExterior, [40, 123, 202], 'The photo must meet the badge rim directly, without a dark outer outline');
    for (const pixel of pixels.outerOutline) {
        assert.equal(pixel[3], 255);
        assert.ok(pixel[0] > 80 && pixel[0] < 218 && pixel[1] > 140 && pixel[1] < 233 && pixel[2] > 90 && pixel[2] < 223,
            `The thin, softly tinted outer circle outline must remain: ${pixel}`);
    }
    near(pixels.disc, [226, 239, 229], 'The badge is a mint disc');
    near(pixels.rim, [226, 239, 229], 'The badge has a mint rim');
    assert.equal(pixels.white, 0, 'The frame uses mint and dark green only, no white border');
    await page.locator('#file').setInputFiles(await photo({ r: 40, g: 123, b: 202, alpha: 0 }, 'transparent.png'));
    await ready(page);
    assert.equal(await page.evaluate(() => {
        const canvas = document.getElementById('fullPreview');
        const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
        for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return false;
        return true;
    }), true, 'Transparent input must also produce an opaque composition');
}));

test('original dimensions and interior framing survive while mint covers the entire exterior', async () => withPage(async page => {
    await page.locator('.full-file > summary').click();
    for (const orientation of ['portrait', 'square', 'landscape']) {
        await page.locator('#file').setInputFiles(await cropPhoto(orientation));
        await ready(page);
        const sample = await page.evaluate(orientation => {
            const c = document.getElementById('preview').getContext('2d');
            return (orientation === 'portrait' ? [[512, 102], [512, 512], [512, 922]] : [[102, 512], [512, 512], [922, 512]])
                .map(([x, y]) => [...c.getImageData(x, y, 1, 1).data]);
        }, orientation);
        assert.deepEqual(sample, [[176, 64, 208, 255], [48, 160, 80, 255], [32, 192, 208, 255]]);
        const width = orientation === 'landscape' ? 1600 : 1000;
        const height = orientation === 'portrait' ? 1600 : 1000;
        const canvas = await page.locator('#fullPreview').evaluate(e => ({ width: e.width, height: e.height }));
        assert.ok(Math.max(canvas.width, canvas.height) <= 1024);
        assert.ok(Math.abs(canvas.width * height - canvas.height * width) <= Math.max(width, height), 'The full preview must retain the original aspect ratio');
        const download = page.waitForEvent('download');await page.locator('#download').click();
        const target = resolve(evidence, `profile-export-${orientation}.png`);await (await download).saveAs(target);
        const { data, info } = await sharp(target).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        assert.equal(info.width, width);assert.equal(info.height, height);
        const pixel = (x, y) => [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)];
        const mint = [226, 239, 229, 255];
        assert.deepEqual(pixel(70, height - 130), mint, 'Mint must cover the lower-left exterior photo content');
        assert.deepEqual(pixel(width - 90, height - 90), mint, 'Mint must cover the lower-right exterior photo content');
        if (orientation === 'portrait') assert.deepEqual(pixel(500, 1400), mint, 'The portrait area below the avatar must be mint');
        if (orientation === 'landscape') {
            assert.deepEqual(pixel(150, 500), mint);
            assert.deepEqual(pixel(1450, 500), mint);
        }
        const side = Math.min(width, height), radius = side / 2;
        let exteriorLeaks = 0;
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
            // Leave a two-pixel allowance at the anti-aliased circle and the
            // reserved bottom-right signature area. Every other exterior pixel is mint.
            if (Math.hypot(x + 0.5 - width / 2, y + 0.5 - radius) <= radius + 2) continue;
            if (x > width - side / 4 && y > height - side / 10) continue;
            const offset = (y * width + x) * 4;
            if (mint.some((value, channel) => data[offset + channel] !== value)) exteriorLeaks++;
        }
        assert.equal(exteriorLeaks, 0, 'The entire area outside the avatar must be opaque mint, without remnants of the original photo');
    }
    const before = await page.locator('#fullPreview').evaluate(e => e.toDataURL());
    const box = await page.locator('#fullPreview').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();await page.mouse.move(box.x + box.width / 2 + 45, box.y + box.height / 2 + 30);await page.mouse.up();
    await page.locator('#fullPreview').dispatchEvent('keydown', { key: 'ArrowRight', shiftKey: true });
    assert.equal(await page.locator('#fullPreview').evaluate(e => e.toDataURL()), before, 'Pointer and keyboard input must not alter automatic framing');
}));

test('a replacing photo blocks export and failed decoding clears the previous photo', async () => withPage(async page => {
    await page.locator('#file').setInputFiles(await photo('#ff0000', 'first.png'));await ready(page);
    await page.evaluate(() => {
        const original = Image.prototype.decode;
        Image.prototype.decode = async function () {
            await new Promise(resolve => { globalThis.releaseDecode = resolve; });
            return original.call(this);
        };
    });
    await page.locator('#file').setInputFiles({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('invalid image') });
    assert.equal(await page.locator('#download').isDisabled(), true);
    let downloads = 0;page.on('download', () => downloads++);
    await page.evaluate(() => document.getElementById('download').dispatchEvent(new Event('click')));
    assert.equal(downloads, 0);
    await page.evaluate(() => releaseDecode());
    await page.waitForFunction(() => !loading);
    assert.equal(await page.evaluate(() => image === null), true);
    assert.equal(await page.locator('#download').isDisabled(), true);
    assert.match(await page.locator('#status').textContent(), /ouvrir|open/i);
}));

test('a late decode cannot replace a newer selected photo', async () => withPage(async page => {
    await page.evaluate(() => {
        const original = Image.prototype.decode;let first = true;
        Image.prototype.decode = async function () {
            const obsolete = first;
            if (first) { first = false;await new Promise(resolve => { globalThis.releaseDecode = resolve; }); }
            await original.call(this);
            if (obsolete) globalThis.obsoleteDecoded = true;
        };
    });
    await page.locator('#file').setInputFiles(await photo('#ff0000', 'slow.png'));
    assert.equal(await page.locator('#download').isDisabled(), true);
    await page.locator('#file').setInputFiles(await photo('#0000ff', 'latest.png'));await ready(page);
    await page.evaluate(() => releaseDecode());
    await page.waitForFunction(() => globalThis.obsoleteDecoded && image && !loading);
    const pixel = await page.evaluate(() => [...document.getElementById('preview').getContext('2d').getImageData(512, 512, 1, 1).data]);
    assert.deepEqual(pixel, [0, 0, 255, 255]);
}));

test('a camera-size photo keeps its dimensions as JPEG and an oversized one keeps its proportions', async () => withPage(async page => {
    for (const [width, height, name] of [[2600, 1800, 'camera'], [5200, 3300, 'oversized']]) {
        await page.locator('#file').setInputFiles(await photo('#287bca', `${name}.jpg`, 'jpeg', width, height));
        await ready(page);
        assert.equal(/réduite/.test(await page.locator('#status').textContent()), name === 'oversized', 'Only a reduced photo is announced as reduced');
        const download = page.waitForEvent('download');await page.locator('#download').click();
        const saved = await download;
        assert.match(saved.suggestedFilename(), /\.jpg$/);
        const target = resolve(evidence, `profile-export-${name}.jpg`);await saved.saveAs(target);
        const info = await sharp(target).metadata();
        assert.equal(info.format, 'jpeg');
        if (name === 'camera') {
            assert.deepEqual([info.width, info.height], [width, height]);
        } else {
            assert.ok(info.width * info.height <= 16777216, 'Stay within the canvas area every browser accepts');
            assert.ok(info.width > 5000, 'Reduce no more than needed');
            assert.ok(Math.abs(info.width / info.height - width / height) < 0.001, 'Same proportions, so the same avatar crop');
        }
    }
}));

test('an iPhone opens the share sheet with the prepared image instead of downloading', async () => withPage(async page => {
    assert.equal(await page.locator('#downloadLabel').textContent(), 'Enregistrer la photo');
    await page.locator('#file').setInputFiles(await photo('#287bca', 'phone.png'));
    await ready(page);
    let downloads = 0;page.on('download', () => downloads++);
    await page.locator('#download').click();
    await page.waitForFunction(() => globalThis.shared);
    assert.deepEqual(await page.evaluate(() => shared), [{ name: 'padelwear-playtomic-1600x1000.png', type: 'image/png' }]);
    assert.equal(downloads, 0);
    // Closing the sheet keeps the photo ready; a refused share falls back to a download.
    await page.evaluate(() => { navigator.share = async () => { throw new DOMException('closed', 'AbortError'); }; });
    await page.locator('#download').click();
    await page.waitForFunction(() => !document.getElementById('download').disabled);
    assert.equal(downloads, 0);
    await page.evaluate(() => { navigator.share = async () => { throw new DOMException('refused', 'NotAllowedError'); }; });
    const download = page.waitForEvent('download');await page.locator('#download').click();
    assert.equal((await download).suggestedFilename(), 'padelwear-playtomic-1600x1000.png');
}, {
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    viewport: { width: 390, height: 844 }, hasTouch: true,
    init: () => {
        navigator.canShare = data => Boolean(data && data.files && data.files.length === 1);
        navigator.share = async data => { globalThis.shared = data.files.map(file => ({ name: file.name, type: file.type })); };
    },
}));

test('the finished file is shown as a saveable image and the export canvas is released', async () => withPage(async page => {
    await page.locator('.full-file > summary').click();
    await page.locator('.themes > summary').click();
    const state = () => page.evaluate(() => {
        const result = document.getElementById('result');
        return { hidden: result.hidden, blob: result.src.startsWith('blob:'), width: result.naturalWidth, height: result.naturalHeight,
            box: JSON.stringify(result.getBoundingClientRect()) === JSON.stringify(document.getElementById('fullPreview').getBoundingClientRect()),
            canvas: [output.width, output.height], hint: document.getElementById('holdHint').hidden };
    });
    assert.equal((await state()).hidden, true, 'No image before a photo is chosen');
    await page.locator('#file').setInputFiles(await photo('#287bca', 'result.jpg', 'jpeg', 1600, 1000));await ready(page);
    await page.waitForFunction(() => !document.getElementById('result').hidden);
    assert.deepEqual(await state(), { hidden: false, blob: true, width: 1600, height: 1000, box: true, canvas: [0, 0], hint: true },
        'The image is the export itself, exactly over its preview; the full-size canvas holds no memory');
    // The image is the same bytes as the download.
    const shown = await page.evaluate(async () => [...new Uint8Array(await (await fetch(document.getElementById('result').src)).arrayBuffer())]);
    const download = page.waitForEvent('download');await page.locator('#download').click();
    const target = resolve(evidence, 'profile-result-image.jpg');await (await download).saveAs(target);
    assert.equal(Buffer.compare(Buffer.from(shown), readFileSync(target)), 0);
    await page.evaluate(() => {
        const original = HTMLCanvasElement.prototype.toBlob;
        HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
            original.call(this, blob => { globalThis.releaseEncode = () => callback(blob); }, type, quality);
        };
    });
    await page.locator('#ringGreen').check();
    await page.waitForFunction(() => globalThis.releaseEncode);
    assert.equal((await state()).hidden, true, 'A previous style must not stay saveable while the new one is prepared');
    await page.evaluate(() => releaseEncode());await ready(page);
    await page.waitForFunction(() => !document.getElementById('result').hidden);
    assert.deepEqual((await state()).canvas, [0, 0]);
}));

test('a touch device is told it can press and hold the image', async () => withPage(async page => {
    assert.equal(await page.evaluate(() => matchMedia('(pointer:coarse)').matches), true);
    assert.equal(await page.locator('#holdHint').isHidden(), true);
    await page.locator('#file').setInputFiles(await photo('#287bca', 'touch.png'));await ready(page);
    await page.waitForFunction(() => !document.getElementById('holdHint').hidden);
    assert.equal(await page.locator('#result').isVisible(), false);
    await page.locator('.full-file > summary').click();
    assert.equal(await page.locator('#result').isVisible(), true);
    assert.equal(await page.locator('#holdHint').isVisible(), true);
    assert.equal(await page.locator('#holdHint').textContent(), 'Ou maintenez le doigt sur l’image pour l’enregistrer.');
    await page.locator('#file').setInputFiles({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('invalid image') });
    await page.waitForFunction(() => /ouvrir/.test(document.getElementById('status').textContent));
    assert.equal(await page.locator('#holdHint').isHidden(), true);
    assert.equal(await page.locator('#result').isHidden(), true);
}, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }));

test('a phone reads in the order it is used and a desktop keeps two columns', async () => withPage(async page => {
    const picker = page.locator('.pick');
    const preview = page.locator('.previews');
    const desktopPicker = await picker.boundingBox();
    const desktopPreview = await preview.boundingBox();
    assert.equal(desktopPicker.y, desktopPreview.y);
    assert.ok(desktopPicker.x + desktopPicker.width <= desktopPreview.x);
    await page.setViewportSize({ width: 390, height: 844 });
    const phonePicker = await picker.boundingBox();
    assert.ok(phonePicker.y + phonePicker.height <= (await preview.boundingBox()).y);
    const platforms = await page.locator('.platform-selector').first().boundingBox();
    assert.ok(platforms.y + platforms.height <= 844, 'The picker and platform choices fit on the first phone screen');
}));

const photoStrings = JSON.parse(readFileSync(resolve(root, 'strings.json'), 'utf8'));
for (const language of Object.keys(photoStrings)) {
    test(`the ${language} editor exports with localized controls and runtime feedback`, async () => withPage(async page => {
        const { page: labels, runtime } = photoStrings[language];
        assert.equal(await page.locator('html').getAttribute('lang'), language);
        assert.equal(await page.locator('h1').innerText(), labels.heading);
        assert.equal(await page.getByRole('button', { name: labels.pick_button, exact: true }).isVisible(), true);
        assert.equal(await page.locator('.drop-hint').isVisible(), false);
        const positions = page.getByRole('group', { name: labels.position_legend });
        for (const label of [labels.position_left, labels.position_center, labels.position_right]) {
            assert.equal(await positions.getByRole('radio', { name: label, exact: true }).isVisible(), true);
        }
        const sizes = page.getByRole('group', { name: labels.size_legend });
        for (const label of [labels.size_small, labels.size_medium, labels.size_large]) {
            assert.equal(await sizes.getByRole('radio', { name: label, exact: true }).isVisible(), true);
        }
        assert.equal(await page.locator('#downloadLabel').textContent(), runtime.download);
        await page.setViewportSize({ width: 320, height: 844 });
        await page.locator('.themes > summary').click();
        const overflow = await page.locator('.theme-group .theme-choice span').evaluateAll(labels =>
            labels.filter(s => s.scrollWidth > s.clientWidth).map(s => s.textContent));
        assert.deepEqual(overflow, [], 'The badge, frame and app name colours must fit their controls');
        await page.check('#platformPista');
        await page.check('#shapeHexagon');
        assert.equal(await page.getByRole('radio', { name: labels.gold, exact: true }).isChecked(), true);
        for (const width of [320, 425, 1224]) {
            await page.setViewportSize({ width, height: 844 });
            assert.deepEqual(await page.locator('.theme-group .theme-choice span').evaluateAll(labels =>
                labels.filter(s => s.scrollWidth > s.clientWidth).map(s => s.textContent)), []);
        }
        await page.check('#platformPlaytomic');
        await page.locator('.themes > summary').click();
        await page.setViewportSize({ width: 390, height: 844 });
        await page.locator('#file').setInputFiles(await photo('#287bca', 'court.png'));
        await ready(page);
        assert.equal(await page.locator('#status').textContent(), runtime.status_ready);
        assert.equal(await page.getByRole('button', { name: labels.pick_replace, exact: true }).isVisible(), true);
        await page.locator('#platformPista').check();
        await page.locator('#shapeHexagon').check();
        await ready(page);
        assert.equal(await page.locator('#profileTitle').textContent(), runtime.title_pista_hexagon);
        assert.equal(await page.locator('#preview').getAttribute('aria-label'), runtime.circle_alt.replace('{app}', 'Pista'));
        const download = page.waitForEvent('download');
        await page.locator('#download').click();
        assert.equal((await download).suggestedFilename(), 'padelwear-pista-hexagon-1600x1000.png');
        assert.equal(await page.locator('#status').textContent(), runtime.status_downloaded);
    }, { language, locale: 'fr-CH', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }));
}

test('the English page has the same builder with its own wording', async () => withPage(async page => {
    assert.equal(await page.evaluate(() => document.documentElement.lang), 'en');
    assert.equal(await page.title(), 'PadelWear Tracker · Playtomic and Pista profile photo');
    assert.equal(await page.locator('#status').textContent(), '');
    assert.equal(await page.locator('#downloadLabel').textContent(), 'Download the photo');
    assert.doesNotMatch(await page.locator('body').innerText(), /Choisir|Télécharger|Menthe|\{\{|\{brand\}|\{app\}/);
    await page.locator('#file').setInputFiles(await photo('#287bca', 'english.png'));await ready(page);
    assert.equal(await page.locator('#status').textContent(), 'Your photo is ready.');
    await page.locator('#platformPista').check();await page.locator('#shapeHexagon').check();await ready(page);
    assert.equal(await page.locator('#profileTitle').textContent(), 'In Pista · Hexagon');
    assert.equal(await page.locator('#preview').getAttribute('aria-label'), 'Circular preview of the automatic framing for Pista.');
    assert.match(await page.locator('.notes').innerText(), /not affiliated with or endorsed by Playtomic or Pista/);
    const download = page.waitForEvent('download');await page.locator('#download').click();
    assert.equal((await download).suggestedFilename(), 'padelwear-pista-hexagon-1600x1000.png');
    assert.equal(await page.locator('#status').textContent(), 'Photo downloaded.');
}, { language: 'en' }));
