// Build the profile photo builder from its sources: one validated geometry, the
// localized markup, one stylesheet and one script. No output is written here;
// generate.mjs writes the standalone kit and a host page can embed the parts.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const escapeHtml = value => String(value).replace(/[&<>"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[char]));
// Replacement functions keep `$` sequences in the data literal.
const fill = (template, values) => Object.entries(values)
    .reduce((result, [name, value]) => result.replaceAll(name, () => value), template);

export function loadBuilder(directory = dirname(fileURLToPath(import.meta.url))) {
    const read = name => readFileSync(resolve(directory, name), 'utf8').replaceAll('\r\n', '\n');
    const brandNotice = read('BRAND.md').trim();
    const notices = `${read('LICENSE').trim()}\n\n${brandNotice}`;
    function brandSvg(name) {
        const source = read(name), paths = [...source.matchAll(/<path\b[^>]*\bd="([^"]+)"/g)];
        if (paths.length !== 1) throw new Error(`Expected one canonical path in ${name}.`);
        const box = source.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
        if (!box) throw new Error(`Expected a zero-origin viewBox in ${name}.`);
        return { path: paths[0][1], width: Number(box[1]), height: Number(box[2]) };
    }
    const spec = JSON.parse(read('config.json'));
    // The brand is configuration: a name, a file prefix, two colours and two
    // single-path SVGs. Their source locations stay out of the published spec.
    const { mark_svg, wordmark_svg, ...brand } = spec.brand;
    if (!brand.name || !/^[a-z0-9-]+$/.test(brand.file_prefix)) throw new Error('Expected a brand name and a lowercase file prefix.');
    spec.brand = brand;
    const markSvg = brandSvg(mark_svg), wordmarkSvg = brandSvg(wordmark_svg);
    if (spec.default_platform !== 'playtomic' || spec.platforms.playtomic.circle_scale !== 1 ||
        spec.platforms.playtomic.vertical_align !== 'top') throw new Error('Keep the approved Playtomic framing as the default.');
    const pista = spec.platforms.pista;
    if (Math.abs(pista.circle_scale - Math.sqrt(3) / 2) > 1e-12 || pista.vertical_align !== 'center') {
        throw new Error('Keep the centred Pista import guides.');
    }
    if (pista.default_shape !== 'circle' || pista.hex_corner_radius <= 0) throw new Error('Expected separate circle and rounded-hexagon layouts.');
    pista.hex_points = [[1, 0], [0.5, pista.circle_scale], [-0.5, pista.circle_scale],
        [-1, 0], [-0.5, -pista.circle_scale], [0.5, -pista.circle_scale]];
    const theme = spec.theme, color = name => spec.colors[name];
    const opposite = name => color(name === 'mint' ? 'green' : 'mint');
    for (const key of ['badge', 'ring', 'background', 'signature']) {
        if (!['mint', 'green'].includes(theme[key])) throw new Error(`Invalid ${key} theme.`);
    }
    if (theme.badge_position !== 'right') throw new Error('Keep the lower-right badge as the default.');
    if (theme.badge_size !== 'medium') throw new Error('Keep the medium badge as the default.');
    for (const key of ['show_signature', 'show_outline']) {
        if (typeof theme[key] !== 'boolean') throw new Error(`Expected a boolean ${key}.`);
    }
    spec.mark.path = markSvg.path;
    // Keep the complete canonical logo intact: only uniform scaling and translation
    // are allowed, so its lettering, spacing and icon proportions stay unchanged.
    spec.header.path = wordmarkSvg.path;
    spec.header.scale = spec.header.width / wordmarkSvg.width;
    spec.header.height = wordmarkSvg.height * spec.header.scale;
    const p = spec.photo_circle, r = spec.ring, m = spec.mark, h = spec.header;
    // Normalized geometry for the avatar's square, placed over the full source image.
    if (p.cx !== spec.canvas / 2 || p.cy !== spec.canvas / 2 || p.r !== spec.canvas / 2) {
        throw new Error('The ring must reach the inscribed circle with no external padding.');
    }
    // The mint band meets the photo directly; only the outer crop edge is outlined.
    r.r = p.r - r.width / 2;
    r.outer_edge.r = p.r - r.outer_edge.width / 2;
    // Small uses the original placement. Move larger badges inward along the
    // same ray to keep the rim at the same distance from the frame.
    function prepareBadges(layout, shape, frameScale) {
        const base = layout.badge, hex = shape === 'hexagon';
        const limit = p.r * frameScale - (layout.inset ?? 0);
        const extent = (x, y) => hex ? Math.max(y, pista.circle_scale * x + y / 2) : Math.hypot(x, y);
        const dx = base.cx - p.cx, dy = base.cy - p.cy, distance = extent(dx, dy);
        layout.badges = {};
        for (const size of ['small', 'medium', 'large']) {
            const radius = Math.round(base.r * spec.badge_scales[size]);
            if (!(radius > 0)) throw new Error(`Invalid ${size} badge radius.`);
            const growth = radius - base.r, rim_r = radius + base.rim;
            const cx = Math.round(base.cx - dx * growth / distance);
            const cy = Math.round(base.cy - dy * growth / distance);
            const center_cy = hex ? pista.premium_label_top - rim_r - base.rim : p.cy + Math.floor(distance) - growth;
            const side = extent(cx - p.cx, cy - p.cy), center = center_cy - p.cy;
            if (Math.max(side, center) + rim_r > limit) throw new Error(`The ${size} badge must fit inside the ${shape} frame.`);
            if (!hex && Math.min(side, center) + rim_r <= limit - r.width * frameScale) {
                throw new Error(`The ${size} badge rim must merge with the ring.`);
            }
            if (hex && Math.max(cy, center_cy) + rim_r >= pista.premium_label_top) {
                throw new Error('Keep the Pista badge above the native Premium label.');
            }
            const scale = 2 * radius * m.height_ratio / markSvg.height;
            const mark = { scale, x: cx - markSvg.width * scale / 2, y: cy - markSvg.height * scale / 2 };
            layout.badges[size] = { cx, cy, center_cy, r: radius, rim: base.rim, rim_r, mark };
        }
        // Preserve the default geometry in the exported frame specification.
        layout.badge = layout.badges[theme.badge_size];
    }
    prepareBadges(spec, 'circle', spec.platforms.playtomic.circle_scale);
    const b = spec.badge;
    Object.assign(m, b.mark);
    // The complete wordmark bounding box must stay outside the avatar. The bottom
    // right corner is nearest the circle at this upper-left placement.
    if (h.x < 0 || h.y < 0 || h.width <= 0 ||
        h.x + h.width >= p.cx || h.y + h.height >= p.cy ||
        Math.hypot(p.cx - h.x - h.width, p.cy - h.y - h.height) < p.r + 8) {
        throw new Error('Keep the complete signature at least 8px outside the avatar.');
    }
    // A contrasting signature theme uses a small rounded panel. Validate its full
    // outline too, so even that background disappears in the circular avatar.
    const card = h.card;
    if (card.x < 0 || card.y < 0 || card.radius < 0 ||
        card.radius > Math.min(card.width, card.height) / 2 ||
        card.x + card.width >= p.cx || card.y + card.height >= p.cy ||
        Math.hypot(p.cx - card.x - card.width + card.radius,
            p.cy - card.y - card.height + card.radius) - card.radius < p.r + 8) {
        throw new Error('Keep the signature panel at least 8px outside the avatar.');
    }
    for (const x of [h.x, h.x + h.width]) for (const y of [h.y, h.y + h.height]) {
        const dx = Math.max(card.x + card.radius - x, 0, x - card.x - card.width + card.radius);
        const dy = Math.max(card.y + card.radius - y, 0, y - card.y - card.height + card.radius);
        if (Math.hypot(dx, dy) > card.radius) throw new Error('The wordmark must fit inside its optional panel.');
    }
    // Both platforms use the same upper-left signature, outside their avatar masks.
    for (const shape of ['circle', 'hexagon']) {
        const layout = pista.shapes[shape];
        if (layout.inset <= 0 || layout.inset >= pista.hex_corner_radius) throw new Error('Expected an inward Pista frame margin.');
        prepareBadges(layout, shape, pista.circle_scale);
    }

    // Every language carries the same keys: `page` fills the markup at build
    // time, `runtime` is what the script says later.
    const source = JSON.parse(read('strings.json')), languages = Object.keys(source);
    if (!languages.includes(spec.default_language)) throw new Error('The default language needs its strings.');
    const branded = table => Object.fromEntries(Object.entries(table).map(([key, value]) => [key, value.replaceAll('{brand}', () => brand.name)]));
    const strings = Object.fromEntries(languages.map(language => [language,
        { page: branded(source[language].page), runtime: branded(source[language].runtime) }]));
    const keys = table => Object.keys(table).sort().join();
    for (const language of languages) for (const group of ['page', 'runtime']) {
        if (keys(strings[language][group]) !== keys(strings[spec.default_language][group])) {
            throw new Error(`The ${language} ${group} strings must match the ${spec.default_language} keys.`);
        }
    }
    function localize(template, language) {
        if (!strings[language]) throw new Error(`No strings for ${language}.`);
        const { page, runtime } = strings[language];
        return template.replace(/\{\{(\w+)\}\}/g, (match, key) => {
            const value = page[key] ?? runtime[key];
            if (value === undefined) throw new Error(`Missing string ${key}.`);
            return escapeHtml(value.replaceAll('{app}', () => spec.platforms[spec.default_platform].label));
        });
    }
    const palette = { __GREEN__: spec.colors.green, __MINT__: spec.colors.mint };
    const css = fill(read('src/builder.css'), palette);
    // `<` is escaped so the data can never close an inline script element.
    const data = value => JSON.stringify(value).replaceAll('<', '\\u003c');
    const script = fill(read('src/builder.js'), {
        __PROFILE_SPEC__: data(spec),
        __PROFILE_STRINGS__: data(Object.fromEntries(languages.map(language => [language, strings[language].runtime]))),
    });
    const workspace = language => fill(localize(read('src/workspace.html'), language), { __PROFILE_CANVAS__: String(spec.canvas) });
    const page = language => fill(localize(read('src/page.html'), language), {
        __NOTICES__: notices,
        __LANG__: language, ...palette, __BRAND__: escapeHtml(brand.name),
        __BRAND_MARK_BOX__: `0 0 ${markSvg.width} ${markSvg.height}`, __BRAND_MARK__: markSvg.path,
        __STYLE__: css, __WORKSPACE__: workspace(language), __SCRIPT__: script,
    });

    const exterior = `<path id="profile-background" d="M0 0H${spec.canvas}V${spec.canvas}H0Z M${p.cx - p.r} ${p.cy}a${p.r} ${p.r} 0 1 0 ${2 * p.r} 0a${p.r} ${p.r} 0 1 0 ${-2 * p.r} 0Z" fill="${color(theme.background)}" fill-rule="evenodd"/>`;
    const signature = theme.show_signature ? `<g id="corner-signature">
  ${theme.signature !== theme.background ? `<rect x="${card.x}" y="${card.y}" width="${card.width}" height="${card.height}" rx="${card.radius}" fill="${color(theme.signature)}"/>` : ''}
  <path transform="translate(${h.x} ${h.y}) scale(${h.scale})" d="${h.path}" fill="${opposite(theme.signature)}" fill-rule="evenodd"/>
</g>` : '';
    const circle = (c, radius, attrs) => `<circle cx="${c.cx}" cy="${c.cy}" r="${radius}" ${attrs}/>`;
    // Same order as frame() in the builder: the mint band and rim meet directly,
    // with a subtle outline only around the outer circumference of the avatar.
    const frame = `<g id="mint-contour">
  ${circle(p, r.r, `fill="none" stroke="${color(theme.ring)}" stroke-width="${r.width}"`)}
  ${theme.show_outline ? circle(p, r.outer_edge.r, `fill="none" stroke="${opposite(theme.ring)}" stroke-opacity="${r.outer_edge.opacity}" stroke-width="${r.outer_edge.width}"`) : ''}
</g>
<g id="pwt-badge">
  ${circle(b, b.rim_r, `fill="${color(theme.ring)}"`)}
  ${circle(b, b.r, `fill="${color(theme.badge)}"`)}
  <path transform="translate(${m.x} ${m.y}) scale(${m.scale})" d="${m.path}" fill="${opposite(theme.badge)}" fill-rule="evenodd"/>
</g>`;
    const svg = photo => `<?xml version="1.0" encoding="UTF-8"?>
<!-- Generated by generate.mjs.
${brandNotice}
-->
<svg xmlns="http://www.w3.org/2000/svg" width="${spec.canvas}" height="${spec.canvas}" viewBox="0 0 ${spec.canvas} ${spec.canvas}" role="img" aria-labelledby="title desc">
<title id="title">${escapeHtml(brand.name)} — square reference ${photo ? 'template' : 'overlay'}</title>
<desc id="desc">Normalized square reference using the default Playtomic layout and mint/dark green theme. ${photo ? 'Replace and embed profile-photo.jpg; the portrait uses the same upper-center crop as the builder.' : 'The circular photo opening stays transparent.'} Use the browser builder to choose a Pista circle or rounded hexagon, independent colours and automatic export sizing.</desc>
${photo ? `<rect width="${spec.canvas}" height="${spec.canvas}" fill="${spec.colors.green}"/>
<image href="profile-photo.jpg" width="${spec.canvas}" height="${spec.canvas}" preserveAspectRatio="xMidYMin slice"/>\n` : ''}${exterior}
${signature}
${frame}
</svg>
`;
    return { spec, languages, strings, css, script, workspace, page, frame, svg, notices };
}
