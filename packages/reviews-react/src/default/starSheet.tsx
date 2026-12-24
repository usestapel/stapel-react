/**
 * What makes a star row of this skin safe to put inside antd Typography: every
 * `<Rate>` here carries {@link STARS_CLASS} and stands beside a
 * {@link StarSheet}. The `<Rate>` itself stays in the file that draws it, so
 * the interaction census reads the control and not a wrapper.
 *
 * `<Rate>` is a `<ul>` of `<li>`, and Typography styles every list under it:
 * `.ant-typography ul li` gives each item an inline margin and padding (24px a
 * star), the list a bottom margin and a marker. A host that sets a rating into
 * a caption or a person's second line got five stars spread across the block
 * and the text beside them pushed out of it.
 *
 * The sheet takes back exactly those properties, and only under a Typography
 * ancestor, so a row anywhere else is styled by antd and the host alone. The
 * gap between stars (`margin-inline-end`) belongs to the theme and is not
 * touched. The doubled class outranks Typography's own selectors, including a
 * host's raised hash priority, without `!important`.
 */
import { useContext } from "react";
import type { ReactElement } from "react";
import { ConfigProvider } from "antd";

export const STARS_CLASS = "stapel-reviews-stars";

/** The rules, for the Typography class this document actually uses. */
function starsCss(typography: string): string {
  const row = `.${typography} ul.${STARS_CLASS}.${STARS_CLASS}`;
  return (
    `${row}{margin:0;padding:0;list-style:none}` +
    `${row}>li{margin-block:0;margin-inline-start:0;padding:0;list-style:none}`
  );
}

/** The hoisted sheet: one per antd prefix, however many rows mount. */
export function StarSheet(): ReactElement {
  const typography = useContext(ConfigProvider.ConfigContext).getPrefixCls(
    "typography"
  );
  return (
    <style href={`stapel-reviews-stars-${typography}`} precedence="default">
      {starsCss(typography)}
    </style>
  );
}
