export function ZentraLogo({ size = 32 }: { size?: number }) {
  return (
    <div
      style={{ width: size, height: size }}
      className="shrink-0 rounded-xl bg-gradient-to-br from-indigo-500 via-violet-500 to-cyan-400 p-[1px] shadow-lg shadow-indigo-500/20"
    >
      <div className="flex h-full w-full items-center justify-center rounded-[11px] bg-slate-950">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          className="h-4 w-4 text-indigo-300"
          aria-hidden="true"
        >
          <path
            d="M5 7h14L5 17h14"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    </div>
  );
}
