import { cn } from "../../lib/utils";

export function StatePanel({
  icon,
  title,
  description,
  requestId,
  role = "status",
  tone = "neutral",
  headingLevel = 2,
  actions,
  className,
  children,
}) {
  const Heading = headingLevel === 1 ? "h1" : "h2";

  return (
    <section className={cn("state-panel", `state-panel-${tone}`, className)} role={role}>
      {icon && <span className="empty-icon">{icon}</span>}
      {title && <Heading>{title}</Heading>}
      {description && <p>{description}</p>}
      {requestId && <p className="muted">Mã tra cứu lỗi: {requestId}</p>}
      {children}
      {actions && <div className="state-actions">{actions}</div>}
    </section>
  );
}
