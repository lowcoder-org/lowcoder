import { notificationInstance, TacoMarkDown } from "lowcoder-design";
import type { ArgsProps, NotificationPlacement } from "antd/es/notification/interface";
import { EvalParamType } from "comps/controls/actionSelector/executeCompTypes";
import { JSONObject } from "util/jsonTypes";
import React from "react";
import { trans } from "i18n";
import { TOAST_ID_PREFIX, TOAST_TEXT_FORMATS, ToastTextFormat, ToastType } from "./toastConstants";

export interface ToastConfig {
  title: string;
  description: string;
  type: ToastType;
  duration: number;
  placement: NotificationPlacement;
  dismissible: boolean;
  showProgress: boolean;
  pauseOnHover: boolean;
  /** The notification id; see `resolveNotificationId`. */
  key: string;
  style?: React.CSSProperties;
  instanceId: string;
  textFormat: ToastTextFormat;
}

/** A notification id that is neither text nor a finite number. */
export class InvalidToastIdError extends Error {
  constructor(value: unknown) {
    super(trans("toastComp.invalidIdError", { value: describeValue(value) }));
    this.name = "InvalidToastIdError";
  }
}

/** A text format that is neither "text" nor "markdown". */
export class InvalidToastTextFormatError extends Error {
  constructor(value: unknown) {
    super(trans("toastComp.invalidTextFormatError", { value: describeValue(value) }));
    this.name = "InvalidToastTextFormatError";
  }
}

/** The format of a notification: the option `format`, else the component's "Text Format". */
export function resolveTextFormat(value: unknown, componentFormat: ToastTextFormat): ToastTextFormat {
  if (value === undefined) {
    return componentFormat;
  }
  if (value === TOAST_TEXT_FORMATS.TEXT || value === TOAST_TEXT_FORMATS.MARKDOWN) {
    return value;
  }
  throw new InvalidToastTextFormatError(value);
}

/**
 * A title or description as antd gets it. Markdown goes through `TacoMarkDown`, whose sanitiser removes scripts, event
 * attributes and `javascript:` links from inline HTML: pass it no `rehypePlugins`, they would replace the sanitiser.
 * It does not stop what GitHub's schema allows, e.g. links and images of any web address. `String` is needed because a
 * script can pass a number, for which the Markdown renderer throws.
 */
export function toastContent(text: string, format: ToastTextFormat): React.ReactNode {
  if (format !== TOAST_TEXT_FORMATS.MARKDOWN || !text) {
    return text;
  }
  return React.createElement(TacoMarkDown, null, String(text));
}

/** A value as shown in an error message; `JSON.stringify` alone would show NaN and Infinity as "null". */
function describeValue(value: unknown): string {
  return typeof value === "number" ? String(value) : JSON.stringify(value) ?? String(value);
}

/**
 * The id a caller gave: non-blank text as it is, a finite number as text, `undefined` when none was given
 * (`undefined`, `null`, blank text). Throws InvalidToastIdError for any other value.
 */
function givenId(value: unknown): string | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value === "string") {
    return value.trim() ? value : undefined;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  throw new InvalidToastIdError(value);
}

let generatedIdCount = 0;

/** A new notification id, unique within the page even for two notifications of the same millisecond. */
export function newNotificationId(now: () => number = Date.now): string {
  generatedIdCount += 1;
  return `${TOAST_ID_PREFIX}${now()}-${generatedIdCount}`;
}

/**
 * The id of a notification about to be shown: the option `id`, else the option `key` (its older name), else the
 * component's "Notification ID", else a new one.
 */
export function resolveNotificationId(options: JSONObject, componentId: string): string {
  return givenId(options.id) ?? givenId(options.key) ?? givenId(componentId) ?? newNotificationId();
}

/** The id `close(id?)` closes: the given one, else the one shown last; "" when nothing was shown. */
export function closeTarget(param: unknown, lastId: string): string {
  return givenId(param) ?? lastId;
}

export interface ToastStateHandlers {
  onEvent: (eventName: "click" | "close") => Promise<unknown>;
  setVisible: (visible: boolean) => void;
  setLastNotificationId: (id: string) => void;
  setEventNotificationId: (id: string) => void;
}

/** The handlers of a notification of the toast comp `comp`: its events and the states it writes. */
export function toastStateHandlers(comp: any): ToastStateHandlers {
  return {
    onEvent: comp.children.onEvent.getView(),
    setVisible: (visible) => comp.children.visible.dispatchChangeValueAction(visible),
    setLastNotificationId: (id) => comp.children.lastNotificationId.dispatchChangeValueAction(id),
    setEventNotificationId: (id) => comp.children.eventNotificationId.dispatchChangeValueAction(id),
  };
}

/**
 * Show notification with event callbacks.
 */
export const showNotificationWithEvents = (
  config: ToastConfig,
  handlers: ToastStateHandlers
): string => {
  const { onEvent, setVisible, setLastNotificationId, setEventNotificationId } = handlers;

  const notificationArgs: ArgsProps = {
    message: toastContent(config.title, config.textFormat),
    description: toastContent(config.description, config.textFormat) || undefined,
    duration: config.duration === 0 ? null : config.duration,
    key: config.key,
    placement: config.placement,
    closeIcon: config.dismissible ? undefined : false,
    showProgress: config.showProgress,
    pauseOnHover: config.pauseOnHover,
    className: `lowcoder-toast-${config.instanceId}`,
    style: config.style,
    // the id is written before the event is raised, so that the handler reads it
    onClick: () => {
      setEventNotificationId(config.key);
      onEvent("click");
    },
    onClose: () => {
      setVisible(false);
      setEventNotificationId(config.key);
      onEvent("close");
    },
  };

  // Show notification based on type
  if (config.title || config.description) {
    setVisible(true);
    notificationInstance[config.type](notificationArgs);
    setLastNotificationId(config.key);
  }
  
  return config.key;
};

/**
 * Show notification programmatically (for method API like toast1.info(), toast1.success(), etc.)
 */
export const showNotificationProgrammatic = (
  params: EvalParamType[],
  level: ToastType,
  comp: any
): string => {
  const text = params?.[0] as string;
  const options = (params?.[1] as JSONObject) || {};
  
  const {
    description,
    duration,
    placement,
    dismissible,
    showProgress,
    pauseOnHover,
    style,
    format,
  } = options;

  // Use component config as defaults, override with params
  const config: ToastConfig = {
    title: text || comp.children.title.getView(),
    description: (description as string) ?? comp.children.description.getView(),
    type: level,
    duration: typeof duration === "number" ? duration : comp.children.duration.getView(),
    placement: (placement as NotificationPlacement) ?? comp.children.placement.getView(),
    dismissible: typeof dismissible === "boolean" ? dismissible : comp.children.dismissible.getView(),
    showProgress: typeof showProgress === "boolean" ? showProgress : comp.children.showProgress.getView(),
    pauseOnHover: typeof pauseOnHover === "boolean" ? pauseOnHover : comp.children.pauseOnHover.getView(),
    key: resolveNotificationId(options, comp.children.notificationId.getView()),
    textFormat: resolveTextFormat(format, comp.children.textFormat.getView()),
    style: style as React.CSSProperties | undefined,
    instanceId: comp.children.instanceId.getView() as string,
  };

  return showNotificationWithEvents(config, toastStateHandlers(comp));
};
