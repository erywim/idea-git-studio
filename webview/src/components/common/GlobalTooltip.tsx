import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface ActiveTip {
  text: string;
  anchorRect: DOMRect;
  preferRight: boolean;
}

const TOOLTIP_CLASSES = [
  'ig-icon-btn',
  'ig-search-toggle',
  'ig-tab-close',
  'ig-hunk-gutter-btn',
  'ig-merge-arrow-btn',
  'ig-branch-fav-btn',
  'ig-sync-badge',
];

function isTooltipEligible(el: HTMLElement): boolean {
  if (el.tagName === 'BUTTON' || el.hasAttribute('data-tooltip')) {
    return true;
  }
  return TOOLTIP_CLASSES.some((cls) => el.classList.contains(cls));
}

function findTooltipHost(start: EventTarget | null): HTMLElement | null {
  let node = start instanceof Element ? start : null;
  while (node && node !== document.body) {
    if (node instanceof HTMLElement && isTooltipEligible(node)) {
      const nativeTitle = node.getAttribute('title');
      if (nativeTitle) {
        node.setAttribute('data-tooltip', nativeTitle);
        if (!node.hasAttribute('aria-label')) {
          node.setAttribute('aria-label', nativeTitle);
        }
        node.removeAttribute('title');
      }
      if (node.getAttribute('data-tooltip')) {
        return node;
      }
    }
    node = node.parentElement;
  }
  return null;
}

/**
 * Delegated IntelliJ IDEA-style instant hover tooltip.
 * Intercepts buttons and small icon controls (including disabled buttons, which suppress
 * native mouseover in Chromium) via pointer hit-testing and clamps inside the viewport.
 */
export const GlobalTooltip: React.FC = () => {
  const [tip, setTip] = useState<ActiveTip | null>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: -9999, top: -9999 });
  const timerRef = useRef<number | undefined>(undefined);
  const currentElRef = useRef<HTMLElement | null>(null);
  const tipVisibleRef = useRef(false);

  useEffect(() => {
    tipVisibleRef.current = Boolean(tip);
  }, [tip]);

  useEffect(() => {
    const observerRef = { current: null as MutationObserver | null };

    const clear = () => {
      window.clearTimeout(timerRef.current);
      observerRef.current?.disconnect();
      observerRef.current = null;
      currentElRef.current = null;
      setTip(null);
    };

    const activateHost = (host: HTMLElement | null) => {
      if (!host) {
        if (currentElRef.current) {
          clear();
        }
        return;
      }

      const text = host.getAttribute('data-tooltip') || '';
      if (!text) {
        clear();
        return;
      }

      if (host === currentElRef.current) {
        if (tipVisibleRef.current) {
          setTip((prev) => (prev && prev.text !== text ? { ...prev, text } : prev));
        }
        return;
      }

      window.clearTimeout(timerRef.current);
      observerRef.current?.disconnect();
      currentElRef.current = host;

      const mo = new MutationObserver(() => {
        if (currentElRef.current !== host || !tipVisibleRef.current) {
          return;
        }
        const latest = host.getAttribute('data-tooltip') || host.getAttribute('title') || '';
        if (latest) {
          setTip((prev) => (prev && prev.text !== latest ? { ...prev, text: latest } : prev));
        }
      });
      mo.observe(host, { attributes: true, attributeFilter: ['data-tooltip', 'title'] });
      observerRef.current = mo;

      const preferRight = Boolean(host.closest('.ig-branch-vbar'));
      const show = () => {
        if (currentElRef.current !== host || !document.contains(host)) {
          return;
        }
        setTip({
          text: host.getAttribute('data-tooltip') || text,
          anchorRect: host.getBoundingClientRect(),
          preferRight,
        });
      };

      // Scrubbing directly between toolbar icons updates instantaneously; initial hover waits 120ms.
      if (tipVisibleRef.current) {
        show();
      } else {
        timerRef.current = window.setTimeout(show, 120);
      }
    };

    const resolveAtPoint = (target: EventTarget | null, clientX: number, clientY: number) => {
      const direct = findTooltipHost(target);
      if (direct) {
        return direct;
      }
      // Disabled <button disabled> suppresses mouseover in Chromium and delivers mousemove to its parent.
      // elementFromPoint still hit-tests the disabled button and its child SVG.
      const hit = document.elementFromPoint(clientX, clientY);
      if (hit && hit !== target) {
        return findTooltipHost(hit);
      }
      return null;
    };

    const onMouseMove = (e: MouseEvent) => {
      activateHost(resolveAtPoint(e.target, e.clientX, e.clientY));
    };

    const onMouseOver = (e: MouseEvent) => {
      activateHost(resolveAtPoint(e.target, e.clientX, e.clientY));
    };

    const onMouseLeaveDoc = () => clear();

    document.addEventListener('mouseover', onMouseOver, true);
    document.addEventListener('mousemove', onMouseMove, true);
    document.documentElement.addEventListener('mouseleave', onMouseLeaveDoc);
    document.addEventListener('mousedown', clear, true);
    document.addEventListener('scroll', clear, true);
    window.addEventListener('blur', clear);
    return () => {
      window.clearTimeout(timerRef.current);
      observerRef.current?.disconnect();
      document.removeEventListener('mouseover', onMouseOver, true);
      document.removeEventListener('mousemove', onMouseMove, true);
      document.documentElement.removeEventListener('mouseleave', onMouseLeaveDoc);
      document.removeEventListener('mousedown', clear, true);
      document.removeEventListener('scroll', clear, true);
      window.removeEventListener('blur', clear);
    };
  }, []);

  useLayoutEffect(() => {
    if (!tip || !tipRef.current) {
      return;
    }
    const rect = tipRef.current.getBoundingClientRect();
    const a = tip.anchorRect;
    const pad = 6;
    let left: number;
    let top: number;

    if (tip.preferRight) {
      left = a.right + 6;
      top = a.top + (a.height - rect.height) / 2;
    } else {
      left = a.left + (a.width - rect.width) / 2;
      top = a.bottom + 6;
      if (top + rect.height > window.innerHeight - pad) {
        top = a.top - rect.height - 6;
      }
    }

    left = Math.max(pad, Math.min(left, window.innerWidth - rect.width - pad));
    top = Math.max(pad, Math.min(top, window.innerHeight - rect.height - pad));
    setPos({ left, top });
  }, [tip]);

  if (!tip) {
    return null;
  }

  return createPortal(
    <div ref={tipRef} className="ig-tooltip" style={{ left: pos.left, top: pos.top }}>
      {tip.text}
    </div>,
    document.body
  );
};
