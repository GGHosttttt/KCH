// components/measure/ManualReadingBox.tsx
import { useState, useEffect } from "react";
import { Keyboard, Check } from "lucide-react";

interface ManualFieldConfig {
  key: string;
  label: string;
  unit: string;
  placeholder: string;
  step?: string;
  min?: number;
  max?: number;
  value: number | undefined;
}

interface Props {
  title?: string;
  fields: ManualFieldConfig[];
  onApply: (values: Record<string, number>) => void;
  disabled?: boolean;
}

export function ManualReadingBox({
  title = "បញ្ចូលទិន្នន័យដោយដៃ (Manual Fallback)",
  fields,
  onApply,
  disabled = false,
}: Props) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState<string>("");

  useEffect(() => {
    const next: Record<string, string> = {};
    for (const f of fields) {
      next[f.key] =
        f.value != null && !Number.isNaN(f.value) ? String(f.value) : "";
    }
    setDrafts(next);
  }, [fields]);

  const handleSave = () => {
    const parsed: Record<string, number> = {};
    for (const f of fields) {
      const raw = (drafts[f.key] ?? "").trim();
      const num = Number(raw);
      if (raw === "" || Number.isNaN(num) || !Number.isFinite(num)) {
        setError(`សូមបញ្ចូល ${f.label} ឱ្យត្រឹមត្រូវ (Enter valid ${f.label})`);
        return;
      }
      if (f.min != null && num < f.min) {
        setError(`${f.label} must be >= ${f.min} ${f.unit}`);
        return;
      }
      if (f.max != null && num > f.max) {
        setError(`${f.label} must be <= ${f.max} ${f.unit}`);
        return;
      }
      parsed[f.key] = num;
    }

    setError("");
    onApply(parsed);
  };

  return (
    <div className="w-full bg-amber-50/70 border border-amber-200 rounded-2xl p-3.5 text-left z-10">
      <div className="flex items-center justify-between gap-2 mb-2">
        <span className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
          <Keyboard size={14} className="text-amber-700" />
          <span>{title}</span>
        </span>
        {error && (
          <span className="text-[11px] font-semibold text-rose-600">
            {error}
          </span>
        )}
      </div>

      <div className="flex flex-wrap sm:flex-nowrap items-end gap-2">
        {fields.map((f) => (
          <div key={f.key} className="flex-1 min-w-[110px]">
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              {f.label} ({f.unit})
            </label>
            <input
              type="number"
              inputMode="decimal"
              step={f.step ?? "0.1"}
              min={f.min}
              max={f.max}
              placeholder={f.placeholder}
              disabled={disabled}
              value={drafts[f.key] ?? ""}
              onChange={(e) =>
                setDrafts((prev) => ({ ...prev, [f.key]: e.target.value }))
              }
              className="w-full px-3 py-2 rounded-xl bg-white border border-slate-300 text-sm font-bold text-slate-900 focus:outline-none focus:border-teal-600 disabled:opacity-50"
            />
          </div>
        ))}

        <button
          type="button"
          disabled={disabled}
          onClick={handleSave}
          className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 active:scale-95 text-white text-xs font-bold flex items-center gap-1.5 transition-all disabled:opacity-40 shrink-0 h-[38px]"
        >
          <Check size={15} />
          <span>រក្សាទុក (Use)</span>
        </button>
      </div>
    </div>
  );
}
