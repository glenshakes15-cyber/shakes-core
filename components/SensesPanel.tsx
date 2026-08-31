"use client";

type HearingState = "off" | "armed" | "hearing";

export function SensesPanel({
  level,
  state,
}: {
  level: number;
  state: HearingState;
}) {
  return (
    <div className="border border-slate-700 rounded-md p-3 bg-slate-900">
      <div className="flex justify-between items-center">
        <strong>Senses</strong>
        <span className="text-sm text-slate-300">{state}</span>
      </div>
      <div className="mt-2 h-2 bg-slate-800 rounded">
        <div
          className="h-full bg-green-500 rounded transition-all"
          style={{ width: `${Math.max(0, Math.min(1, level) * 100)}%` }}
        />
      </div>
    </div>
  );
}
