// Census for `stapel/interaction-needs-event`: findings per package per
// interaction kind, over the same files the repo lint covers (tests and
// generated code excluded, as in the preset). Read-only; prints a table, or
// JSON with --json.
//
//   node scripts/interaction-census.mjs [--scope all|legacy|added] [--json]
import { runCensus, total } from "./interaction-census-lib.mjs";

const args = process.argv.slice(2);
const scope = args.includes("--scope") ? args[args.indexOf("--scope") + 1] : "all";
const { census, sites } = await runCensus(scope);

if (args.includes("--json")) {
  console.log(JSON.stringify({ scope, census, sites }, null, 1));
} else {
  const kinds = [...new Set(Object.values(census).flatMap((r) => Object.keys(r)))].sort();
  console.log(["package", ...kinds, "total"].join("\t"));
  const totals = {};
  for (const [pkg, row] of Object.entries(census)) {
    if (total(row) === 0) continue;
    for (const k of kinds) totals[k] = (totals[k] ?? 0) + (row[k] ?? 0);
    console.log([pkg, ...kinds.map((k) => row[k] ?? 0), total(row)].join("\t"));
  }
  console.log(["TOTAL", ...kinds.map((k) => totals[k] ?? 0), total(totals)].join("\t"));
}
