import { Slot } from "@radix-ui/react-slot";
import { cva } from "class-variance-authority";
import { cn } from "../../lib/utils";

const variants = cva(
  "inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-700 disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "bg-[#183e39] text-white hover:bg-[#21524b]",
        outline:
          "border border-[#c6d2c3] bg-white text-[#183e39] hover:bg-[#eff3ec]",
        ghost: "bg-transparent text-[#183e39] hover:bg-[#eff3ec]",
        danger: "bg-[#992620] text-white hover:bg-[#7f1e19]",
        "danger-outline":
          "border border-[#efc5c0] bg-white text-[#992620] hover:bg-[#fceae8]",
      },
      size: {
        sm: "px-3.5 py-2 text-xs",
        default: "px-5 py-3 text-sm",
        lg: "px-6 py-3.5 text-base",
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
