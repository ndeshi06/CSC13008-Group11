import { Slot } from "@radix-ui/react-slot";
import { cva } from "class-variance-authority";
import { cn } from "../../lib/utils";
const variants = cva(
  "inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-700 disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "bg-[#183e39] text-white hover:bg-[#24574f]",
        outline:
          "border border-[#cbd5ce] bg-white text-[#183e39] hover:bg-[#edf2ed]",
      },
    },
    defaultVariants: { variant: "default" },
  },
);
// shadcn/ui pattern: source-owned Radix Slot + CVA button, styled for Cinema.
export function Button({ asChild = false, variant, className, ...props }) {
  const Component = asChild ? Slot : "button";
  return (
    <Component
      data-variant={variant ?? "default"}
      className={cn(variants({ variant }), "cinema-button", className)}
      {...props}
    />
  );
}
