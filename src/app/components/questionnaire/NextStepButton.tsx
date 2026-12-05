// components/questionnaire/NextStepButton.tsx
import { ArrowRight } from "lucide-react";

interface NextStepButtonProps {
  onClick: () => void;
  disabled: boolean;
  label?: string;
  className?: string;
}

export function NextStepButton({
  onClick,
  disabled,
  label = "បន្ត (Next)",
  className = "",
}: NextStepButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`flex items-center justify-center space-x-2 px-6 py-2.5 rounded-xl shadow-sm font-bold active:scale-95 transition-all text-sm ${
        disabled
          ? "text-slate-400 bg-slate-200 cursor-not-allowed"
          : "text-white bg-teal-600 hover:bg-teal-700"
      } ${className}`}
    >
      <span>{label}</span>
      <ArrowRight size={20} />
    </button>
  );
}