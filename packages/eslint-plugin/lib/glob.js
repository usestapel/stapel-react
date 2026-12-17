// A small glob matcher for the rules that scope themselves by path
// (`listenerFiles`, the e2e scope). Supports `**`, `*`, `?` and `{a,b}`. A
// pattern without a `/` matches the base name, as in .gitignore.

const cache = new Map();

function toRegExp(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") {
      if (glob[i + 1] === "*") {
        if (glob[i + 2] === "/") {
          re += "(?:.*/)?";
          i += 2;
        } else {
          re += ".*";
          i += 1;
        }
      } else re += "[^/]*";
    } else if (c === "?") re += "[^/]";
    else if (c === "{") {
      const end = glob.indexOf("}", i);
      if (end === -1) re += "\\{";
      else {
        re += `(?:${glob
          .slice(i + 1, end)
          .split(",")
          .map((alt) => toRegExp(alt).source.slice(1, -1))
          .join("|")})`;
        i = end;
      }
    } else re += c.replace(/[.+^$()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

/** True when the `/`-separated `path` matches any of `globs`. */
export function matchesAny(path, globs) {
  const base = path.slice(path.lastIndexOf("/") + 1);
  for (const glob of globs) {
    let re = cache.get(glob);
    if (!re) {
      re = toRegExp(glob);
      cache.set(glob, re);
    }
    const subject = glob.includes("/") ? path : base;
    if (re.test(subject)) return true;
    // `**/x/**` against an absolute path: try every suffix after a `/`.
    if (glob.startsWith("**/") && re.test(path.replace(/^\/+/, ""))) return true;
  }
  return false;
}
