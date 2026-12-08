import { cloneElement, createElement, isValidElement, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cx } from "./utils";
import { remoteNavigationOn } from "../../remoteNavigationMode";
import { isInPopoverBranch, PopoverBranchContext } from "./PopoverTree";
import { chooseVerticalPopoverPlacement, type VerticalPopoverPlacement } from "./popoverPlacement";
import "./FloatingPopover.css";

/** A fullscreen element hides everything outside it, so the surface joins it when it holds the trigger; a media element or iframe cannot show children. */
function popoverHost(trigger: Node | null): HTMLElement {
  const fullscreen = document.fullscreenElement;
  return fullscreen instanceof HTMLElement && !(fullscreen instanceof HTMLMediaElement) && !(fullscreen instanceof HTMLIFrameElement) && fullscreen.contains(trigger) ? fullscreen : document.body;
}

export function FloatingPopover({ trigger, children, open, onOpenChange, align = "start", className, triggerClassName, gap = 8, toggleOnTriggerClick = true, preferTop = false }: { trigger: ReactElement; children: ReactNode; open: boolean; onOpenChange: (open: boolean) => void; align?: "start" | "center" | "end"; className?: string; triggerClassName?: string; gap?: number; /** Inputs can control visibility from their value without clicks toggling the surface. */ toggleOnTriggerClick?: boolean; /** Open above the trigger whenever it fits, like a player control bar's menus. */ preferTop?: boolean }) {
  const triggerRef = useRef<HTMLSpanElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const parentBranch = useContext(PopoverBranchContext);
  const popoverId = useId();
  const branch = [...parentBranch, popoverId];
  const [style, setStyle] = useState<CSSProperties>({ visibility: "hidden" });
  const [present, setPresent] = useState(open);
  const [closing, setClosing] = useState(false);
  const [placement, setPlacement] = useState<VerticalPopoverPlacement>("bottom");

  const position = () => {
    const triggerRect = triggerRef.current?.getBoundingClientRect();
    const content = contentRef.current;
    if (!triggerRect || !content) return;
    const margin = 8;
    const width = content.offsetWidth;
    const height = content.offsetHeight;
    const rawLeft = align === "end" ? triggerRect.right - width : align === "center" ? triggerRect.left + triggerRect.width / 2 - width / 2 : triggerRect.left;
    const left = Math.min(Math.max(margin, rawLeft), window.innerWidth - width - margin);
    const spaceAbove = Math.max(0, triggerRect.top - gap - margin);
    const spaceBelow = Math.max(0, window.innerHeight - triggerRect.bottom - gap - margin);
    const nextPlacement = preferTop && height <= spaceAbove ? "top" : chooseVerticalPopoverPlacement({ spaceAbove, spaceBelow, contentHeight: height });
    const top = nextPlacement === "bottom" ? triggerRect.bottom + gap : Math.max(margin, triggerRect.top - gap - height);
    setPlacement(nextPlacement);
    setStyle({ left, top, visibility: "visible" });
  };

  useLayoutEffect(position, [open, present, align, gap]);
  useEffect(() => {
    if (!open || !contentRef.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(position);
    observer.observe(contentRef.current);
    return () => observer.disconnect();
  }, [open, present]);
  useEffect(() => {
    if (open) {
      setPresent(true);
      setClosing(false);
      return;
    }
    if (!present) return;
    if (remoteNavigationOn() && contentRef.current?.contains(document.activeElement)) (triggerRef.current?.firstElementChild as HTMLElement | null)?.focus({ preventScroll: true });
    setClosing(true);
    const timer = window.setTimeout(() => setPresent(false), 160);
    return () => window.clearTimeout(timer);
  }, [open, present]);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!triggerRef.current?.contains(event.target as Node) && !contentRef.current?.contains(event.target as Node) && !isInPopoverBranch(event.target, popoverId)) onOpenChange(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // Focus inside the surface would be lost when it closes; hand it back to the control that opened it.
      if (contentRef.current?.contains(document.activeElement)) triggerRef.current?.querySelector<HTMLElement>("button, a, input, [tabindex]")?.focus({ preventScroll: true });
      onOpenChange(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", onKey); window.removeEventListener("resize", position); window.removeEventListener("scroll", position, true); };
  }, [open, onOpenChange]);

  const triggerElement = isValidElement(trigger) ? cloneElement(trigger as ReactElement<Record<string, unknown>>, { "aria-expanded": open }) : createElement("span", null, trigger);
  return <PopoverBranchContext.Provider value={branch}>
    <span className={cx("ui-floating-popover__trigger", triggerClassName)} ref={triggerRef} data-popover-branch={branch.join(" ")} onClick={() => { if (toggleOnTriggerClick) onOpenChange(!open); }}>{triggerElement}</span>
    {present && createPortal(<div ref={contentRef} data-popover-branch={branch.join(" ")} className={cx("ui-floating-popover__content", className)} style={style} data-placement={placement} data-state={closing ? "closed" : "open"} onMouseDown={(event) => event.stopPropagation()}>{children}</div>, popoverHost(triggerRef.current))}
  </PopoverBranchContext.Provider>;
}
