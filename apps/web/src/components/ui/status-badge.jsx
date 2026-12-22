import { cn } from "../../lib/utils";

export function StatusBadge({ tone = "muted", className, children, ...props }) {
  return (
    <span
      className={cn("booking-status-pill", `tone-${tone}`, className)}
      {...props}
    >
      {children}
    </span>
  );
}
