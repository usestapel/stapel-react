---
"@stapel/attributes-react": minor
"@stapel/listings-react": minor
---

Upgrade: without a code edit, saving a listing keeps the answers this build cannot draw, `ListingComposerPage` lets out listings it held before, and a photo that is not a CDN reference is not sent. `@stapel/listings-react` needs `@stapel/attributes-react` 0.19.0. What to check:

- **Photos.** `images.refs` must hold references of the form `<type>/<id>`, as `useUploadQueue` in `@stapel/cdn-react` returns them. With a URL, a `blob:` preview or a non-string among them the whole gallery stays out of the save, publishing is blocked until the person presses "Continue without these photos", and `onInvalidImages` gets the values. A host with its own skin has to offer `bag.discardInvalidImages()`. A value the listing already holds is always accepted, and nothing is judged before the listing is in the form. Going on without a photo leaves out the refused values and nothing else: a photo that left the bag was removed and does not come back, and the listing's own photos stay when the bag has never held any. Without a bag the values go from `values.images`.
- **Publishing.** A row that cannot be drawn blocks publishing only when it is required and unanswered, or its rules do not parse. An optional or already answered one does not. `bag.unsupported` lists the types as before; a host that blocks on it itself should read `bag.undrawableBlocking`.
- **Values.** `ListingDraftValues` has two optional members, `storedFeatures` and `storedImages`. A host that rebuilds the object field by field has to carry them, and a `Record<keyof ListingDraftValues, …>` needs the two keys.
- **Copy.** `listings.compose.blocked.unsupported_type` has a new sentence and takes `{features}`; a host override still works without it. New keys: `listings.compose.image_invalid`, `listings.compose.discard_images`, `attributes.undrawable.required`, `.kept`, `.kept_hidden`, `.value` (en, ru, es).

What changed:

- **Kept answers.** `save-draft` replaces the whole `features_draft`. The answer to a row without a `type` was left out of the body and so deleted, and the answer to a type unknown to the build lost every key but `type` and `value`. Both go back exactly as they came on autosave, on Save, on publish and on the publish after a refusal. The same holds for vocabulary rows when no `VocabularyClient` is in scope.
- **Hidden rows and category changes** follow the rule of drawable rows. Hidden by a rule or a blank parent: in the form, not in the body. New category: kept when it asks the same slug, otherwise listed in `droppedOnCategoryChange` and restored by a category that asks for it. A row without a type can send only what is saved: a change whose save has not succeeded by the time the category changes, one in flight included, is listed and restored in the same way, even if that save then succeeds. An answer cleared and saved is not kept.
- **Saving in an effect on `bag.values`** is safe: a save does not change the object. `values.storedFeatures` takes in what was saved on the next answer or category change.
- **A unit without a number** (`convertible_unit` stored with a blank value) counts as unanswered in a row that cannot be drawn, for the notice, the body and publishing alike.
- **The notice** names the row, says that the saved answer stays when it is part of what is sent, and shows it when it can be read; structured data, codes and ids are not printed, nor is a staff-only value. A required row without an answer says why the form cannot be sent from here, and "Take me to the first empty field" reaches it.
- **The "first empty field" button** wraps where its label is wider than the page, for example in Russian at 320px, on every form. Where it fits on one line it keeps its size and place.
- **Screen readers** hear the refusal of a photo once, politely.
- **`@stapel/attributes-react`**: `toFeaturesDto(features, values, { stored, vocabularyClient })`, `readableAnswer`, `carriesAnswer`, `carriedAnswers`, `isBlankAnswer`, `blockingUndrawableFeatures`, `answers` in `RenderabilityOptions`, `stored` on `FeatureFields` and `useFeatureFields`, and optional props on `UnsupportedValueEditor`. `useFeatureFields` blocks its submit by the same narrower rule.
- **`@stapel/listings-react`**: `isListingImageRef`, `invalidListingImages`, `onInvalidImages`, `bag.invalidImages`, `bag.discardInvalidImages`, `bag.undrawableBlocking`, and an optional third argument of `retainKnownFeatureValues` and `droppedFeatureSlugs`. Without that argument the answer to a row without a type counts as dropped, because it cannot be sent.

Known limits:

- A listing seeded from its published half, because the draft read answered 404, has only `type` and `value` for each answer, so extra keys are not there to keep.
- An entry of a type the server itself has retired is read back without its value; there is nothing to keep, and the row counts as unanswered.
- The server judges the kept answer on publish. For a row whose config has no type it may refuse; the refusal is shown at the row.
- `draftPatchFromValues` called directly returns a vocabulary answer whole only with `vocabularyClient: null` in its options. The value itself is kept either way.
- A unit picked without a number and not saved, followed by a category in which the row is of a type unknown to the build, goes out as an answer without a number. Found by reading, not reproduced.
- Not checked against a running backend, only against its source and a mocked wire.
