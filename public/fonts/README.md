# Locally hosted application fonts

Inter Tight is the existing theme's body/control family; Sora is its heading
family. Both variable fonts are served locally, with `font-display: swap` and
their original SIL Open Font License files alongside them. No Google Fonts
request is needed at runtime.

Sources, downloaded 2026-12-03:

- https://github.com/google/fonts/tree/main/ofl/intertight
- https://github.com/google/fonts/tree/main/ofl/sora

Original `InterTight[wght].ttf` and `Sora[wght].ttf` files were converted to WOFF2
with FontTools' existing WOFF2 encoder, retaining all glyphs and variable weight
axes (Inter Tight 100–900; Sora 100–800). No runtime dependency was added.

`src/theme/mantine_theme.ts` owns font stacks. `src/global/typography.scss` loads
the faces and applies those theme variables to native text/controls and headings.
Keep the license files when distributing or updating the fonts.
