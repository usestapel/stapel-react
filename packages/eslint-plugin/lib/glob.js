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

/**
 * True when the `/`-separated `path` matches any of `globs`. Pass the
 * project-relative path (`projectPath(context)` of lib/jsx.js): a leading `/`
 * is ignored, and nothing is tried against the absolute filename, so where
 * the checkout lives never changes the answer.
 */
export function matchesAny(path, globs) {
  const subjectPath = path.replace(/^\/+/, "");
  const base = subjectPath.slice(subjectPath.lastIndexOf("/") + 1);
  for (const glob of globs) {
    let re = cache.get(glob);
    if (!re) {
      re = toRegExp(glob);
      cache.set(glob, re);
    }
    if (re.test(glob.includes("/") ? subjectPath : base)) return true;
  }
  return false;
}
