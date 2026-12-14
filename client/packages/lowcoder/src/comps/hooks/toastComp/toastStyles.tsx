import { createGlobalStyle } from "styled-components";

export interface ToastStyleProps {
  $instanceId: string;
  $background?: string;
  $textColor?: string;
  $closeIconColor?: string;
  $infoIconColor?: string;
  $successIconColor?: string;
  $warningIconColor?: string;
  $errorIconColor?: string;
  $progressColor?: string;
  $progressBackground?: string;
  $progressHeight?: string;
  $border?: string;
  $borderWidth?: string;
  $borderStyle?: string;
  $radius?: string;
  $margin?: string;
  $padding?: string;
  $width?: string;
}

const TOAST_TEXT_WHITE_SPACE = "pre-line";

/** The wrapper of one toast instance's notification; its rules do not reach other notifications. */
function toastScope(instanceId: string): string {
  return `.ant-notification .ant-notification-notice-wrapper:has(.lowcoder-toast-${instanceId})`;
}

/**
 * Line break handling of the title and description of one toast instance, so that "\n" in the
 * text starts a new line. Scoped to the instance class: other notifications are not affected.
 */
export function toastTextWhiteSpaceRule(instanceId: string): string {
  const toast = toastScope(instanceId);
  return `
  ${toast} .ant-notification-notice-message,
  ${toast} .ant-notification-notice-description {
    white-space: ${TOAST_TEXT_WHITE_SPACE};
  }`;
}

/**
 * The Markdown text format of one toast instance: the page-wide Markdown CSS (`github-markdown-light.css`, index.less)
 * would give it its own colour, background, size and line height. The renderer puts a newline between two blocks, which
 * the inherited `pre-line` would draw as an empty line, so the line breaks are kept inside paragraphs only: a single
 * newline inside a list item or a heading does not break the line.
 */
export function toastMarkdownRule(instanceId: string): string {
  const markdown = `${toastScope(instanceId)} .markdown-body`;
  return `
  ${markdown} {
    color: inherit;
    background-color: transparent;
    font-size: inherit;
    line-height: inherit;
    white-space: normal;
  }
  ${markdown} p {
    white-space: ${TOAST_TEXT_WHITE_SPACE};
  }`;
}

export const ToastGlobalStyle = createGlobalStyle<ToastStyleProps>`
  ${props => toastTextWhiteSpaceRule(props.$instanceId)}
  ${props => toastMarkdownRule(props.$instanceId)}

  .ant-notification .ant-notification-notice-wrapper:has(.lowcoder-toast-${props => props.$instanceId}) {
    background: ${props => props.$background || 'inherit'};
    border-color: ${props => props.$border || 'transparent'};
    border-width: ${props => props.$borderWidth || '0'};
    border-style: ${props => props.$borderStyle || 'solid'};
    border-radius: ${props => props.$radius || '8px'};
    ${props => props.$margin ? `margin: ${props.$margin};` : ''}
    ${props => props.$padding ? `padding: ${props.$padding};` : ''}

    .ant-notification-notice {
      background: transparent;
      ${props => props.$width ? `width: ${props.$width};` : ''}
    }

    .ant-notification-notice-message,
    .ant-notification-notice-description {
      color: ${props => props.$textColor || 'inherit'};
    }

    .ant-notification-notice-close {
      color: ${props => props.$closeIconColor || 'inherit'};
    }

    .ant-notification-notice-icon-info.anticon {
      color: ${props => props.$infoIconColor || '#1890ff'};
    }

    .ant-notification-notice-icon-success.anticon {
      color: ${props => props.$successIconColor || '#52c41a'};
    }

    .ant-notification-notice-icon-warning.anticon {
      color: ${props => props.$warningIconColor || '#faad14'};
    }

    .ant-notification-notice-icon-error.anticon {
      color: ${props => props.$errorIconColor || '#ff4d4f'};
    }

    .ant-notification-notice-progress {
      ${props => props.$progressHeight ? `height: ${props.$progressHeight};` : ''}
      ${props => props.$progressBackground ? `background: ${props.$progressBackground};` : ''}
      &::-webkit-progress-bar {
        background: ${props => props.$progressBackground || '#e8e8e8'};
      }
      &::-webkit-progress-value {
        background: ${props => props.$progressColor || '#1890ff'};
      }
      &::-moz-progress-bar {
        background: ${props => props.$progressColor || '#1890ff'};
      }
    }
  }
`;
