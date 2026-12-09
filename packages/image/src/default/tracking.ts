import { useCallback, useContext, useMemo } from "react";
import { AnalyticsContext } from "@stapel/core";
import type { ImageEditorEventName } from "../analytics/events.js";

type Props = Readonly<Record<string, string | number | boolean>>;

/** The editor's emitters, bound to the host's analytics seam (silent without one). */
export interface EditorTracking {
  /** Records `name` now. */
  track(name: ImageEditorEventName, props?: Props): void;
  /** `handler` wrapped so each call records `name` first; `props` may read the call's arguments. */
  tracked<A extends unknown[]>(
    name: ImageEditorEventName,
    props: Props | ((...args: A) => Props),
    handler: (...args: A) => void
  ): (...args: A) => void;
}

export function useEditorTracking(): EditorTracking {
  const analytics = useContext(AnalyticsContext);
  const track = useCallback(
    (name: ImageEditorEventName, props: Props = {}) => {
      analytics?.track(name, { ...props });
    },
    [analytics]
  );
  return useMemo(
    () => ({
      track,
      tracked:
        <A extends unknown[]>(
          name: ImageEditorEventName,
          props: Props | ((...args: A) => Props),
          handler: (...args: A) => void
        ) =>
        (...args: A) => {
          track(name, typeof props === "function" ? props(...args) : props);
          handler(...args);
        },
    }),
    [track]
  );
}
