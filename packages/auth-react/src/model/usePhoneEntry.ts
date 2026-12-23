/**
 * A phone field for any skin: any common way of writing a number in, one E.164
 * value out, the `+` supplied. No markup; spread {@link PhoneEntry.input} on an
 * `<input>`.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { MaskInsertion, MaskEdit, MaskSpec } from "./maskedEdit.js";
import { useMaskedInput } from "./useMaskedInput.js";
import type { MaskedInputBinding } from "./useMaskedInput.js";
import { usePrefixCountry } from "./usePrefixCountry.js";
import type { PhoneCountry } from "@stapel/core/phone";
import {
  callingCodeOf,
  dialDigits,
  digitsOf,
  foreignNumber,
  formatPhoneDigits,
  hasPlus,
  isSharedCode,
  phoneCountry,
  phoneDigitsToE164,
  isKnownPhone,
  mayLackPlus,
  pastedDigits,
  phoneProblem,
  readBareDigits,
  readPhoneDigits,
} from "./phoneNumber.js";

export interface PhoneEntryOptions {
  /** ISO 3166-1 alpha-2 country national input is read in; `null` for none. See `usePhoneCountry`. */
  readonly country: string | null;
  /** The E.164 value; `""` or absent while no number is entered. */
  readonly value?: string | undefined;
  readonly onChange?: ((e164: string, note: PhoneNote) => void) | undefined;
}

export interface PhoneNote {
  /**
   * The number is refused, and the digits were entered without a `+` that
   * another country's number would need: advise that, not "too many digits".
   */
  readonly mayLackPlus: boolean;
  /** {@link PhoneEntry.suggestion} is being made. */
  readonly suggested: boolean;
}

export interface PhoneEntry {
  readonly input: MaskedInputBinding & {
    readonly type: "tel";
    readonly inputMode: "tel";
    readonly autoComplete: "tel";
    readonly dir: "ltr";
  };
  /** Country of the number entered so far, `null` while ambiguous. */
  readonly country: string | null;
  /**
   * The country for a flag: the default one while national digits are being
   * entered; else {@link PhoneEntry.country} once the digits name one, else the
   * prefix's by `@stapel/core/phone` (`+76` is `KZ`), where a shared code gives
   * {@link PhoneEntryOptions.country} if it is one of the code's.
   * `null` for none (draw a globe); `undefined` unless the runtime has
   * `phone.flag`.
   */
  readonly prefixCountry: PhoneCountry | null | undefined;
  /** Only the dial code is shown. */
  readonly empty: boolean;
  /**
   * The last time an edit changed the dial code: say it aloud and visibly.
   * `null` until then, once a {@link suggestion} is made and when the host sets
   * another value; a new object for every change.
   */
  readonly switched: PhoneSwitch | null;
  /**
   * The digits were read, or refused, in the default country and would be a
   * number of another one after a `+`. Ask; nothing changes until `accept` is
   * called.
   */
  readonly suggestion: PhoneSuggestion | null;
}

export interface PhoneSuggestion {
  readonly e164: string;
  /** The number as the field would show it. */
  readonly formatted: string;
  /** Take the number, as if it had been entered with its `+`. */
  readonly accept: () => void;
}

export interface PhoneSwitch {
  /** ISO country, `null` where the dial code is shared and the number is still being typed. */
  readonly country: string | null;
  /** The dial code with its `+`. */
  readonly dialCode: string;
}

/**
 * What was entered without a `+`, kept beside the digits it was read as. Every
 * keystroke reads the whole entry again: reading the previous result instead
 * would mistake its digits for typed ones.
 */
export interface BareEntry {
  readonly entered: string;
  /** The country it is read in; `null` after the dial code was removed. */
  readonly country: string | null;
  /** The reading, by which the entry is recognised as still current. */
  readonly raw: string;
}

