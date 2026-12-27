import { useState } from 'preact/hooks';

/**
 * For a group that needs at least one choice. A click that would take the last one changes nothing, so the group has to
 * say why. `refuse` starts that, and the next change of `selected` ends it.
 */
export function useRefusal<Selected>(selected: Selected) {
  const [refused, setRefused] = useState<{ selected: Selected } | null>(null);
  return { isRefused: refused?.selected === selected, refuse: () => setRefused({ selected }) };
}
