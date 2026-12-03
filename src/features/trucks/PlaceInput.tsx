import { useState } from 'react';
import { AutoComplete } from 'antd';

/**
 * Loading place of a flow: pick one of the known places or type a new one. Commits on blur, Enter
 * or a pick (no store write per key stroke).
 */
export function PlaceInput({
  value,
  places,
  onChange,
}: {
  value: string;
  places: readonly string[];
  onChange: (place: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = (v: string | null) => {
    const next = (v ?? '').trim();
    if (next && next !== value) onChange(next);
    setDraft(null);
  };
  const text = (draft ?? '').toLowerCase();
  return (
    <AutoComplete
      size="small"
      style={{ width: 200 }}
      value={draft ?? value}
      options={places
        .filter((p) => !text || p.toLowerCase().includes(text))
        .map((p) => ({ value: p, label: p }))}
      onChange={(v: string) => setDraft(v)}
      onSelect={(v: string) => commit(v)}
      onBlur={() => commit(draft)}
      onKeyDown={(e) => e.key === 'Enter' && commit(draft)}
    />
  );
}
