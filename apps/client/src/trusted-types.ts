interface TrustedTypePolicyFactoryLike {
  createPolicy(name: string, rules: { createScriptURL?: (input: string, type?: string, sink?: string) => string }): unknown;
}

/**
 * Trusted Types (SECURITY.md §7). The CSP enforces `require-trusted-types-for 'script'`.
 * Angular uses its own `angular` / `angular#bundler` policies. The only other sink we need is
 * `new Worker(url)` for our workers, which receive a plain URL from the bundler, so we install a
 * `default` policy that ONLY allows same-origin, root-level `worker-*.js` files emitted by our
 * build, and only for the Worker constructor. It defines no createHTML/createScript, so every
 * other untrusted sink still throws.
 */
export function installTrustedTypesPolicy(): void {
  const tt = (globalThis as { trustedTypes?: TrustedTypePolicyFactoryLike }).trustedTypes;
  if (!tt) return;
  tt.createPolicy('default', {
    createScriptURL: (input: string, _type?: string, sink?: string) => {
      const url = new URL(input, location.href);
      const sinkOk = sink === undefined || sink === 'Worker constructor';
      if (sinkOk && url.origin === location.origin && /^\/worker-[A-Za-z0-9_-]+\.js$/.test(url.pathname)) return url.href;
      throw new TypeError('Blocked by Banaan Trusted Types policy');
    },
  });
}
