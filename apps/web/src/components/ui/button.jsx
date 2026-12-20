import { Slot } from "@radix-ui/react-slot";
import { cva } from "class-variance-authority";
import { cn } from "../../lib/utils";

const variants = cva(
  "inline-flex items-center justify-center gap-2 rounded-lg font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e50914] disabled:pointer-events-none disabled:opacity-45",
  {
    variants: {
      variant: {
        default: "bg-[#e50914] text-white hover:bg-[#c80812]",
        outline:
          "border border-[#343642] bg-[#1c1d24] text-[#f3f4f6] hover:bg-[#252732] hover:border-[#4b4e5f]",
        ghost: "bg-transparent text-[#d8dae3] hover:bg-[#22242e]",
        danger: "bg-[#dc2626] text-white hover:bg-[#b91c1c]",
        "danger-outline":
          "border border-[#7f1d1d] bg-[#261315] text-[#fca5a5] hover:bg-[#38171b] hover:border-[#dc2626]",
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
