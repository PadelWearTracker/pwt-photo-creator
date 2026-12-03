# PWT Photo Creator

Make a profile photo for Playtomic or Pista with a PadelWear frame. The editor runs in your browser and processes the photo on your device. It also works offline.

![The English editor previewing a padel racket and ball with a Playtomic frame](docs/editor-preview.png)

## Open the editor

Download or clone this repository. Open a file from `offline/` in your browser, choose a photo, select a frame and download the result. HTML files can also be used individually.

| Language | File |
| --- | --- |
| Français | [Éditeur](offline/padelwear-profile-photo-builder.html) |
| English | [Editor](offline/padelwear-profile-photo-builder.en.html) |
| Español | [Editor](offline/padelwear-profile-photo-builder.es.html) |
| Português | [Editor](offline/padelwear-profile-photo-builder.pt-PT.html) |
| Italiano | [Editor](offline/padelwear-profile-photo-builder.it.html) |
| Deutsch | [Editor](offline/padelwear-profile-photo-builder.de.html) |

Playtomic uses a circular avatar. Pista offers a circle and a rounded hexagon. The export preserves the original aspect ratio and downsizes images above 16,777,216 pixels. PNG inputs up to four million pixels export as PNG. Larger PNGs and other supported photos export as JPEG.

## Build and test

Use Node.js 22 or later. To rebuild the offline kit after changing the source templates, translations, or frame configuration, run these commands from the repository root.

```sh
npm run generate
npm run check
```

For browser tests, install the locked development dependencies and Chromium.

```sh
npm ci
npx playwright install chromium
npm test
```

The tests use synthetic photos and check framing, language-specific controls, downloads, image dimensions and offline operation. Set `PADEL_CHROMIUM_EXECUTABLE` to use an existing compatible Chromium executable. Test output goes to `test-results/` by default.

To build the static GitHub Pages site, run `npm run build:pages`. The output is `dist/index.html` plus the six self-contained editors. Open the index locally or serve the contents of `dist/` under a project subpath.

**Checks and Pages.** Run the checks locally while the repository is private. Once public, the workflow checks pull requests and pushes to `develop` and `main`. At launch, protect both branches with the required `Verify` check, and enable Dependabot alerts, security updates and private vulnerability reporting. To publish from `main`, choose **Settings → Pages → GitHub Actions**, then **Actions → Checks and Pages → Run workflow**, select `main` and check **Publish GitHub Pages**.

## Contributions and releases

Create a feature branch from `develop` and open a pull request back to `develop`. Include the regenerated files with changes to the editor. Before merging a release from `develop` into `main`, run the generation check and browser tests. Tag the tested release commit on `main` as `vX.Y.Z`.

## License and brand

The software is distributed under the [MIT license](LICENSE). The [brand notice](BRAND.md) covers the PadelWear name and artwork, including the versions embedded in the exported files. You can use and share the avatars you make with the official editor, including its frame and logo.

PWT Photo Creator is an independent tool. It is not affiliated with or endorsed by Playtomic or Pista.
