/**
 * `@stapel/core/phone` — which country a phone number being typed belongs to,
 * by its prefix. No React, no dependency. Meant for showing a flag, not for
 * validating a number.
 *
 * The rules are one function over one table, so that a client in another
 * language can repeat them; `test/fixtures/phone-cases.json` is the shared
 * decision table.
 */

/** A country and the calling code (digits, no `+`) its number opens with. */
export interface PhoneCountry {
  /** ISO 3166-1 alpha-2. */
  readonly iso2: string;
  readonly callingCode: string;
}

/**
 * Calling code followed by the main country of the code. Calling codes are
 * prefix-free, so at most one of them opens a number.
 */
const CODES: string =
  "1US20EG211SS212MA213DZ216TN218LY220GM221SN222MR223ML224GN225CI226BF227NE228TG229BJ230MU231LR232S" +
  "L233GH234NG235TD236CF237CM238CV239ST240GQ241GA242CG243CD244AO245GW246IO247AC248SC249SD250RW251ET" +
  "252SO253DJ254KE255TZ256UG257BI258MZ260ZM261MG262RE263ZW264NA265MW266LS267BW268SZ269KM27ZA290SH29" +
  "1ER297AW298FO299GL30GR31NL32BE33FR34ES350GI351PT352LU353IE354IS355AL356MT357CY358FI359BG36HU370L" +
  "T371LV372EE373MD374AM375BY376AD377MC378SM380UA381RS382ME383XK385HR386SI387BA389MK39IT40RO41CH420" +
  "CZ421SK423LI43AT44GB45DK46SE47NO48PL49DE500FK501BZ502GT503SV504HN505NI506CR507PA508PM509HT51PE52" +
  "MX53CU54AR55BR56CL57CO58VE590GP591BO592GY593EC594GF595PY596MQ597SR598UY599CW60MY61AU62ID63PH64NZ" +
  "65SG66TH670TL672NF673BN674NR675PG676TO677SB678VU679FJ680PW681WF682CK683NU685WS686KI687NC688TV689" +
  "PF690TK691FM692MH7RU81JP82KR84VN850KP852HK853MO855KH856LA86CN880BD886TW90TR91IN92PK93AF94LK95MM9" +
  "60MV961LB962JO963SY964IQ965KW966SA967YE968OM970PS971AE972IL973BH974QA975BT976MN977NP98IR992TJ993" +
  "TM994AZ995GE996KG998UZ";

/** Under +1: a country followed by its three-digit area codes. The rest is US. */
const AREAS: string =
  "AG268AI264AS684BB246BM441BS242CA2042262362492502572632732893063433543653673683824034164184284314" +
  "374384504684745065145195485795815845876006046136226336396476726837057097427537787807828078198258" +
  "67873879902905942DM767DO809829849GD473GU671JM658876KN869KY345LC758MP670MS664PR787939SX721TC649TT" +
  "868VC784VG284VI340";

/** Calling code followed by the other countries of a code with no sub-rules. */
const SHARED: string =
  "212EH262YT290TA358AX39VA44GGIMJE47SJ590BLMF599BQ61CCCX";

/** The preference, where nothing typed tells the countries of the code apart. */
function preferred(callingCode: string, digits: string, prefer: string): boolean {
  if (!/^[A-Z]{2}$/.test(prefer)) return false;
  if (callingCode === "1") return digits.length < 4 && (prefer === "US" || AREAS.includes(prefer));
  if (callingCode === "7") return digits.length === 1 && (prefer === "RU" || prefer === "KZ");
  return new RegExp(`(?:^|[A-Z])${callingCode}(?:[A-Z]{2})*?${prefer}`).test(SHARED);
}

function areaCountry(area: string): string {
  for (const [, iso2 = "", areas = ""] of AREAS.matchAll(/([A-Z]{2})(\d+)/g)) {
    if (areas.match(/\d{3}/g)?.includes(area)) return iso2;
  }
  return "US";
}

/**
 * The country of the number in `input`, or `null` while no calling code
 * matches. `input` is what a phone field holds at any keystroke: punctuation is
 * ignored, and the number may open with `+`, `00` or the calling code itself.
 *
 * Codes shared by several countries give the main one, except `+1`, split by
 * area code, and `+7`, where 6 and 7 after it are Kazakhstan.
 *
 * `prefer` (ISO 3166-1 alpha-2, such as the deployment's default country) wins
 * while the digits have not told the countries of the code apart: bare `+7`,
 * `+1` with fewer than three digits of an area code, and any other shared code.
 * One that does not belong to the matched code is ignored.
 */
export function phoneCountry(input: string, options?: { readonly prefer?: string | undefined }): PhoneCountry | null {
  let digits = input.replace(/\D/g, "");
  if (!/[+\uFF0B]/.test(input) && digits.startsWith("00")) digits = digits.slice(2);
  for (let length = 1; length <= 3 && length <= digits.length; length += 1) {
    const callingCode = digits.slice(0, length);
    let iso2 = new RegExp(`(?:^|[A-Z])${callingCode}([A-Z]{2})`).exec(CODES)?.[1];
    if (iso2 === undefined) continue;
    if (callingCode === "1" && digits.length >= 4) iso2 = areaCountry(digits.slice(1, 4));
    if (callingCode === "7" && /^7[67]/.test(digits)) iso2 = "KZ";
    const prefer = options?.prefer?.toUpperCase() ?? "";
    if (preferred(callingCode, digits, prefer)) iso2 = prefer;
    return { iso2, callingCode };
  }
  return null;
}

/** The flag of an ISO 3166-1 alpha-2 code as emoji; `""` for anything else. */
export function flagEmoji(iso2: string): string {
  if (!/^[a-z]{2}$/i.test(iso2)) return "";
  return String.fromCodePoint(...[...iso2.toUpperCase()].map((letter) => 0x1f1a5 + letter.charCodeAt(0)));
}
