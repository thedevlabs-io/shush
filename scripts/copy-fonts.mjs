// ABOUTME: Copies the two Geist fonts and their licence into dist/fonts, from where the webviews load them.
// ABOUTME: Part of the build, so the fonts stay development dependencies and no binary is in the repo.

import { copyFileSync, mkdirSync } from "node:fs";
import { URL } from "node:url";

const packages = new URL("../node_modules/@fontsource-variable/", import.meta.url);
const target = new URL("../dist/fonts/", import.meta.url);

mkdirSync(target, { recursive: true });
for (const name of ["geist", "geist-mono"]) {
  copyFileSync(
    new URL(`${name}/files/${name}-latin-wght-normal.woff2`, packages),
    new URL(`${name}.woff2`, target)
  );
}
// The same text covers both fonts.
copyFileSync(new URL("geist/LICENSE", packages), new URL("OFL.txt", target));
