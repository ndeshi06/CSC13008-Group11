import { Slot } from "@radix-ui/react-slot";
import { cva } from "class-variance-authority";
import { cn } from "../../lib/utils";

const variants = cva(
  "inline-flex items-center justify-center gap-2 rounded-lg font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e50914] disabled:pointer-events-none disabled:opacity-45",
  {
    variants: {
      variant: {
        default: "bg-[#e50914] text-white hover:bg-[#c40812]",
        outline:
          "border border-white/25 bg-white/10 text-white hover:bg-white/20 hover:border-white/45",
        ghost: "bg-transparent text-neutral-200 hover:bg-white/10 hover:text-white",
        danger: "bg-[#dc2626] text-white hover:bg-[#b91c1c]",
        "danger-outline":
          "border border-red-500/45 bg-red-500/15 text-red-300 hover:bg-red-500/25 hover:border-red-400",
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
