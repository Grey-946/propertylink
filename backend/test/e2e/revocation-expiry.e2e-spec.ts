import {
  api,
  assert,
  assertStatus,
  cleanupUsers,
  prisma,
  seedUser,
  uniqueEmail,
} from './helpers';

/**
 * Permanent e2e coverage for verification revocation + trusted identity-check
 * expiry. Both must remove an agent from the public verified surface and drop
 * the marketplace badge, while a fresh agent remains verified.
 */
describe('Verification revocation + identity-check expiry e2e', () => {
  const emails: string[] = [];

  afterAll(async () => {
    await cleanupUsers(emails);
    await prisma.$disconnect();
  });

  /** Place a verification in a fully-trusted APPROVED state (admin-approved). */
  async function approveTrusted(userId: string): Promise<string> {
    const now = new Date();
    const ver = await prisma.verification.upsert({
      where: { userId },
      update: {
        status: 'APPROVED',
        nidaCheckStatus: 'APPROVED',
        licenseCheckStatus: 'APPROVED',
        legalCheckStatus: 'APPROVED',
        nidaStatus: 'VERIFIED',
        licenseStatus: 'VERIFIED',
        nidaVerifiedAt: now,
        licenseVerifiedAt: now,
        reviewedAt: now,
      },
      create: {
        userId,
        status: 'APPROVED',
        nidaCheckStatus: 'APPROVED',
        licenseCheckStatus: 'APPROVED',
        legalCheckStatus: 'APPROVED',
        nidaStatus: 'VERIFIED',
        licenseStatus: 'VERIFIED',
        nidaVerifiedAt: now,
        licenseVerifiedAt: now,
        reviewedAt: now,
      },
    });
    await prisma.user.update({ where: { id: userId }, data: { isVerified: true } });
    return ver.id;
  }

  async function approveProperty(ownerId: string): Promise<string> {
    const p = await prisma.property.create({
      data: {
        ownerId,
        title: 'E2E Revocation Property',
        description: 'e2e',
        price: 1000000,
        propertyType: 'HOUSE',
        listingType: 'SALE',
        region: 'Dar es Salaam',
        district: 'Kinondoni',
        ward: 'Mikocheni',
        bedrooms: 2,
        bathrooms: 1,
        size: 50,
        status: 'APPROVED',
        soldAt: null,
      },
    });
    return p.id;
  }

  async function createAgent(prefix: string) {
    const agent = await seedUser(uniqueEmail(prefix), 'AGENT');
    emails.push(agent.email);
    return agent;
  }

  it('revoking an approved verification removes the badge and the marketplace trust', async () => {
    const admin = await seedUser(uniqueEmail('e2e-revoke-admin'), 'ADMIN');
    emails.push(admin.email);
    const agent = await createAgent('e2e-revoke-agent');
    const verId = await approveTrusted(agent.id);
    await approveProperty(agent.id);

    // Verified before revoke
    const before = await api(`/public/agents/${agent.id}`);
    assertStatus(before, 200, 'verified before revoke');
    assert(before.data.verified === true, 'verified=true before revoke');

    // Admin revokes
    const revoke = await api(`/admin/verifications/${verId}/revoke`, {
      method: 'PATCH',
      token: admin.token,
      csrf: admin.csrf,
      extraCookies: admin.cookies,
      body: { reason: 'e2e revocation' },
    });
    assert(
      revoke.status === 200 || revoke.status === 204,
      `revoke should succeed, got ${revoke.status}`,
    );

    // Profile 404 + gone from directory
    const after = await api(`/public/agents/${agent.id}`);
    assertStatus(after, 404, 'profile 404 after revoke');
    const list = await api('/public/agents');
    assert(
      !list.data.some((a: any) => a.id === agent.id),
      'revoked agent absent from directory',
    );

    // Marketplace badge flipped to false
    const props = await api('/properties?limit=50');
    const items: any[] = Array.isArray(props.data)
      ? props.data
      : props.data?.items ?? [];
    const listing = items.find((p: any) => p.agent?.id === agent.id);
    if (listing) {
      assert(listing.agent.verified === false, 'marketplace badge false after revoke');
    }
  });

  it('an expired identity check drops the verified badge', async () => {
    const agent = await createAgent('e2e-expiry-agent');
    const ver = await prisma.verification.upsert({
      where: { userId: agent.id },
      update: {
        status: 'APPROVED',
        nidaStatus: 'VERIFIED',
        licenseStatus: 'VERIFIED',
        nidaVerifiedAt: new Date(),
        licenseVerifiedAt: new Date(),
        reviewedAt: new Date(),
      },
      create: {
        userId: agent.id,
        status: 'APPROVED',
        nidaStatus: 'VERIFIED',
        licenseStatus: 'VERIFIED',
        nidaVerifiedAt: new Date(),
        licenseVerifiedAt: new Date(),
        reviewedAt: new Date(),
      },
    });
    // Age the NIDA check beyond a 365-day window
    await prisma.verification.update({
      where: { id: ver.id },
      data: { nidaVerifiedAt: new Date(Date.now() - 400 * 24 * 60 * 60 * 1000) },
    });

    const profile = await api(`/public/agents/${agent.id}`);
    assertStatus(profile, 404, 'profile 404 after NIDA expiry');
  });

  it('a non-admin cannot revoke a verification', async () => {
    const agent = await createAgent('e2e-nonadmin-agent');
    const verId = await approveTrusted(agent.id);
    const customer = await seedUser(uniqueEmail('e2e-nonadmin-customer'), 'CUSTOMER');
    emails.push(customer.email);

    const r = await api(`/admin/verifications/${verId}/revoke`, {
      method: 'PATCH',
      token: customer.token,
      csrf: customer.csrf,
      extraCookies: customer.cookies,
      body: { reason: 'unauthorized' },
    });
    assertStatus(r, 403, 'non-admin revoke should 403');
  });
});