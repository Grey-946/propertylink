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
 * Directly place a verification in a fully-trusted APPROVED state (both
 * identity checks VERIFIED, timestamps anchored) so the public directory's
 * trust rule (revocation + expiry) passes. Mirrors an admin approval.
 */
async function approveTrustedAgent(userId: string): Promise<void> {
  const now = new Date();
  await prisma.verification.upsert({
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
      isVerified: undefined,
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
}

describe('Public agents directory e2e', () => {
  const emails: string[] = [];

  afterAll(async () => {
    await cleanupUsers(emails);
    await prisma.$disconnect();
  });

  it('lists only approved agents with verified identity', async () => {
    // Seed an approved verified agent directly via verification record
    const agent = await seedUser(uniqueEmail('e2e-public-agent'), 'AGENT');
    emails.push(agent.email);

    // Approve the agent's verification + mark isVerified (the public
    // directory requires the individual identity checks to be VERIFIED too)
    await approveTrustedAgent(agent.id);

    const list = await api('/public/agents');
    assertStatus(list, 200, 'list public agents');
    assert(Array.isArray(list.data), 'agents list should be an array');
    const found = list.data.find((a: any) => a.id === agent.id);
    assert(found, 'approved agent should appear in public directory');
    // No private fields leaked
    assert(!('nidaNumber' in (found as any)), 'should not leak nidaNumber');
  });

  it('returns a single approved agent by id', async () => {
    const agent = await seedUser(uniqueEmail('e2e-public-agent2'), 'AGENT');
    emails.push(agent.email);

    await approveTrustedAgent(agent.id);

    const one = await api(`/public/agents/${agent.id}`);
    assertStatus(one, 200, 'get public agent');
    assert(one.data.id === agent.id, 'should return the requested agent');
  });

  it('returns 404 for a non-approved agent', async () => {
    const agent = await seedUser(uniqueEmail('e2e-public-agent3'), 'AGENT');
    emails.push(agent.email);

    // No verification approved -> should be 404
    const r = await api(`/public/agents/${agent.id}`);
    assertStatus(r, 404, 'non-approved agent should 404');
  });
});
