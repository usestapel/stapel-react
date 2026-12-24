---
"@stapel/reviews-react": patch
---

Star rows keep their own spacing inside antd Typography. `<RatingBadge>`, the
review list, the review form and the moderation queue take back the list margin,
padding and marker that Typography gives every `<ul>` and `<li>` under it, so a
rating in a caption or in a person's second line draws as it does anywhere else.
The gap between stars stays the theme's, and a star row outside Typography is
not affected. A host rule that zeroes the margin and padding of
`.ant-rate-star` for this reason can be removed.

Known limits: not checked in Safari or Firefox, on a real phone, with a screen reader, or in a host with a theme of its own.
