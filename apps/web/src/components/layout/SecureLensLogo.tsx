export function SecureLensLogo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#A3E635]/40 bg-[#172438]">
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="text-[#A3E635]"
        >
          <path
            d="M12 2.5L4.5 5.6V11.6C4.5 16.4 7.7 20.4 12 21.8C16.3 20.4 19.5 16.4 19.5 11.6V5.6L12 2.5Z"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="11.5" r="2.8" stroke="currentColor" strokeWidth="1.8" />
          <path
            d="M14.2 13.7L16.3 15.8"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      </div>
      {!compact ? (
        <span className="text-[16px] font-semibold tracking-[-0.02em] text-[#F8FAFC]">
          SecureLens
        </span>
      ) : null}
    </div>
  );
}
