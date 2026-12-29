import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: ReactNode;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'bg-[#A3E635] text-[#0B1220] hover:bg-[#B5EF52] font-semibold border border-[#A3E635]/90',
  secondary:
    'bg-[#172438] text-[#F8FAFC] hover:bg-[#1E2F49] border border-slate-500/25 hover:border-slate-400/35 font-medium',
  ghost:
    'bg-transparent text-[#A8B6C9] hover:text-[#F8FAFC] hover:bg-[#172438] border border-transparent font-medium',
  danger:
    'bg-[#F87171]/12 text-[#FCA5A5] hover:bg-[#F87171]/20 border border-[#F87171]/35 font-medium',
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-[13px] rounded-md gap-1.5',
  md: 'h-9 px-4 text-[14px] rounded-md gap-2',
  lg: 'h-11 px-5 text-[14px] rounded-md gap-2',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  icon,
  disabled,
  className,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cn(
        'inline-flex items-center justify-center whitespace-nowrap transition-colors duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed',
        variantClasses[variant],
        sizeClasses[size],
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" /> : icon}
      {children}
    </button>
  );
}
