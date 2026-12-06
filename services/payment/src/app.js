import express from "express";

const app = express();

app.disable("x-powered-by");
app.use(express.json({ limit: "100kb" }));

app.get("/", (req, res) => {
  res.json({
    message: "Payment Service is running",
    service: "payment-service",
  });
});

app.get("/health", (req, res) => {
  res.status(200).json({
    status: "ok",
    service: "payment-service",
    timestamp: new Date().toISOString(),
    uptime: Math.floor(process.uptime()),
  });
});

export default app;
