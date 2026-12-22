/**
 * `stapelPwa()` — the Vite plugin: emits `manifest.webmanifest` and a
 * classic `sw.js` (the push handlers, plus any scripts the app imports into
 * it), and puts the manifest's `<head>` tags into `index.html`. The dev server
 * serves both files too, so installability can be checked before a build.
 *
 * Adding the plugin is the BUILD half of opting in. Registering the service
 * worker and capturing the install prompt is the RUNTIME half,
 * `<PwaProvider enabled>` — off unless the app turns it on, so a flag can
 * switch the behaviour without a rebuild.
 *
 * Typed structurally (no `vite` import): the package does not depend on Vite,
 * and any Vite 5+ accepts the object.
 */
import { manifestHeadTags, manifestProblems } from "../manifest.js";
import type { WebAppManifest } from "../manifest.js";
import { installPushHandlers } from "../sw/handlers.js";
import type { PushHandlerOptions } from "../sw/handlers.js";

/** What {@link stapelPwa} takes. */
export interface StapelPwaOptions {
  /** The manifest, from `defineWebAppManifest`. */
  readonly manifest: WebAppManifest;
  /** Default true. False: the plugin does nothing at all. */
  readonly enabled?: boolean;
  /** Default `"manifest.webmanifest"`. */
  readonly manifestFileName?: string;
  /** The service worker; `false` emits none. */
  readonly serviceWorker?:
    | false
    | {
        /** Default `"sw.js"`. */
        readonly fileName?: string;
        /** The push handlers' options (default URL, icons). */
        readonly push?: PushHandlerOptions;
        /** Scripts `importScripts`ed first (an offline cache). Not Firebase's messaging worker: the push handlers read FCM's payload themselves, and its worker would show every push twice. */
        readonly importScripts?: readonly string[];
      };
}

/** The slice of Vite's plugin API this uses. */
export interface StapelPwaVitePlugin {
  readonly name: string;
  configResolved(config: { readonly base: string }): void;
  configureServer(server: {
    readonly middlewares: {
      use(handler: (req: { url?: string }, res: DevResponse, next: () => void) => void): void;
    };
  }): void;
  transformIndexHtml(): readonly { tag: string; attrs: Record<string, string>; injectTo: "head" }[];
  generateBundle(this: { emitFile(file: { type: "asset"; fileName: string; source: string }): string }): void;
}

interface DevResponse {
  setHeader(name: string, value: string): void;
  end(body: string): void;
}

/** The classic service worker source: imports, then the push handlers installed on `self`. */
export function serviceWorkerSource(options: { readonly push?: PushHandlerOptions; readonly importScripts?: readonly string[] } = {}): string {
  const imports = (options.importScripts ?? []).map((url) => `importScripts(${JSON.stringify(url)});\n`).join("");
  return `${imports}${installPushHandlers.toString()}\ninstallPushHandlers(self, ${JSON.stringify(options.push ?? {})});\n`;
}

/** The plugin. */
export function stapelPwa(options: StapelPwaOptions): StapelPwaVitePlugin {
  const enabled = options.enabled ?? true;
  const manifestFile = options.manifestFileName ?? "manifest.webmanifest";
  const sw = options.serviceWorker === false ? null : (options.serviceWorker ?? {});
  const swFile = sw?.fileName ?? "sw.js";
  const manifestJson = `${JSON.stringify(options.manifest, null, 2)}\n`;
  const swSource = sw === null ? "" : serviceWorkerSource({ ...(sw.push !== undefined ? { push: sw.push } : {}), ...(sw.importScripts !== undefined ? { importScripts: sw.importScripts } : {}) });
  let base = "/";

  const problems = manifestProblems(options.manifest);
  if (enabled && problems.length > 0) {
    throw new Error(`stapelPwa: the manifest is not installable:\n  - ${problems.join("\n  - ")}`);
  }

  return {
    name: "stapel-pwa",
    configResolved(config) {
      base = config.base.endsWith("/") ? config.base : `${config.base}/`;
    },
    configureServer(server) {
      if (!enabled) return;
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? "").split("?")[0];
        if (path === `${base}${manifestFile}`) {
          res.setHeader("Content-Type", "application/manifest+json");
          res.end(manifestJson);
          return;
        }
        if (sw !== null && path === `${base}${swFile}`) {
          res.setHeader("Content-Type", "text/javascript");
          res.setHeader("Service-Worker-Allowed", base);
          res.end(swSource);
          return;
        }
        next();
      });
    },
    transformIndexHtml() {
      if (!enabled) return [];
      return manifestHeadTags(options.manifest, { manifestHref: `${base}${manifestFile}` }).map((t) => ({
        tag: t.tag,
        attrs: { ...t.attrs },
        injectTo: "head" as const,
      }));
    },
    generateBundle() {
      if (!enabled) return;
      this.emitFile({ type: "asset", fileName: manifestFile, source: manifestJson });
      if (sw !== null) this.emitFile({ type: "asset", fileName: swFile, source: swSource });
    },
  };
}
