import type { RefObject } from 'preact';
import { useEffect, useState } from 'preact/hooks';

/** The size of an element in pixels, 0 before it is on the page. */
export function useSize(element: RefObject<HTMLElement | null>): { width: number; height: number } {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const { current } = element;
    const observer = new ResizeObserver(() => setSize({ width: current!.clientWidth, height: current!.clientHeight }));
    observer.observe(current!);
    return () => observer.disconnect();
  }, []);
  return size;
}
