---
"@stapel/auth-react": minor
---

The code step no longer depends on the inside of antd's `Input.OTP`: the cells are a row of the skin's own antd inputs, with the same size, look and entry rules on every antd 6. They are named by this package in en/ru/es ("Digit 2 of 6", new copy key `auth.otp.cell`) instead of antd's "OTP Input 2", which antd 6.7 renamed; a test that finds a cell by that label has to change.

What a person can notice against the old field: the cells are one stop for Tab; after a paste or an autofill the focus follows the last digit filled, so a whole code leaves it on the last cell; typing over a digit in the middle keeps the digits after it; Delete clears a digit on the first press; a click on the form label focuses the first cell.

**antd 5 is no longer supported.** The peer range is `>=6.0.0 <7`. This corrects the declaration: alerts of this skin already showed no text on antd 5.20.0, the old floor.

`@tanstack/react-query` is now `^5.52.1`, the first version that can be installed with React 19, and `@stapel/tokens` `>=0.8.0`, which the default skin always imported, is declared as an optional peer.
