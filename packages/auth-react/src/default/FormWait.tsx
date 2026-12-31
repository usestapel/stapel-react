/**
 * What stands where a form will be until the server has said what it offers:
 * the form's own shape without a field, and in its place, when the answer did
 * not come, a message with "Try again".
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, ReactElement, ReactNode, RefObject } from "react";
import { Button, Flex, Form, Skeleton } from "antd";
import { ErrorAlert } from "@stapel/tokens-antd/skin";
import { useT } from "@stapel/core";
import { visuallyHidden } from "@stapel/core/dom";
import type { CapabilitiesGate } from "../model/capabilitiesGate.js";
import { AUTH_I18N_KEYS } from "../i18n/keys.js";
import { SecurityCard } from "./security/SecurityListRow.js";

/** Shape and message share one cell: the height is that of the taller one. */
const FRAME: CSSProperties = { display: "grid", position: "relative", width: "100%" };
const LAYER: CSSProperties = { gridArea: "1 / 1", minWidth: 0 };

const FOCUSABLE =
  'input:not([disabled]):not([type="hidden"]), button:not([disabled]), a[href], select:not([disabled]), textarea:not([disabled])';

const nowhere = (): boolean =>
  document.activeElement === null || document.activeElement === document.body;

/** Focus that stands in `box` goes to what takes its place: the form after "Try again". */
export function useFocusHandedOver(box: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const held = box.current;
    return () => {
      const parent = held?.parentElement;
      if (!parent || !held.contains(document.activeElement)) return;
      const at = Array.from(parent.children).indexOf(held);
      queueMicrotask(() => {
        if (!nowhere()) return;
        for (const place of Array.from(parent.children).slice(at)) {
          const first =
            place instanceof HTMLElement && place.matches(FOCUSABLE)
              ? place
              : place.querySelector<HTMLElement>(FOCUSABLE);
          if (first) {
            first.focus();
            return;
          }
        }
      });
    };
  }, [box]);
}

export function FormWait(props: {
  gate: CapabilitiesGate;
  /** The form's shape, see {@link FormShape}. */
  children: ReactNode;
}): ReactElement {
  const t = useT();
  const { gate } = props;
  const failed = gate.state === "failed";
  const box = useRef<HTMLDivElement>(null);
  const [retrying, setRetrying] = useState(false);
  // Said once: a live region is read when its text changes after it is there.
  const [said, setSaid] = useState("");
  const loading = t(AUTH_I18N_KEYS.uiFormLoading);
  useEffect(() => setSaid(failed && !retrying ? "" : loading), [failed, retrying, loading]);
  useFocusHandedOver(box);

  async function retry(): Promise<void> {
    if (gate.state !== "failed" || retrying) return;
    setRetrying(true);
    await gate.retry();
    setRetrying(false);
  }

  return (
    <div ref={box} style={FRAME} data-testid="auth-form-wait" data-state={gate.state}>
      <div aria-hidden="true" style={failed ? { ...LAYER, visibility: "hidden" } : LAYER}>
        {props.children}
      </div>
      <span role="status" style={visuallyHidden}>
        {said}
      </span>
      {failed && (
        <div style={{ ...LAYER, alignSelf: "center" }}>
          <ErrorAlert
            variant="inline"
            message={t(AUTH_I18N_KEYS.uiFormFailed)}
            action={
              <Button
                size="small"
                loading={retrying}
                aria-busy={retrying}
                onClick={() => void retry()}
                data-analytics="none"
                data-analytics-reason="retry of a failed read; the read hook reports its own outcome"
              >
                {t(AUTH_I18N_KEYS.uiRetry)}
              </Button>
            }
          />
        </div>
      )}
    </div>
  );
}

/**
 * Says that the form is there, once, where the form did not take the focus: a
 * reader is told of a field by the focus that moves into it.
 */
export function FormArrived(): ReactElement {
  const t = useT();
  const [said, setSaid] = useState("");
  const at = useRef<HTMLSpanElement>(null);
  const ready = t(AUTH_I18N_KEYS.uiFormReady);
  useEffect(() => {
    // After the form, or the button it replaced, has placed the focus.
    const timer = setTimeout(() => {
      if (at.current?.parentElement?.contains(document.activeElement) === false) setSaid(ready);
    });
    return () => clearTimeout(timer);
  }, [ready]);
  return (
    <span ref={at} aria-live="polite" style={visuallyHidden}>
      {said}
    </span>
  );
}

/** `fields` labelled fields and a button, as `<Form layout="vertical">` sets them. */
export function FormShape(props: { fields: number }): ReactElement {
  return (
    <Form layout="vertical" component={false}>
      {Array.from({ length: props.fields }, (_, index) => (
        <Form.Item key={index} label={<Skeleton.Input active size="small" style={{ height: "1em" }} />}>
          <Skeleton.Input active block />
        </Form.Item>
      ))}
      <Skeleton.Button active block />
    </Form>
  );
}

/** A settings card before its door is known: it names nothing the server may not have. */
export function CardWait(): ReactElement {
  return (
    <SecurityCard title={<Skeleton.Input active size="small" style={{ height: "1em" }} />}>
      <FormWait gate={{ state: "loading" }}>
        <Skeleton active title={false} paragraph={{ rows: 2 }} />
      </FormWait>
    </SecurityCard>
  );
}

/** The settings page before its sections are known. */
export function SectionsWait(): ReactElement {
  return (
    <FormWait gate={{ state: "loading" }}>
      <Flex vertical gap="large">
        {[0, 1, 2].map((index) => (
          <Skeleton key={index} active paragraph={{ rows: 4 }} />
        ))}
      </Flex>
    </FormWait>
  );
}
