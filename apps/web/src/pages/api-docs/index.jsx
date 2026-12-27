import { useEffect } from "react";
import SwaggerUI from "swagger-ui-react";
import "swagger-ui-react/swagger-ui.css";

export function Component() {
  useEffect(() => {
    document.title = "Tài liệu API · CINEMA";
  }, []);

  return (
    <main className="min-h-screen bg-white">
      <SwaggerUI
        url="/docs/openapi.json"
        docExpansion="list"
        displayRequestDuration
        persistAuthorization={false}
      />
    </main>
  );
}
