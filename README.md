# PWT Photo Creator

Make a profile photo for Playtomic or Pista with a PadelWear frame. The editor runs in your browser and processes the photo on your device. It also works offline.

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

## Contributions and releases

Create a feature branch from `develop` and open a pull request back to `develop`. Include the regenerated files with changes to the editor. Before merging a release from `develop` into `main`, run the generation check and browser tests. Tag the tested release commit on `main` as `vX.Y.Z`.

The two SVGs under `assets/` are the PadelWear Tracker icon and wordmark. Playtomic and Pista are referenced for profile compatibility.
