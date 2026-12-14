# PWT Photo Creator

**[Try PWT Photo Creator online](https://padelweartracker.com/en/profile-photo/)** · [Français](https://padelweartracker.com/fr/photo-de-profil/) · [Español](https://padelweartracker.com/es/foto-de-perfil/) · [Português](https://padelweartracker.com/pt-pt/foto-de-perfil/) · [Italiano](https://padelweartracker.com/it/foto-profilo/) · [Deutsch](https://padelweartracker.com/de/profilfoto/)

Make a profile photo for Playtomic or Pista with a PadelWear frame. This free, open-source editor runs in your browser without an account. Your photo stays on your device. It also works offline.

![The English editor showing a profile silhouette with the default mint frame and badge](docs/editor-preview.png)

## Use the editor offline

Download the [repository ZIP](https://github.com/PadelWearTracker/pwt-photo-creator/archive/refs/heads/develop.zip) and unzip it, or clone this repository. Open a file from `offline/` in your browser. Choose a photo, select a frame and download the result. Each HTML editor also works on its own.

The round PWT logo starts on the left edge of the frame in **Medium**. Choose **Small**, **Medium** or **Large** and position the badge on the **Left**, at the **Center** or on the **Right**. The official PadelWear Tracker lettering sits at the bottom right, outside the small avatar.

Pista previews show the open profile, match and activities crops. Premium photos include a thin gold border so it also appears in Activities. You can select mint or dark green instead. The Premium label, extra match border and score placeholder are preview guides only. The app’s actual crop can vary by device.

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

**Checks and Pages** runs **Verify** on pull requests and pushes to `develop` and `main`. It does not publish the editor automatically. The official editor is hosted on [padelweartracker.com](https://padelweartracker.com/en/profile-photo/).

[Report security issues privately](https://github.com/PadelWearTracker/pwt-photo-creator/security/advisories/new). Please use synthetic images rather than personal photos in public bug reports.

## Contributions and releases

Create a feature branch from `develop` and open a pull request back to `develop`. Include the regenerated files with changes to the editor. Before merging a release from `develop` into `main`, run the generation check and browser tests. Tag the tested release commit on `main` as `vX.Y.Z`.

## License and brand

The software is distributed under the [MIT license](LICENSE). The [brand notice](BRAND.md) covers the PadelWear name and artwork, including the versions embedded in the exported files. You can use and share the avatars you make with the official editor, including its frame and logo.

PWT Photo Creator is an independent tool. It is not affiliated with or endorsed by Playtomic or Pista.

## More from PadelWear Tracker

Add a scoreboard to your padel videos with [PWT Studio](https://github.com/PadelWearTracker/pwt-studio), our other open-source browser tool. Visit [PadelWear Tracker](https://padelweartracker.com/en/) for the phone and watch apps.
