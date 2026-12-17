#!/usr/bin/env node
// stapel-events gen | --check — see events-cli.mjs.
import { run } from "./events-cli.mjs";

run(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (error) => {
    console.error(error?.message ?? error);
    process.exit(2);
  }
);
