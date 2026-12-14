import { useCallback, useRef, useState } from 'react';
import { ChevronsLeftRight } from 'lucide-react';

const clamp = (n) => Math.min(100, Math.max(0, n));

/**
 * Before/After comparison with a draggable divider (Requirement 16.1).
 * Pointer: press anywhere on the image and drag. Keyboard: the divider is a
 * focusable `role="slider"` (Arrow keys 1%, PageUp/PageDown 10%, Home/End).
 */
export default function BeforeAfterSlider({
  before,
  after,
  labelBefore = 'Before',
  labelAfter = 'After',
  className = '',
}) {
  const [pos, setPos] = useState(50);
  const [dragging, setDragging] = useState(false);
  const boxRef = useRef(null);

  const setFromClientX = useCallback((clientX) => {
    const box = boxRef.current;
    if (!box) return;
    const rect = box.getBoundingClientRect();
    if (rect.width <= 0) return;
    setPos(clamp(((clientX - rect.left) / rect.width) * 100));
  }, []);

  const onPointerDown = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDragging(true);
    setFromClientX(e.clientX);
  };
  const onPointerMove = (e) => {
    if (dragging) setFromClientX(e.clientX);
  };
  const endDrag = (e) => {
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    setDragging(false);
  };

  const onKeyDown = (e) => {
    const steps = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 };
    if (e.key in steps) {
      e.preventDefault();
      setPos((p) => clamp(p + steps[e.key]));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setPos(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setPos(100);
    }
  };

  const rounded = Math.round(pos);

  return (
    <div
      ref={boxRef}
      className={`relative select-none overflow-hidden rounded-xl touch-none ${
        dragging ? 'cursor-grabbing' : 'cursor-ew-resize'
      } ${className}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      {/* "Before" fills the frame; "After" is revealed from the left up to the divider. */}
      <img src={before} alt={labelBefore} draggable={false} className="block h-full w-full object-cover" />
      <img
        src={after}
        alt={labelAfter}
        draggable={false}
        className="absolute inset-0 h-full w-full object-cover"
        style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}
      />

      <span className="pointer-events-none absolute left-3 top-3 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur">
        {labelAfter}
      </span>
      <span className="pointer-events-none absolute right-3 top-3 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur">
        {labelBefore}
      </span>

      <div className="pointer-events-none absolute inset-y-0" style={{ left: `${pos}%` }}>
        <div className="absolute inset-y-0 -translate-x-1/2 w-0.5 bg-white/90 shadow-[0_0_8px_rgba(0,0,0,0.4)]" />
      </div>
      <div
        role="slider"
        tabIndex={0}
        aria-label={`Compare ${labelBefore} and ${labelAfter}`}
        aria-orientation="horizontal"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={rounded}
        aria-valuetext={`${rounded}% ${labelAfter} shown`}
        onKeyDown={onKeyDown}
        className="absolute top-1/2 flex h-10 w-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-cta shadow-lg outline-none ring-offset-2 ring-offset-black focus-visible:ring-2 focus-visible:ring-white"
        style={{ left: `${pos}%` }}
      >
        <ChevronsLeftRight size={18} aria-hidden="true" />
      </div>
    </div>
  );
}
