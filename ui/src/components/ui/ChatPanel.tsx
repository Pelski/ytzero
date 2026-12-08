import { forwardRef, type ReactNode, type UIEventHandler } from "react";
import { ScrollArea } from "./ScrollArea";
import { cx } from "./utils";
import "./ChatPanel.css";

/**
 * Chat surface: a header, a scrolling message log and an optional composer.
 * Transport, grouping and pin-to-bottom behaviour stay with the owner, which
 * receives the log viewport through the ref.
 */
export const ChatPanel = forwardRef<HTMLDivElement, {
  label: string;
  header: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  busy?: boolean;
  /** Announce new messages to assistive technology (off for fast public chats). */
  live?: "polite" | "off";
  className?: string;
  onScroll?: UIEventHandler<HTMLDivElement>;
}>(function ChatPanel({ label, header, children, footer, busy, live = "polite", className, onScroll }, ref) {
  return <section className={cx("ui-chat-panel", className)} aria-label={label} aria-busy={busy}>
    <div className="ui-chat-panel__header">{header}</div>
    <ScrollArea ref={ref} className="ui-chat-panel__scroll" viewportClassName="ui-chat-panel__viewport" onScroll={onScroll}>
      <div className="ui-chat-panel__log" role="log" aria-live={live} aria-relevant="additions">{children}</div>
    </ScrollArea>
    {footer && <div className="ui-chat-panel__footer">{footer}</div>}
  </section>;
});

/** Consecutive messages from one author. */
export function ChatMessageGroup({ children }: { children: ReactNode }) {
  return <div className="ui-chat-panel__group">{children}</div>;
}
