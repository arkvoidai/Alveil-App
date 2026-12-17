export interface DividerProps {
  label?: string;
  className?: string;
}

export function Divider({ label, className = '' }: DividerProps) {
  if (!label) {
    return (
      <hr
        className={`border-0 border-t border-[var(--line)] ${className}`}
      />
    );
  }

  return (
    <div
      role="separator"
      className={`flex items-center gap-3 ${className}`}
    >
      <span className="h-px flex-1 bg-[var(--line)]" />
      <span className="text-label-subtle">{label}</span>
      <span className="h-px flex-1 bg-[var(--line)]" />
    </div>
  );
}
