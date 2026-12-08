import { describe, expect, it } from "vitest";
import { defineWebAppManifest, manifestHeadTags, manifestProblems } from "../src/index.js";
import type { ManifestIcon } from "../src/index.js";

const ICONS: readonly ManifestIcon[] = [
  { src: "/icons/192.png", sizes: "192x192", type: "image/png" },
  { src: "/icons/512.png", sizes: "512x512", type: "image/png" },
  { src: "/icons/maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
];

describe("defineWebAppManifest", () => {
  it("fills the defaults an installable app needs", () => {
    const m = defineWebAppManifest({ name: "Example", icons: ICONS });
    expect(m).toMatchObject({ name: "Example", id: "/", start_url: "/", scope: "/", display: "standalone" });
    expect(manifestProblems(m)).toEqual([]);
  });

  it("refuses a manifest no browser would install", () => {
    expect(() => defineWebAppManifest({ name: "Example", icons: [ICONS[0] as ManifestIcon] })).toThrow(/512x512/);
    expect(() => defineWebAppManifest({ name: "Example", icons: ICONS, display: "browser" })).toThrow(/display/);
    expect(() => defineWebAppManifest({ name: "Example", icons: ICONS, scope: "/app/", startUrl: "/" })).toThrow(
      /outside scope/
    );
  });

  it("carries shortcuts and a share target, and checks them", () => {
    const m = defineWebAppManifest({
      name: "Example",
      icons: ICONS,
      shortcuts: [{ name: "New message", url: "/compose" }],
      shareTarget: {
        action: "/share",
        method: "POST",
        enctype: "multipart/form-data",
        params: { title: "title", text: "text", url: "url", files: [{ name: "media", accept: ["image/*"] }] },
      },
    });
    expect(m.shortcuts?.[0]?.url).toBe("/compose");
    expect(m.share_target?.action).toBe("/share");
    expect(() =>
      defineWebAppManifest({
        name: "Example",
        icons: ICONS,
        shareTarget: { action: "/share", params: { files: [{ name: "f", accept: ["image/*"] }] } },
      })
    ).toThrow(/multipart/);
    expect(() =>
      defineWebAppManifest({ name: "Example", icons: ICONS, protocolHandlers: [{ protocol: "app", url: "/open?u=%s" }] })
    ).toThrow(/web\+/);
  });

  it("derives the head tags, iOS meta and the touch icon nearest 180 px", () => {
    const m = defineWebAppManifest({ name: "Example", shortName: "Ex", icons: ICONS, themeColor: "#123456" });
    const tags = manifestHeadTags(m, { manifestHref: "/app/manifest.webmanifest" });
    expect(tags).toContainEqual({ tag: "link", attrs: { rel: "manifest", href: "/app/manifest.webmanifest" } });
    expect(tags).toContainEqual({ tag: "meta", attrs: { name: "theme-color", content: "#123456" } });
    expect(tags).toContainEqual({ tag: "meta", attrs: { name: "apple-mobile-web-app-title", content: "Ex" } });
    expect(tags).toContainEqual({ tag: "link", attrs: { rel: "apple-touch-icon", href: "/icons/192.png" } });
  });
});
