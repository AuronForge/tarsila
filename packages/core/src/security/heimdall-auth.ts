import crypto from "node:crypto";

export type HeimdallAuthMode = "off" | "optional" | "enforced";
export type TarsilaRole = "tarsila:viewer" | "tarsila:operator" | "tarsila:admin";

export interface HeimdallIdentity {
  authenticated: boolean;
  sub: string;
  email?: string;
  orgId: string;
  roles: string[];
  actorSub?: string; // RFC 8693 Token Exchange actor claim (`act.sub`)
}

export interface HeimdallConfig {
  mode: HeimdallAuthMode;
  issuer: string;
  jwksUrl: string;
  entitlementRole: string;
  devSecret?: string;
}

interface JwtHeader {
  alg?: string;
  kid?: string;
  typ?: string;
}

interface JwkKey {
  kid?: string;
  kty: string;
  [k: string]: unknown;
}

function base64UrlDecode(segment: string): Buffer {
  const padded = segment.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + "=".repeat(padLen), "base64");
}

function base64UrlEncode(buf: Buffer): string {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Helper to sign HS256 JWTs for local dev and automated tests.
 */
export function signDevHeimdallJwt(
  payload: Record<string, unknown>,
  secret: string
): string {
  const header = base64UrlEncode(Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const body = base64UrlEncode(Buffer.from(JSON.stringify(payload)));
  const sig = crypto.createHmac("sha256", secret).update(`${header}.${body}`).digest();
  return `${header}.${body}.${base64UrlEncode(sig)}`;
}

export function loadHeimdallConfig(overrides: Partial<HeimdallConfig> = {}): HeimdallConfig {
  const issuer = (overrides.issuer ?? process.env.HEIMDALL_ISSUER ?? "http://localhost:8080").replace(
    /\/+$/,
    ""
  );
  const envMode = process.env.HEIMDALL_AUTH_MODE?.toLowerCase() as HeimdallAuthMode | undefined;
  const mode: HeimdallAuthMode =
    overrides.mode ??
    envMode ??
    (process.env.HEIMDALL_ISSUER || process.env.HEIMDALL_DEV_SECRET ? "enforced" : "off");

  return {
    mode,
    issuer,
    jwksUrl: overrides.jwksUrl ?? process.env.HEIMDALL_JWKS_URL ?? `${issuer}/oauth/v2/keys`,
    entitlementRole: overrides.entitlementRole ?? "module:tarsila",
    devSecret: overrides.devSecret ?? process.env.HEIMDALL_DEV_SECRET,
  };
}

export function buildOAuthProtectedResourceMetadata(
  resourceUrl: string,
  issuerUrl: string
): Record<string, unknown> {
  return {
    resource: resourceUrl,
    authorization_servers: [issuerUrl],
    bearer_methods_supported: ["header"],
    scopes_supported: [
      "openid",
      "profile",
      "email",
      "module:tarsila",
      "tarsila:viewer",
      "tarsila:operator",
      "tarsila:admin",
    ],
  };
}

export class HeimdallAuthError extends Error {
  readonly statusCode: 401 | 403;
  constructor(statusCode: 401 | 403, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

export class HeimdallAuthGuard {
  readonly config: HeimdallConfig;
  private jwksCache: { keys: JwkKey[]; fetchedAt: number } | null = null;

  constructor(overrides: Partial<HeimdallConfig> = {}) {
    this.config = loadHeimdallConfig(overrides);
  }

  private async fetchJwks(): Promise<JwkKey[]> {
    const now = Date.now();
    if (this.jwksCache && now - this.jwksCache.fetchedAt < 300_000) {
      return this.jwksCache.keys;
    }
    const res = await fetch(this.config.jwksUrl);
    if (!res.ok) {
      throw new HeimdallAuthError(401, `Falha ao buscar JWKS do Heimdall (${res.status}).`);
    }
    const data = (await res.json()) as { keys?: JwkKey[] };
    const keys = data.keys ?? [];
    this.jwksCache = { keys, fetchedAt: now };
    return keys;
  }

  private async verifySignature(token: string): Promise<Record<string, unknown>> {
    const parts = token.split(".");
    if (parts.length !== 3) {
      throw new HeimdallAuthError(401, "JWT malformado.");
    }
    const [headerB64, payloadB64, sigB64] = parts;
    const header = JSON.parse(base64UrlDecode(headerB64).toString("utf8")) as JwtHeader;
    const payload = JSON.parse(base64UrlDecode(payloadB64).toString("utf8")) as Record<
      string,
      unknown
    >;

    const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, "utf8");
    const signature = base64UrlDecode(sigB64);

    if (header.alg === "HS256" && this.config.devSecret) {
      const expected = crypto
        .createHmac("sha256", this.config.devSecret)
        .update(signingInput)
        .digest();
      if (
        expected.length !== signature.length ||
        !crypto.timingSafeEqual(expected, signature)
      ) {
        throw new HeimdallAuthError(401, "Assinatura JWT invalida.");
      }
    } else if (header.alg === "RS256" || header.alg === "ES256") {
      const keys = await this.fetchJwks();
      const jwk = header.kid ? keys.find((k) => k.kid === header.kid) : keys[0];
      if (!jwk) {
        throw new HeimdallAuthError(401, "Chave JWKS nao encontrada no Heimdall.");
      }
      const pubKey = crypto.createPublicKey({ key: jwk as crypto.JsonWebKey, format: "jwk" });
      const valid = crypto.verify(
        "sha256",
        signingInput,
        pubKey,
        signature
      );
      if (!valid) {
        throw new HeimdallAuthError(401, "Assinatura JWT RS256/ES256 invalida.");
      }
    } else {
      throw new HeimdallAuthError(401, `Algoritmo JWT nao suportado: ${header.alg ?? "none"}`);
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof payload.exp === "number" && payload.exp < nowSec) {
      throw new HeimdallAuthError(401, "Token Heimdall expirado.");
    }
    if (
      this.config.issuer &&
      typeof payload.iss === "string" &&
      payload.iss.replace(/\/+$/, "") !== this.config.issuer
    ) {
      throw new HeimdallAuthError(401, "Issuer do token nao corresponde ao Heimdall.");
    }

    return payload;
  }

  private extractRoles(payload: Record<string, unknown>): string[] {
    const out = new Set<string>();
    if (Array.isArray(payload.roles)) {
      for (const r of payload.roles) {
        if (typeof r === "string") out.add(r);
      }
    }
    const zitadelRoles = payload["urn:zitadel:iam:org:project:roles"];
    if (zitadelRoles && typeof zitadelRoles === "object") {
      for (const key of Object.keys(zitadelRoles as Record<string, unknown>)) {
        out.add(key);
      }
    }
    if (typeof payload.scope === "string") {
      for (const s of payload.scope.split(/\s+/)) {
        if (s) out.add(s);
      }
    }
    return [...out];
  }

  async authenticate(
    authHeader: string | undefined,
    requiredRole: TarsilaRole = "tarsila:viewer"
  ): Promise<HeimdallIdentity> {
    if (this.config.mode === "off") {
      return {
        authenticated: false,
        sub: "local-dev",
        orgId: "local",
        roles: [this.config.entitlementRole, "tarsila:admin"],
      };
    }

    const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!token) {
      if (this.config.mode === "optional") {
        return {
          authenticated: false,
          sub: "local-dev",
          orgId: "local",
          roles: [this.config.entitlementRole, "tarsila:admin"],
        };
      }
      throw new HeimdallAuthError(401, "Token Bearer do Heimdall obrigatorio.");
    }

    const payload = await this.verifySignature(token);
    const roles = this.extractRoles(payload);

    const hasEntitlement =
      roles.includes(this.config.entitlementRole) ||
      roles.includes("tarsila:admin") ||
      roles.includes("org:owner");

    if (!hasEntitlement) {
      throw new HeimdallAuthError(
        403,
        `Workspace sem entitlement '${this.config.entitlementRole}' no Heimdall.`
      );
    }

    const roleHierarchy: Record<TarsilaRole, string[]> = {
      "tarsila:viewer": ["tarsila:viewer", "tarsila:operator", "tarsila:admin", "org:owner", "org:admin"],
      "tarsila:operator": ["tarsila:operator", "tarsila:admin", "org:owner", "org:admin"],
      "tarsila:admin": ["tarsila:admin", "org:owner"],
    };

    const allowedRoles = roleHierarchy[requiredRole];
    if (!roles.some((r) => allowedRoles.includes(r))) {
      throw new HeimdallAuthError(403, `Permissao insuficiente: requer '${requiredRole}'.`);
    }

    const orgId = String(
      payload.org_id ??
        payload["urn:zitadel:iam:user:resourceowner:id"] ??
        payload["urn:zitadel:iam:org:id"] ??
        "default"
    );

    const act = payload.act as { sub?: string } | undefined;

    return {
      authenticated: true,
      sub: String(payload.sub ?? "unknown"),
      email: typeof payload.email === "string" ? payload.email : undefined,
      orgId,
      roles,
      actorSub: act?.sub,
    };
  }
}
