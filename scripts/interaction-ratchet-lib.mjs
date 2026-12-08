// Pure comparison for the interaction ratchet (see check-interaction-ratchet.mjs).
//
// `recorded`: pkg -> allowed finding count; `enforced`: packages whose lint
// config runs `stapel/interaction-needs-event` at ERROR; `actual`: pkg -> count.
// The count may only go down: above the record fails, below the record fails
// too (the number must be lowered in the same change), and a package whose
// record is 0 must be enforced.

/** @returns {string[]} one human-readable problem per line; empty = green */
export function compareRatchet(recorded, enforced, actual) {
  const problems = [];
  const enforcedSet = new Set(enforced);
  for (const pkg of Object.keys(actual).sort()) {
    if (!(pkg in recorded)) {
      problems.push(`${pkg}: no entry in the ratchet file (found ${actual[pkg]}) — add it`);
      continue;
    }
    const rec = recorded[pkg];
    const now = actual[pkg];
    if (now > rec)
      problems.push(`${pkg}: ${now} interaction finding(s), ratchet allows ${rec} — wire the new event(s) (or opt out with a reason); the count may only go down`);
    else if (now < rec)
      problems.push(`${pkg}: ${now} finding(s), ratchet records ${rec} — lower it to ${now} in this change (node scripts/check-interaction-ratchet.mjs --write)`);
    if (rec === 0 && now === 0 && !enforcedSet.has(pkg))
      problems.push(`${pkg}: at 0 — add it to "enforced" so its lint runs interaction-needs-event at error (node scripts/check-interaction-ratchet.mjs --write does it)`);
  }
  for (const pkg of Object.keys(recorded).sort())
    if (!(pkg in actual)) problems.push(`${pkg}: recorded in the ratchet file but is not a package — remove it`);
  for (const pkg of enforced)
    if ((actual[pkg] ?? 0) > 0)
      problems.push(`${pkg}: enforced (error level) yet has ${actual[pkg]} finding(s)`);
  return problems;
}

/** The file content after a --write: counts follow reality but may never rise. */
export function nextRatchet(recorded, actual) {
  const packages = {};
  for (const pkg of Object.keys(actual).sort()) {
    const rec = pkg in recorded ? recorded[pkg] : Infinity;
    packages[pkg] = Math.min(rec, actual[pkg]);
  }
  const enforced = Object.keys(packages).filter((p) => packages[p] === 0 && actual[p] === 0);
  return { packages, enforced };
}
