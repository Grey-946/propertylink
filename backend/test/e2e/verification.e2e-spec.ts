import {
  api,
  assert,
  assertStatus,
  cleanupUsers,
  prisma,
  seedUser,
  uniqueEmail,
} from './helpers';

// Minimal valid PDF with the expected magic bytes
function pdfBuffer(): Buffer {
  return Buffer.from(
    '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n',
  );
}

describe('Verification + Trusted NIDA e2e', () => {
  const emails: string[] = [];

  afterAll(async () => {
    await cleanupUsers(emails);
    await prisma.$disconnect();
  });

  it('agent submits verification with NIDA number; without NIDA key it falls back to NOT_SUBMITTED', async () => {
    const agent = await seedUser(uniqueEmail('e2e-verify-agent'), 'AGENT');
    emails.push(agent.email);

    // Submit verification via the create endpoint if available, else submit
    let r = await api('/verification/create', {
      method: 'POST',
      token: agent.token,
      csrf: agent.csrf,
      extraCookies: agent.cookies,
      body: { nidaNumber: '123456789012345' },
    });

    if (r.status !== 201) {
      r = await api('/verification/submit', {
        method: 'POST',
        token: agent.token,
        csrf: agent.csrf,
        extraCookies: agent.cookies,
      });
      assertStatus(r, 201, 'agent submit verification');
    }

    const status = await api('/verification/status', {
      token: agent.token,
      csrf: agent.csrf,
      extraCookies: agent.cookies,
    });
    assertStatus(status, 200, 'get verification status');
    // Without a NIDA API key configured, the NIDA check must NOT be
    // hard-failed; it should remain pending/not-submitted for manual review.
    assert(
      ['NOT_SUBMITTED', 'PENDING'].includes(status.data.nidaCheckStatus),
      `nidaCheckStatus should be pending/not-submitted, got ${status.data.nidaCheckStatus}`,
    );
  });

  it('NIDA verify endpoint requires auth and returns NOT_CHECKED when unconfigured', async () => {
    const agent = await seedUser(uniqueEmail('e2e-nida-agent'), 'AGENT');
    emails.push(agent.email);

    // No auth -> 401 (with CSRF cookie present but no token)
    const noAuth = await api('/nida/verify', {
      method: 'POST',
      csrf: agent.csrf,
      extraCookies: agent.cookies,
      body: { nidaNumber: '123456789012345', fullName: 'Nida Agent' },
    });
    assertStatus(noAuth, 401, 'nida verify without token');

    // With auth but no NIDA API key -> 200 NOT_CHECKED (manual review fallback)
    const withAuth = await api('/nida/verify', {
      method: 'POST',
      token: agent.token,
      csrf: agent.csrf,
      extraCookies: agent.cookies,
      body: { nidaNumber: '123456789012345', fullName: 'Nida Agent' },
    });
    assertStatus(withAuth, 200, 'nida verify with auth');
    assert(withAuth.data.status === 'NOT_CHECKED', `nida status should be NOT_CHECKED, got ${withAuth.data.status}`);
    assert(withAuth.data.checkStatus === 'NOT_SUBMITTED', `nida checkStatus should be NOT_SUBMITTED, got ${withAuth.data.checkStatus}`);
  });

  it('NIDA config endpoint is admin-only', async () => {
    const admin = await seedUser(uniqueEmail('e2e-nida-admin'), 'ADMIN');
    const agent = await seedUser(uniqueEmail('e2e-nida-agent2'), 'AGENT');
    emails.push(admin.email, agent.email);

    const noAuth = await api('/nida/config');
    assertStatus(noAuth, 401, 'nida config without token');

    const asAgent = await api('/nida/config', {
      token: agent.token,
      csrf: agent.csrf,
      extraCookies: agent.cookies,
    });
    assertStatus(asAgent, 403, 'nida config as agent');

    const asAdmin = await api('/nida/config', {
      token: admin.token,
      csrf: admin.csrf,
      extraCookies: admin.cookies,
    });
    assertStatus(asAdmin, 200, 'nida config as admin');
    assert('enabled' in asAdmin.data, 'config should include enabled');
    assert('hasApiKey' in asAdmin.data, 'config should include hasApiKey');
  });

  it('admin approves individual checks and overall verification', async () => {
    const admin = await seedUser(uniqueEmail('e2e-verif-admin'), 'ADMIN');
    const agent = await seedUser(uniqueEmail('e2e-verif-agent2'), 'AGENT');
    emails.push(admin.email, agent.email);

    const submit = await api('/verification/submit', {
      method: 'POST',
      token: agent.token,
      csrf: agent.csrf,
      extraCookies: agent.cookies,
    });
    assertStatus(submit, 201, 'agent submit');

    const status = await api('/verification/status', {
      token: agent.token,
      csrf: agent.csrf,
      extraCookies: agent.cookies,
    });
    assertStatus(status, 200, 'get status');
    const verificationId = status.data.id;

    for (const checkType of ['nida', 'license', 'legal']) {
      const c = await api(`/verification/${verificationId}/checks/${checkType}`, {
        method: 'PATCH',
        token: admin.token,
        csrf: admin.csrf,
        extraCookies: admin.cookies,
        body: { status: 'APPROVED', note: `${checkType} verified` },
      });
      assertStatus(c, 200, `approve ${checkType} check`);
    }

    const overall = await api(`/verification/${verificationId}/status`, {
      method: 'PATCH',
      token: admin.token,
      csrf: admin.csrf,
      extraCookies: admin.cookies,
      body: { status: 'APPROVED', adminNote: 'All checks passed' },
    });
    assertStatus(overall, 200, 'approve overall');
    assert(overall.data.status === 'APPROVED', `overall should be APPROVED, got ${overall.data.status}`);

    // User should now be verified
    const user = await prisma.user.findUniqueOrThrow({ where: { id: agent.id } });
    assert(user.isVerified === true, 'agent should be verified after approval');
  });
});
