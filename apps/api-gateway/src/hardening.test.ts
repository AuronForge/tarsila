import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  CircuitBreaker,
  redactSensitive,
  signDevHeimdallJwt,
  withRetry,
} from "@tarsila/core";
import { TarsilaApiGateway } from "./index.js";

test("Observability & Resilience: log redaction, retry recovery, and circuit breaker fast-fail", async () => {
  const redacted = redactSensitive({
    apiKey: "sk-secret-123",
    authorization: "Bearer eyJhbGciOiJIUzI1NiJ9.verysecret",
    nested: { password: "123", safe: "ok" },
  }) as Record<string, unknown>;
  assert.equal(redacted.apiKey, "[REDACTED]");
  assert.equal(redacted.authorization, "[REDACTED]");
  assert.equal((redacted.nested as Record<string, unknown>).password, "[REDACTED]");
  assert.equal((redacted.nested as Record<string, unknown>).safe, "ok");

  let attempts = 0;
  const value = await withRetry(
    async () => {
      attempts++;
      if (attempts < 3) throw new Error("transient 503");
      return "recovered";
    },
    { maxAttempts: 3, baseDelayMs: 10 }
  );
  assert.equal(value, "recovered");
  assert.equal(attempts, 3);

  const cb = new CircuitBreaker({ name: "test-cb", failureThreshold: 2, resetTimeoutMs: 5000 });
  await assert.rejects(() => cb.execute(async () => { throw new Error("fail 1"); }));
  await assert.rejects(() => cb.execute(async () => { throw new Error("fail 2"); }));
  assert.equal(cb.getState(), "OPEN");
  await assert.rejects(
    () => cb.execute(async () => "should-not-run"),
    /CircuitBreaker 'test-cb' is OPEN/
  );
});

test("Heimdall Auth, Multi-Tenant Isolation, OAuth 2.1 Discovery, Prometheus Metrics & Rate Limit", async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), "tarsila-heimdall-test-"));
  const secret = "test-heimdall-secret-32chars-minimum";
  const issuer = "http://localhost:8080";
  const gateway = new TarsilaApiGateway({
    projectsRoot: tmpDir,
    silentLogs: true,
    rateLimitCapacity: 50,
    heimdall: {
      mode: "enforced",
      issuer,
      devSecret: secret,
    },
  });

  try {
    const baseUrl = await gateway.start(0);

    // 1. OAuth 2.1 Protected Resource Metadata (MCP-First Heimdall standard)
    const metaRes = await fetch(`${baseUrl}/.well-known/oauth-protected-resource`);
    assert.equal(metaRes.status, 200);
    const meta = (await metaRes.json()) as {
      authorization_servers: string[];
      scopes_supported: string[];
    };
    assert.deepEqual(meta.authorization_servers, [issuer]);
    assert.ok(meta.scopes_supported.includes("module:tarsila"));

    // 2. Unauthenticated request -> 401 with WWW-Authenticate resource_metadata
    const unauth = await fetch(`${baseUrl}/api/projects`);
    assert.equal(unauth.status, 401);
    assert.ok(unauth.headers.get("www-authenticate")?.includes("resource_metadata="));
    assert.ok(unauth.headers.get("x-request-id"));

    // 3. Token without module:tarsila entitlement -> 403
    const noModuleJwt = signDevHeimdallJwt(
      {
        iss: issuer,
        sub: "user-1",
        org_id: "org-alpha",
        roles: ["module:minerva", "minerva:admin"],
        exp: Math.floor(Date.now() / 1000) + 300,
      },
      secret
    );
    const forbiddenModule = await fetch(`${baseUrl}/api/projects`, {
      headers: { Authorization: `Bearer ${noModuleJwt}` },
    });
    assert.equal(forbiddenModule.status, 403);

    // 4. Viewer role cannot POST mutations -> 403
    const viewerJwt = signDevHeimdallJwt(
      {
        iss: issuer,
        sub: "user-viewer",
        org_id: "org-alpha",
        "urn:zitadel:iam:org:project:roles": {
          "module:tarsila": { "org-alpha": "Alpha" },
          "tarsila:viewer": { "org-alpha": "Alpha" },
        },
        exp: Math.floor(Date.now() / 1000) + 300,
      },
      secret
    );
    const forbiddenWrite = await fetch(`${baseUrl}/api/projects`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${viewerJwt}`,
      },
      body: JSON.stringify({ name: "Blocked Project" }),
    });
    assert.equal(forbiddenWrite.status, 403);

    // 5. Multi-tenant isolation: org-alpha creates project, org-beta cannot see it
    const alphaOpJwt = signDevHeimdallJwt(
      {
        iss: issuer,
        sub: "user-alpha",
        org_id: "org-alpha",
        roles: ["module:tarsila", "tarsila:operator"],
        exp: Math.floor(Date.now() / 1000) + 300,
      },
      secret
    );
    const betaOpJwt = signDevHeimdallJwt(
      {
        iss: issuer,
        sub: "user-beta",
        org_id: "org-beta",
        roles: ["module:tarsila", "tarsila:operator"],
        exp: Math.floor(Date.now() / 1000) + 300,
      },
      secret
    );

    const createAlpha = await fetch(`${baseUrl}/api/projects`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${alphaOpJwt}`,
      },
      body: JSON.stringify({ name: "Alpha Secret App" }),
    });
    assert.equal(createAlpha.status, 201);

    const listAlpha = (await (
      await fetch(`${baseUrl}/api/projects`, {
        headers: { Authorization: `Bearer ${alphaOpJwt}` },
      })
    ).json()) as { projects: Array<{ id: string }>; orgId: string };
    assert.equal(listAlpha.orgId, "org-alpha");
    assert.equal(listAlpha.projects.length, 1);

    const listBeta = (await (
      await fetch(`${baseUrl}/api/projects`, {
        headers: { Authorization: `Bearer ${betaOpJwt}` },
      })
    ).json()) as { projects: Array<{ id: string }>; orgId: string };
    assert.equal(listBeta.orgId, "org-beta");
    assert.equal(listBeta.projects.length, 0);

    // 6. Observability: /api/ready and /metrics (Prometheus)
    const readyRes = await fetch(`${baseUrl}/api/ready`);
    assert.equal(readyRes.status, 200);
    const ready = (await readyRes.json()) as { ready: boolean; heimdall: { mode: string } };
    assert.equal(ready.ready, true);
    assert.equal(ready.heimdall.mode, "enforced");

    const promRes = await fetch(`${baseUrl}/metrics`);
    assert.equal(promRes.status, 200);
    const promText = await promRes.text();
    assert.ok(promText.includes("tarsila_http_requests_total"));
    assert.ok(promText.includes("tarsila_auth_rejections_total"));

    // 7. Public Web Documentation API (/api/docs and /api/docs/:id)
    const docsRes = await fetch(`${baseUrl}/api/docs`);
    assert.equal(docsRes.status, 200);
    const docsList = (await docsRes.json()) as { docs: Array<{ id: string }> };
    assert.equal(docsList.docs.length, 9);
    assert.ok(docsList.docs.some((d) => d.id === "local-dev"));
    assert.ok(docsList.docs.some((d) => d.id === "troubleshooting"));

    const faqRes = await fetch(`${baseUrl}/api/docs/faq`);
    assert.equal(faqRes.status, 200);
    const faq = (await faqRes.json()) as { id: string; content: string };
    assert.equal(faq.id, "faq");
    assert.ok(faq.content.includes("Heimdall"));
  } finally {
    await gateway.close();
    await rm(tmpDir, { recursive: true, force: true });
  }
});
