import test from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import cors from "@fastify/cors";
import { createCorsOptions, isCorsOriginAllowed } from "./cors.js";

test("allows Capacitor origins and returns a clean preflight response", async (t) => {
  const app = Fastify();
  await app.register(cors, createCorsOptions(["https://preview.example.test"]));
  app.get("/health", async () => ({ status: "ok" }));
  t.after(() => app.close());

  const origins = [
    "https://localhost",
    "capacitor://localhost",
    "http://localhost",
    "https://preview.example.test",
  ];

  for (const origin of origins) {
    const response = await app.inject({
      method: "OPTIONS",
      url: "/health",
      headers: {
        origin,
        "access-control-request-method": "GET",
      },
    });

    assert.equal(response.statusCode, 204);
    assert.equal(response.headers["access-control-allow-origin"], origin);
    assert.match(response.headers["access-control-allow-methods"], /OPTIONS/);
  }
});

test("allows requests without an Origin header", async (t) => {
  const app = Fastify();
  await app.register(cors, createCorsOptions([]));
  app.get("/health", async () => ({ status: "ok" }));
  t.after(() => app.close());

  const response = await app.inject({ method: "GET", url: "/health" });

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), { status: "ok" });
  assert.equal(isCorsOriginAllowed(undefined, []), true);
});

test("allows mandatory mobile origins alongside environment origins only", () => {
  const configuredOrigins = ["https://preview.example.test"];

  assert.equal(
    isCorsOriginAllowed("capacitor://localhost", configuredOrigins),
    true,
  );
  assert.equal(
    isCorsOriginAllowed("https://preview.example.test", configuredOrigins),
    true,
  );
  assert.equal(
    isCorsOriginAllowed("https://untrusted.example.test", configuredOrigins),
    false,
  );
});
