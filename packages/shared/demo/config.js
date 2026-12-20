export function assertDemoSeedAllowed(env) {
  if (env.NODE_ENV === 'production' || env.DEMO_SEED_ENABLED !== 'true') {
    throw new Error('Demo seed requires DEMO_SEED_ENABLED=true outside production.');
  }
}

export function paymentManifestPath(env) {
  if (!env.DEMO_PAYMENT_MANIFEST?.trim()) {
    throw new Error('Set DEMO_PAYMENT_MANIFEST to the path shared by the demo seed commands.');
  }
  return env.DEMO_PAYMENT_MANIFEST;
}
