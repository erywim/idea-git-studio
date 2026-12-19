import React, { useCallback, useEffect, useRef, useState } from 'react';

interface SplitPaneProps {
  direction: 'horizontal' | 'vertical';
  initialSize: number;
  minFirst?: number;
  minSecond?: number;
  maxFirst?: number;
  lockedFirstSize?: number;
  first: React.ReactNode;
  second: React.ReactNode;
  hideFirst?: boolean;
  hideSecond?: boolean;
  /** When true, initialSize controls the second pane instead of the first */
  sizeSecond?: boolean;
}

export const SplitPane: React.FC<SplitPaneProps> = ({
  direction,
  initialSize,
  minFirst = 120,
  minSecond = 120,
  maxFirst,
  lockedFirstSize,
  first,
  second,
  hideFirst = false,
  hideSecond = false,
  sizeSecond = false,
}) => {
  const [size, setSize] = useState(initialSize);
  const [dragging, setDragging] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const startPosRef = useRef(0);
  const startSizeRef = useRef(initialSize);

  useEffect(() => {
    setSize(initialSize);
  }, [initialSize]);

  const onMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      startPosRef.current = direction === 'horizontal' ? e.clientX : e.clientY;
      startSizeRef.current = size;
      setDragging(true);
    },
    [direction, size]
  );

  useEffect(() => {
    if (!dragging) {
      return;
    }

    const onMouseMove = (e: MouseEvent) => {
      const container = containerRef.current;
      if (!container) {
        return;
      }
      const total = direction === 'horizontal' ? container.clientWidth : container.clientHeight;
      const currentPos = direction === 'horizontal' ? e.clientX : e.clientY;
      const delta = currentPos - startPosRef.current;

      const raw = sizeSecond ? startSizeRef.current - delta : startSizeRef.current + delta;
      const upper = maxFirst ?? Math.max(minFirst, total - (sizeSecond ? minFirst : minSecond));
      const lower = sizeSecond ? minSecond : minFirst;
      const clamped = Math.max(lower, Math.min(upper, raw));
      setSize(clamped);
    };

    const onMouseUp = () => setDragging(false);

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [dragging, direction, maxFirst, minFirst, minSecond, sizeSecond]);

  const isH = direction === 'horizontal';
  const dimProp = isH ? 'width' : 'height';
  const effectiveSize = lockedFirstSize ?? size;

  return (
    <div ref={containerRef} className={isH ? 'ig-split-h' : 'ig-split-v'}>
      {!hideFirst && (
        <div
          style={
            hideSecond
              ? { flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }
              : sizeSecond
                ? { flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }
                : { [dimProp]: effectiveSize, flexShrink: 0, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }
          }
        >
          {first}
        </div>
      )}
      {!hideFirst && !hideSecond && lockedFirstSize === undefined && (
        <div
          className={`${isH ? 'ig-resizer-h' : 'ig-resizer-v'}${dragging ? ' dragging' : ''}`}
          onMouseDown={onMouseDown}
        />
      )}
      {!hideSecond && (
        <div
          style={
            hideFirst
              ? { flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }
              : sizeSecond
                ? { [dimProp]: size, flexShrink: 0, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }
                : { flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }
          }
        >
          {second}
        </div>
      )}
    </div>
  );
};
