import * as React from "react";

function Card({ className, tone = "plain", title, ...props }: React.ComponentProps<"div"> & { tone?: "plain" | "raised"; title: string }) {
  return <div className={className} {...props}>{title}</div>;
}
function CardHeader(props: React.ComponentProps<"div">) { return <div {...props} />; }
type CardTone = "plain";

export { Card, CardHeader, type CardTone };
