/**
 * A shared point: a static map composed from raster tiles, a pin at the
 * centre, the provider's attribution, and a tap that opens the point in a
 * maps app. Drawing a received point asks no permission and calls no service
 * but the tile server.
 */
import { createContext, useContext } from "react";
import type { ReactElement, ReactNode } from "react";
import { Typography } from "antd";
import { useI18n, useT } from "@stapel/core";
import { spacing } from "@stapel/tokens-antd";
import { CHAT_I18N_KEYS } from "../i18n/keys.js";
import type { LocationPoint } from "../model/location.js";
import {
  DEFAULT_MAP_TILE_URL,
  DEFAULT_MAP_ZOOM,
  MAP_TILE_SIZE,
  mapLinkFor,
  tilesAround,
} from "../model/maps.js";
import type { ChatMapOptions } from "../model/maps.js";
import { CHAT_GEOMETRY, chatClass } from "./chatSkin.js";
import { PinIcon } from "./icons.js";
import { ChatSkinStyle } from "./chatSkin.js";

const ChatMapContext = createContext<ChatMapOptions>({});

/** Overrides the map (tiles, attribution, zoom, external link) for the chat below. */
export function ChatMapProvider(props: {
  readonly options: ChatMapOptions;
  readonly children?: ReactNode;
}): ReactElement {
  return <ChatMapContext.Provider value={props.options}>{props.children}</ChatMapContext.Provider>;
}

/** The map options in effect. */
export function useChatMapOptions(): ChatMapOptions {
  return useContext(ChatMapContext);
}

export interface StaticMapProps {
  readonly point: LocationPoint;
  readonly width?: number;
  readonly height?: number;
}

/** The picture: tiles, the centre pin, the attribution. No interaction. */
export function StaticMap(props: StaticMapProps): ReactElement {
  const t = useT();
  const options = useChatMapOptions();
  const width = props.width ?? CHAT_GEOMETRY.mapWidth;
  const height = props.height ?? CHAT_GEOMETRY.mapHeight;
  const zoom = options.zoom ?? DEFAULT_MAP_ZOOM;
  const tiles = tilesAround(props.point, zoom, width, height, options.tileUrl ?? DEFAULT_MAP_TILE_URL);
  return (
    <span
      role="img"
      aria-label={t(CHAT_I18N_KEYS.attachmentMap)}
      style={{
        position: "relative",
        display: "block",
        width: "100%",
        maxWidth: width,
        height,
        overflow: "hidden",
        background: "var(--stapel-surface-sunken)",
      }}
      data-testid="chat-map"
    >
      {tiles.map((tile) => (
        <img
          key={`${String(tile.left)}:${String(tile.top)}`}
          src={tile.url}
          alt=""
          draggable={false}
          loading="lazy"
          referrerPolicy="strict-origin-when-cross-origin"
          style={{
            position: "absolute",
            // Placed from the centre, so a frame narrower than the nominal
            // width (a narrow bubble) still has the pin over the point.
            left: `calc(50% + ${String(tile.left - width / 2)}px)`,
            top: tile.top,
            width: MAP_TILE_SIZE,
            height: MAP_TILE_SIZE,
            maxWidth: "none",
          }}
          data-testid="chat-map-tile"
        />
      ))}
      <span
        aria-hidden="true"
        style={{
          position: "absolute",
          left: "50%",
          top: "50%",
          width: CHAT_GEOMETRY.playDisc - 8,
          height: CHAT_GEOMETRY.playDisc - 8,
          transform: "translate(-50%, -100%)",
          color: "var(--stapel-error)",
        }}
        data-testid="chat-map-pin"
      >
        <PinIcon />
      </span>
      <span
        className={chatClass.badge}
        style={{ right: 0, bottom: 0, borderRadius: 0 }}
        data-testid="chat-map-attribution"
      >
        {options.attribution ?? t(CHAT_I18N_KEYS.attachmentMapAttribution)}
      </span>
    </span>
  );
}

/** The tile in a bubble: the map, the title when there is one, and the external link. */
export function LocationTile(props: { readonly point: LocationPoint }): ReactElement {
  const t = useT();
  const { locale } = useI18n();
  const options = useChatMapOptions();
  const href = mapLinkFor(props.point, locale, options);
  const external = !href.startsWith("geo:");
  return (
    <>
    <ChatSkinStyle />
    <a
      href={href}
      {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      className={`${chatClass.tileButton} ${chatClass.focusable}`}
      style={{
        display: "block",
        width: CHAT_GEOMETRY.mapWidth,
        maxWidth: "100%",
        color: "inherit",
        textDecoration: "none",
      }}
      aria-label={t(CHAT_I18N_KEYS.attachmentOpenMap)}
      data-testid="chat-attachment-location"
      data-analytics="none"
      data-analytics-reason="opens a point in an external maps app; no business action here"
    >
      <StaticMap point={props.point} />
      {props.point.title === null ? null : (
        <Typography.Text
          ellipsis
          style={{
            display: "block",
            paddingBlock: spacing[1],
            paddingInlineStart: spacing[2],
            // Room for the bubble's time badge on the same line.
            paddingInlineEnd: spacing[8] + spacing[2],
          }}
          data-testid="chat-attachment-location-title"
        >
          {props.point.title}
        </Typography.Text>
      )}
    </a>
    </>
  );
}
