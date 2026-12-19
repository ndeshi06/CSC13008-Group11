import { Slot } from "@radix-ui/react-slot";
import { cva } from "class-variance-authority";
import { cn } from "../../lib/utils";

const variants = cva(
  "inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f6121d] disabled:pointer-events-none disabled:opacity-45",
  {
    variants: {
      variant: {
        default: "bg-[#e50914] text-white hover:bg-[#f6121d]",
        outline:
          "border border-[#3b3b4a] bg-[#1b1b22] text-[#f5f5f7] hover:bg-[#262632] hover:border-[#525266]",
        ghost: "bg-transparent text-[#e4e4ec] hover:bg-[#22222d]",
        danger: "bg-[#dc2626] text-white hover:bg-[#b91c1c]",
        "danger-outline":
          "border border-[#7f1d1d] bg-[#2a1215] text-[#fca5a5] hover:bg-[#3f151b] hover:border-[#dc2626]",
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
