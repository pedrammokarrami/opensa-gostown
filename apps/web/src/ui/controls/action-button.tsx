import { type ReactElement, type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react';

import { capturePointer } from './capture-pointer';

interface ActionButtonProps {
  /** Extra class for positioning. */
  className?: string;
  /** Button face text (also the accessible name). */
  label: string;
  /** Fired with the held state on press / release. */
  onChange: (held: boolean) => void;
}

/** A press-and-hold on-screen button (plan 055): reports `true` while held, `false` on release/cancel. */
export function ActionButton({ className, label, onChange }: ActionButtonProps): ReactElement {
  const [pressed, setPressed] = useState(false);
  const pointerRef = useRef<null | number>(null);

  // Release even when the pointer lifts outside the button (capture can fail on synthetic/lost pointers).
  useEffect(() => {
    const release = (event: PointerEvent): void => {
      if (pointerRef.current === event.pointerId) {
        pointerRef.current = null;
        setPressed(false);
        onChange(false);
      }
    };
    window.addEventListener('pointercancel', release);
    window.addEventListener('pointerup', release);

    return (): void => {
      window.removeEventListener('pointercancel', release);
      window.removeEventListener('pointerup', release);
    };
  }, [onChange]);

  const onDown = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    pointerRef.current = event.pointerId;
    capturePointer(event.currentTarget, event.pointerId);
    setPressed(true);
    onChange(true);
  };

  const onUp = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    if (pointerRef.current === null || event.pointerId === pointerRef.current) {
      pointerRef.current = null;
      setPressed(false);
      onChange(false);
    }
  };

  return (
    <button
      className={`sa-touch-btn ${pressed ? 'is-pressed' : ''} ${className ?? ''}`}
      onPointerCancel={onUp}
      onPointerDown={onDown}
      onPointerUp={onUp}
      type="button"
    >
      {label}
    </button>
  );
}
