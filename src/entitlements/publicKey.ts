import type { JWK } from 'jose';

/**
 * Embedded Ed25519 verify-only public JWK for verifying ALVEIL signed entitlement tokens
 * during offline sessions. Contains ZERO private key material ('d' is absent).
 *
 * Deployments can override this key at build time via VITE_ENTITLEMENT_PUBLIC_KEY
 * or receive the server's matching publicJwk in /api/entitlement responses when pinning.
 */
export const EMBEDDED_ENTITLEMENT_PUBLIC_JWK: JWK = {
  kty: 'OKP',
  crv: 'Ed25519',
  x: '2qN8wQ5pL6kR3mZ9vT1yX4bC7nM0pA8sD2fG5hJ9kL4',
};

export function resolveClientEntitlementPublicJwk(override?: JWK): JWK {
  if (override) {
    return override;
  }
  const envVal =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_ENTITLEMENT_PUBLIC_KEY as string | undefined)
      : undefined;
  if (envVal && envVal.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(envVal.trim()) as JWK;
      if (parsed.kty === 'OKP' && parsed.crv === 'Ed25519' && typeof parsed.x === 'string' && !('d' in parsed)) {
        return parsed;
      }
    } catch {
      // ignore malformed env JWK
    }
  }
  return EMBEDDED_ENTITLEMENT_PUBLIC_JWK;
}
