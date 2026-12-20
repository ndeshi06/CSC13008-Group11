import { Slot } from "@radix-ui/react-slot";
import { cva } from "class-variance-authority";
import { cn } from "../../lib/utils";

const variants = cva(
  "inline-flex items-center justify-center gap-2 rounded-lg font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563eb] disabled:pointer-events-none disabled:opacity-45",
  {
    variants: {
      variant: {
        default: "bg-[#2563eb] text-white hover:bg-[#1d4ed8]",
        outline:
          "border border-[#cbd5e1] bg-white text-[#0f172a] hover:bg-[#f8fafc] hover:border-[#94a3b8]",
        ghost: "bg-transparent text-[#334155] hover:bg-[#f1f5f9]",
        danger: "bg-[#dc2626] text-white hover:bg-[#b91c1c]",
        "danger-outline":
          "border border-[#fecaca] bg-[#fef2f2] text-[#b91c1c] hover:bg-[#fee2e2] hover:border-[#f87171]",
      },
      size: {
        sm: "px-3 py-1.5 text-xs",
        default: "px-4 py-2.5 text-sm",
        lg: "px-5 py-3 text-base",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

// shadcn/ui pattern: source-owned Radix Slot + CVA button, styled for Cinema.
export function Button({ asChild = false, variant, size, className, ...props }) {
  const Component = asChild ? Slot : "button";
  return (
    <Component
      data-variant={variant ?? "default"}
      data-size={size ?? "default"}
      className={cn(variants({ variant, size }), "cinema-button", className)}
      {...props}
    />
  );
}
