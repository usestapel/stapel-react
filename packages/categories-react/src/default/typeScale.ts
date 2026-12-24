/**
 * The catalogue page's three type steps — page title, group heading, item — as
 * a visual size apart from the heading level, so the outline stays as it is.
 *
 * Tuned by `--stapel-categories-title-size`, `-group-size`, `-item-size` and
 * the unitless `-title-line`, `-group-line`. Every rule is scoped to the
 * catalogue page: a strip or a pane mounted elsewhere keeps its own size.
 */

export const PAGE_TITLE_CLASS = "stapel-categories-page-title";
export const GROUP_HEADING_CLASS = "stapel-categories-group-heading";
export const CATALOG_CLASS = "stapel-categories-catalog";
export const TYPE_SCALE_STYLE_HREF = "stapel-categories-type";

export function typeScaleCss(): string {
  const tuned = (name: string, fallback: string): string =>
    `var(--stapel-categories-${name},${fallback})`;
  const size = (name: string, token: string, px: number): string =>
    `font-size:${tuned(`${name}-size`, `var(--stapel-font-size-${token},${String(px)}px)`)}`;
  const page = `.${CATALOG_CLASS}`;
  // Two classes, so that antd's `h3.ant-typography` loses.
  return [
    `${page} .${PAGE_TITLE_CLASS}{${size("title", "2xl", 28)};line-height:${tuned("title-line", "1.3")}}`,
    `${page} .${GROUP_HEADING_CLASS}{${size("group", "xl", 22)};line-height:${tuned("group-line", "1.35")}}`,
    `${page} [data-testid="categories-tree-list"] a,` +
      `${page} [data-testid="categories-carousel-list"] a{${size("item", "md", 16)}}`,
  ].join("\n");
}