const EXTENSION = /[\p{L}#;]/u;

/** The entry behind `raw`, or undefined when its digits are final as they stand. */
function entryOf(raw: string, country: string | null, last: BareEntry | null): BareEntry | undefined {
  if (last?.raw === raw) return last;
  // Digits after a typed `+` stay international down to the last one.
  if (last !== null && last.country === null && raw !== "") return { entered: raw, country: null, raw };
  const dial = dialDigits(country);
  if (raw === "" || raw === dial) return { entered: "", country: raw === "" ? null : country, raw };
  // An edit inside an entry that is shown as it was entered.
  if (last === null || last.raw !== dialDigits(last.country) + last.entered) return undefined;
  const lead = dialDigits(last.country);
  return raw.startsWith(lead) ? { ...last, entered: raw.slice(lead.length), raw } : undefined;
}

export interface PhoneEdit extends MaskEdit {
  readonly entry: BareEntry | null;
}

/** Digits put into the field, typed or pasted. `null` ignores them. */
export function insertPhone(
  country: string | null,
  insertion: MaskInsertion,
  last: BareEntry | null
): PhoneEdit | null {
  const { raw, start, end, text, typed, whole } = insertion;
  const dial = dialDigits(country);
  // The dial code after a typed `+` is the person's own: what follows is not national.
  const explicit = last?.raw === raw && last.country === null;
  const fresh = whole || (raw === dial && start === end && !explicit);
  const digits = typed ? digitsOf(text) : pastedDigits(text, country);
  if (digits === "") {
    if (!hasPlus(text)) return null;
    // A `+` typed by habit opens an international number.
    if (fresh) return { raw: "", caret: 0, entry: { entered: "", country: null, raw: "" } };
    // Put before digits that are no number of the country, it makes them one abroad.
    const bare = entryOf(raw, country, last);
    const lead = dialDigits(bare?.country ?? null);
    const before = start === end && start <= lead.length && lead !== "";
    if (bare === undefined || !before || isKnownPhone(`+${raw}`)) return null;
    // A trunk prefix is out of sight: it comes back only for digits that are refused anyway.
    if (raw !== lead + bare.entered && phoneProblem(`+${raw}`) !== "too_long") return null;
    const read = readPhoneDigits(`+${bare.entered}`, null);
    return { raw: read, caret: 0, entry: { entered: read, country: null, raw: read } };
  }
  if (!typed) {
    const read = readPhoneDigits(text, country);
    if (hasPlus(text)) {
      return { raw: read, caret: read.length, entry: { entered: read, country: null, raw: read } };
    }
    if (fresh || raw === "" || isKnownPhone(`+${read}`)) {
      return { raw: read, caret: read.length, entry: { entered: digits, country, raw: read } };
    }
  }
  const entry = fresh ? { entered: "", country, raw: dial } : entryOf(raw, country, last);
  const plain = fresh ? dial + digits : raw.slice(0, start) + digits + raw.slice(end);
  const after = fresh ? 0 : raw.length - end;
  const done = (next: string, kept: BareEntry | null): PhoneEdit => ({
    raw: next,
    caret: Math.max(0, next.length - after),
    entry: kept,
  });
  if (entry === undefined) return done(plain, null);

  const lead = dialDigits(entry.country);
  let entered: string;
  if (after === 0 && start === end) entered = entry.entered + digits;
  else if (entry.raw === lead + entry.entered && plain.startsWith(lead)) entered = plain.slice(lead.length);
  else return done(plain, null);
  const read = readBareDigits(entered, entry.country, true);
  // A digit that completes nothing goes after what is shown, which stays put
  // unless a second trunk prefix would then be taken off it.
  const stays = !read.complete && !fresh && phoneDigitsToE164(plain) === `+${plain}`;
  const next = stays ? plain : read.digits;
  return done(next, { entered, country: entry.country, raw: next });
}

interface Entry {
  /** `null`: nothing entered, so the field follows a default that arrives late. */
  readonly digits: string | null;
  readonly e164: string;
  /** The value given from outside, while nobody has edited it. */
  readonly prefill: string | null;
  /** The country the prefill was read in. */
  readonly country: string | null;
  /** Digits of the number to ask about, see {@link PhoneEntry.suggestion}. */
  readonly foreign: string | null;
  /** National digits still being entered, see {@link unfinishedBare}. */
  readonly bare: UnfinishedBare | null;
}

type UnfinishedBare = BareEntry & { readonly country: string };

/** `entry` while its `digits` are no number yet: the dial code in them is the field's. */
function unfinishedBare(digits: string, entry: BareEntry | null): UnfinishedBare | null {
  if (entry === null || entry.country === null) return null;
  const dial = dialDigits(entry.country);
  if (dial === "" || !digits.startsWith(dial) || isKnownPhone(`+${digits}`)) return null;
  return { ...entry, country: entry.country };
}

function entryFrom(value: string, country: string | null): Entry {
  return value === ""
    ? { digits: null, e164: "", prefill: null, country, foreign: null, bare: null }
    : { digits: readPhoneDigits(value, country), e164: value, prefill: value, country, foreign: null, bare: null };
}

export function usePhoneEntry(options: PhoneEntryOptions): PhoneEntry {
  const { country, value = "", onChange } = options;
  const dial = dialDigits(country);
  const [entry, setEntry] = useState<Entry>(() => entryFrom(value, country));
  const [switched, setSwitched] = useState<PhoneSwitch | null>(null);
  let current = entry;
  if (value !== entry.e164) {
    // The value was set from outside (a form reset, a prefill).
    current = entryFrom(value, country);
    setSwitched(null);
  } else if (entry.prefill !== null && entry.country !== country) {
    // A prefill nobody has edited is read again in a country that arrives late.
    current = { ...entryFrom(entry.prefill, country), e164: value };
  }
  if (current !== entry) setEntry(current);
  const { digits, prefill } = current;
  const raw = digits ?? dial;
  const last = useRef<BareEntry | null>(null);
  const shownCode = useRef<string | null>(null);
  const typing = useRef(false);
  // A letter or `#` was typed: the digits after it are an extension.
  const extended = useRef(false);

  // A prefill in another form is handed back as E.164, once per prefill and
  // country whatever the host does with it.
  const emit = useRef(onChange);
  useEffect(() => {
    emit.current = onChange;
  });
  const handled = useRef<{ prefill: string; country: string | null } | null>(null);
  useEffect(() => {
    if (prefill === null || emit.current === undefined) return;
    if (country === null && !hasPlus(prefill)) return;
    if (handled.current?.prefill === prefill && handled.current.country === country) return;
    handled.current = { prefill, country };
    const e164 = phoneDigitsToE164(readPhoneDigits(prefill, country));
    if (e164 === value || phoneProblem(e164) !== null) return;
    setEntry((now) => ({ ...now, e164 }));
    emit.current(e164, { mayLackPlus: false, suggested: false });
  }, [prefill, country, value]);

  const spec = useMemo<MaskSpec>(
    () => ({
      format: formatPhoneDigits,
      insert: (insertion) => {
        const edit = insertPhone(country, insertion, last.current);
        if (edit !== null) last.current = edit.entry;
        typing.current = insertion.typed;
        const fresh = insertion.whole || insertion.raw === dialDigits(country);
        extended.current =
          insertion.typed && !fresh && (extended.current || EXTENSION.test(insertion.text));
        return edit;
      },
      cleared: () => {
        last.current = null;
        extended.current = false;
        return dialDigits(country);
      },
    }),
    [country]
  );

  const apply = (next: string): void => {
    if (last.current?.raw !== next) last.current = entryOf(next, country, last.current) ?? null;
    const untouched = next === dial;
    const e164 = untouched ? "" : phoneDigitsToE164(next);
    const bare = last.current;
    const bareHere = bare !== null && bare.country !== null && next.startsWith(dial) && !extended.current;
    const foreign = bareHere ? foreignNumber(bare.entered, country) : null;
    setEntry({
      digits: untouched ? null : next,
      e164: onChange === undefined ? value : e164,
      prefill: null,
      country,
      foreign,
      bare: unfinishedBare(next, bare),
    });
    const before = callingCodeOf(raw) ?? shownCode.current ?? dial;
    const after = callingCodeOf(next);
    shownCode.current = after ?? before;
    if (after !== null && after !== before) {
      // The first typed digits of a shared code do not tell its countries apart.
      const unsure = typing.current && isSharedCode(after);
      // Back on the default code the line names the default, unless a flag
      // beside it shows the country read from the number.
      const own = prefixCountry === undefined || unfinishedBare(next, bare) !== null ? null : phoneCountry(next);
      const named = after === dial ? (own ?? country) : unsure ? null : phoneCountry(next);
      setSwitched({ country: named, dialCode: `+${after}` });
    } else if (foreign !== null) setSwitched(null);
    if (e164 !== current.e164) {
      onChange?.(e164, { mayLackPlus: bareHere && mayLackPlus(e164, country), suggested: foreign !== null });
    }
  };
  const binding = useMaskedInput(spec, raw, apply);
  const { foreign } = current;
  const prefixCountry = usePrefixCountry({
    digits: raw,
    country,
    named: phoneCountry(raw),
    bare: current.bare,
  });

  return {
    input: { ...binding, type: "tel", inputMode: "tel", autoComplete: "tel", dir: "ltr" },
    country: phoneCountry(raw),
    prefixCountry,
    empty: raw === dial || raw === "",
    switched,
    suggestion:
      foreign === null
        ? null
        : {
            e164: phoneDigitsToE164(foreign),
            formatted: formatPhoneDigits(foreign),
            accept: () => {
              last.current = { entered: foreign, country: null, raw: foreign };
              typing.current = false;
              extended.current = false;
              apply(foreign);
            },
          },
  };
}
