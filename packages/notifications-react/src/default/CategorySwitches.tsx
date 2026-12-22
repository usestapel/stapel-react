/**
 * `<CategorySwitches/>` — one switch per notification category, for one
 * channel (push by default), in the server's order.
 *
 * The same rules as the push switch beside it:
 *
 * - **The position is the server's answer.** A press sends `PATCH
 *   preferences/` and the switch shows a spinner until the answer replaces
 *   the cache; a refused write leaves it where it was, with the reason under
 *   the list. No optimistic flip that springs back.
 * - **Mandatory categories are shown, locked, with the reason beside them**
 *   (`GatedControl`), not hidden: a person looking for "why did I get this"
 *   finds the row that answers it.
 * - A category that does not use the channel is not listed — a switch that
 *   cannot change anything is noise.
 *
 * Turning a category off stops its pushes; the notification-centre row is
 * still written (the server's rule), and the subtitle says so.
 */
import { useState } from "react";
import type { ReactElement } from "react";
import { Flex, Switch, Typography } from "antd";
import { EmptyState, ErrorAlert, GatedControl, LoadBoundary, SkinTheme } from "@stapel/tokens-antd/skin";
import type { SkinSurface } from "@stapel/tokens-antd/skin";
import { actionAvailable, actionBlocked, loadStateFromQuery, useT } from "@stapel/core";
import { spacing } from "@stapel/tokens";
import type { CategoryPreference } from "../api/types.js";
import { useNotificationPreferences, useUpdateNotificationPreferences } from "../model/inbox.js";
import { NOTIFICATIONS_I18N_KEYS } from "../i18n/keys.js";

export interface CategorySwitchesProps {
  /** The channel the switches control. Default `"push"`. */
  channel?: string;
  /** Read and write the switches inside one scope (null/absent: everywhere). */
  scopeKey?: string;
  /** Draw the heading above the list. */
  heading?: boolean;
  surface?: SkinSurface;
  mode?: "light" | "dark";
}

function CategoryRow(props: {
  category: CategoryPreference;
  channel: string;
  pending: boolean;
  onChange: (enabled: boolean) => void;
}): ReactElement {
  const t = useT();
  const { category } = props;
  const channelSwitch = category.channels.find((c) => c.channel === props.channel);
  const gate = category.mandatory ? actionBlocked(NOTIFICATIONS_I18N_KEYS.categoriesMandatory) : actionAvailable();
  const title = t(category.title_key);
  return (
    <li
      data-testid="category-row"
      data-category={category.category}
      data-mandatory={String(category.mandatory)}
      style={{ listStyle: "none", paddingBlock: spacing[2] }}
    >
      <GatedControl gate={gate} layout="stack" testId={`category-${category.category}`}>
        {(bind) => (
          <Flex align="center" gap={spacing[3]}>
            <Switch
              checked={category.mandatory || (channelSwitch?.enabled ?? false)}
              loading={props.pending}
              aria-label={title}
              {...bind}
              onChange={props.onChange}
              data-testid="category-switch"
              data-analytics="none"
              data-analytics-reason="business action — host app wraps with its own tracked(); pairs carry no @stapel/analytics runtime dependency by architecture"
            />
            <Flex vertical gap={spacing[1]} style={{ minWidth: 0 }}>
              <Typography.Text>{title}</Typography.Text>
              {typeof category.description_key === "string" && category.description_key !== "" && (
                <Typography.Text type="secondary">{t(category.description_key)}</Typography.Text>
              )}
            </Flex>
          </Flex>
        )}
      </GatedControl>
    </li>
  );
}

export function CategorySwitches(props: CategorySwitchesProps = {}): ReactElement {
  const t = useT();
  const channel = props.channel ?? "push";
  const query = useNotificationPreferences(props.scopeKey);
  const update = useUpdateNotificationPreferences();
  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set());
  const state = loadStateFromQuery(query);

  return (
    <SkinTheme
      {...(props.mode !== undefined ? { mode: props.mode } : {})}
      surface={props.surface ?? "raised"}
      data-testid="category-switches"
      style={{ width: "100%", padding: spacing[4] }}
    >
      <Flex vertical gap={spacing[3]}>
        {(props.heading ?? true) && (
          <Flex vertical gap={spacing[1]}>
            <Typography.Title level={4} style={{ margin: 0 }}>
              {t(NOTIFICATIONS_I18N_KEYS.categoriesTitle)}
            </Typography.Title>
            <Typography.Text type="secondary">{t(NOTIFICATIONS_I18N_KEYS.categoriesSubtitle)}</Typography.Text>
          </Flex>
        )}
        <LoadBoundary
          state={state}
          onRetry={() => {
            void query.refetch();
          }}
        >
          {(preferences) => {
            const rows = preferences.categories.filter((c) => c.channels.some((s) => s.channel === channel));
            if (rows.length === 0) {
              return <EmptyState testId="categories-empty" title={t(NOTIFICATIONS_I18N_KEYS.categoriesEmpty)} compact />;
            }
            return (
              <ul style={{ margin: 0, padding: 0 }}>
                {rows.map((category) => (
                  <CategoryRow
                    key={category.category}
                    category={category}
                    channel={channel}
                    pending={pending.has(category.category)}
                    onChange={(enabled) => {
                      const name = category.category;
                      setPending((current) => new Set(current).add(name));
                      // mutateAsync settles every call; mutate's per-call
                      // callbacks fire for the latest one only.
                      void update
                        .mutateAsync({
                          switches: [{ category: name, channel, enabled }],
                          ...(props.scopeKey !== undefined ? { scope_key: props.scopeKey } : {}),
                        })
                        .catch(() => undefined)
                        .finally(() => {
                          setPending((current) => {
                            const next = new Set(current);
                            next.delete(name);
                            return next;
                          });
                        });
                    }}
                  />
                ))}
              </ul>
            );
          }}
        </LoadBoundary>
        <ErrorAlert thrown={update.error} testId="categories-error" />
      </Flex>
    </SkinTheme>
  );
}
