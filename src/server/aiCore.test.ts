import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSafeKeyDiagnostics,
  buildScenarioWizardInstruction,
  checkApiAuth,
  checkRateLimit,
  compactContextForTokenBudget,
  extractClientIp,
  extractCustomText,
  extractJsonObject,
  getAiModelsPayload,
  getAiStatusPayload,
  handleAiRoute,
  normalizeOpenAIEndpoint,
  resetRateLimitsForTest,
  resolveCustomApiKey,
  sanitizeProviderErrorMessage,
  sortDnsCandidatesIpv4First,
  validateCustomEndpoint,
} from './aiCore';

test('normalizeOpenAIEndpoint resolves base URLs for gateways like TokenHarbor and Gemini OpenAI', () => {
  assert.equal(
    normalizeOpenAIEndpoint('https://api.tokenharbor.com/v1'),
    'https://api.tokenharbor.com/v1/chat/completions'
  );
  assert.equal(
    normalizeOpenAIEndpoint('https://api.tokenharbor.com/'),
    'https://api.tokenharbor.com/v1/chat/completions'
  );
  assert.equal(
    normalizeOpenAIEndpoint('https://generativelanguage.googleapis.com/v1beta/openai'),
    'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions'
  );
  assert.equal(
    normalizeOpenAIEndpoint('https://api.tokenharbor.com/v1/chat/completions'),
    'https://api.tokenharbor.com/v1/chat/completions'
  );
  assert.equal(
    normalizeOpenAIEndpoint('http://localhost:11434/api/chat'),
    'http://localhost:11434/api/chat'
  );
});

test('validateCustomEndpoint enforces SSRF protections and allows public HTTPS gateways', () => {
  const pub = validateCustomEndpoint('https://api.tokenharbor.com/v1');
  assert.equal(pub.ok, true);
  assert.equal(pub.url?.pathname, '/v1/chat/completions');

  const meta = validateCustomEndpoint('http://169.254.169.254/latest/meta-data');
  assert.equal(meta.ok, false);

  const localBlocked = validateCustomEndpoint('http://127.0.0.1:11434/v1');
  assert.equal(localBlocked.ok, false);
});

test('extractCustomText handles OpenAI-compatible string and array message formats', () => {
  assert.equal(
    extractCustomText({ choices: [{ message: { content: '  پاسخ آزمایشی  ' } }] }),
    'پاسخ آزمایشی'
  );
  assert.equal(
    extractCustomText({
      choices: [{ message: { content: [{ type: 'text', text: 'بخش اول ' }, { type: 'text', text: 'بخش دوم' }] } }],
    }),
    'بخش اول بخش دوم'
  );
  assert.equal(extractCustomText({ output_text: 'پاسخ مستقیم' }), 'پاسخ مستقیم');
});

test('extractJsonObject parses fenced JSON blocks and ignores trailing text safely', () => {
  const parsed = extractJsonObject('مقدمه کوتاه\n```json\n{"title":"پرونده آزمایشی","actors":[{"id":"a1"}]}\n```\nتوضیح اضافه');
  assert.deepEqual(parsed, { title: 'پرونده آزمایشی', actors: [{ id: 'a1' }] });
  assert.equal(extractJsonObject('بدون هیچ JSON معتبر'), null);
});

test('buildScenarioWizardInstruction encodes genre tone, story year, and phase schema requirements', () => {
  const plotInst = buildScenarioWizardInstruction('plot', 'horror', 1984);
  assert.ok(plotInst.includes('1984'));
  assert.ok(plotInst.includes('ترسناک'));
  assert.ok(plotInst.includes('"canon"'));

  const charInst = buildScenarioWizardInstruction('characters', 'detective', 1928);
  assert.ok(charInst.includes('1928'));
  assert.ok(charInst.includes('انگلیسی'));
  assert.ok(charInst.includes('"actors"'));

  const matrixInst = buildScenarioWizardInstruction('knowledge', 'comedy', 2026);
  assert.ok(matrixInst.includes('knows_start'));
  assert.ok(matrixInst.includes('blind_spot'));
  assert.ok(matrixInst.includes('"knowledge"'));
});

test('status and models payloads expose non-secret metadata cleanly', () => {
  const status = getAiStatusPayload();
  assert.equal(status.geminiDefaultModel, 'gemini-3.5-flash-lite');
  assert.equal(status.geminiBalancedModel, 'gemini-helium');
  assert.ok('customDefaultEndpoint' in status);

  const models = getAiModelsPayload();
  assert.equal(models.models.length, 4);
  assert.ok(models.models.some((m) => m.id === 'custom_openai'));
});

test('resolveCustomApiKey prefers user-supplied key over env fallback and sanitizes secrets in errors', () => {
  assert.equal(resolveCustomApiKey('  sk-user-1234  ', 'sk-env-9999'), 'sk-user-1234');
  assert.equal(resolveCustomApiKey('   ', 'sk-env-9999'), 'sk-env-9999');
  assert.equal(resolveCustomApiKey(undefined, undefined), '');

  const sanitized = sanitizeProviderErrorMessage(
    'Failed auth with Bearer sk-secret-abcdef1234 and raw sk-secret-abcdef1234',
    'sk-secret-abcdef1234'
  );
  assert.ok(!sanitized.includes('sk-secret-abcdef1234'));
  assert.ok(sanitized.includes('[REDACTED]'));
});

test('handleAiRoute validates non-empty prompt cleanly', async () => {
  const emptyRes = await handleAiRoute({ prompt: '   ' });
  assert.equal(emptyRes.status, 400);
  assert.equal(emptyRes.payload.ok, false);
});

test('validateCustomEndpoint blocks IPv6 loopback/private, IPv4-mapped IPv6, CGNAT, and .internal hosts', () => {
  assert.equal(validateCustomEndpoint('http://[::1]:11434/v1').ok, false);
  assert.equal(validateCustomEndpoint('http://[::ffff:127.0.0.1]:8080/v1').ok, false);
  assert.equal(validateCustomEndpoint('http://[fe80::1]/v1').ok, false);
  assert.equal(validateCustomEndpoint('http://100.64.0.10/v1').ok, false);
  assert.equal(validateCustomEndpoint('http://service.internal/v1').ok, false);
  assert.equal(validateCustomEndpoint('https://user:pass@api.tokenharbor.com/v1').ok, false);
});

test('resolveCustomApiKey never sends env key to mismatched origins', () => {
  assert.equal(
    resolveCustomApiKey(undefined, 'sk-env-9999', 'https://evil.example.com/v1', 'https://api.tokenharbor.com/v1'),
    ''
  );
  assert.equal(
    resolveCustomApiKey(undefined, 'sk-env-9999', 'https://api.tokenharbor.com/v1/chat/completions', 'https://api.tokenharbor.com/v1'),
    'sk-env-9999'
  );
});

test('checkApiAuth and checkRateLimit enforce optional Bearer secret and sliding-window limits', () => {
  assert.equal(checkApiAuth({}, '').ok, true);
  assert.equal(checkApiAuth({}, 'top-secret').ok, false);
  assert.equal(checkApiAuth({ authorization: 'Bearer wrong' }, 'top-secret').ok, false);
  assert.equal(checkApiAuth({ authorization: 'Bearer top-secret' }, 'top-secret').ok, true);

  resetRateLimitsForTest();
  assert.equal(checkRateLimit('198.51.100.5', 'ai_test', 2).ok, true);
  assert.equal(checkRateLimit('198.51.100.5', 'ai_test', 2).ok, true);
  const blocked = checkRateLimit('198.51.100.5', 'ai_test', 2);
  assert.equal(blocked.ok, false);
  assert.ok((blocked.retryAfterSec ?? 0) >= 1);
  assert.equal(checkRateLimit('198.51.100.6', 'ai_test', 2).ok, true);
});

test('P1-02: compactContextForTokenBudget always returns valid JSON within budget', () => {
  const bigContext = {
    currentLocation: 'تالار مرکزی',
    intent: 'NEGOTIATE',
    storyYear: 1928,
    forbiddenTerms: ['قاتل اصلی', 'کلید مخفی دوم', 'نامه پنهانی'],
    cognitiveProfile: {
      identity: { name: 'ویکتور', role: 'بایگان' },
      L1: { honesty: 40, greed: 80 },
      L4: Array.from({ length: 12 }, (_, i) => ({ target: `act_${i}`, note: 'توضیح طولانی رابطه میان دو شخصیت در پرونده پیچیده '.repeat(4) })),
    },
    extraNoise: 'الفبای طولانی برای تست محدودیت بودجه توکن '.repeat(40),
  };
  const compacted = compactContextForTokenBudget(bigContext, 600);
  assert.ok(compacted.length <= 600, `expected <= 600 chars, got ${compacted.length}`);
  const parsed = JSON.parse(compacted) as Record<string, unknown>;
  assert.equal(parsed.currentLocation, 'تالار مرکزی');
  assert.equal(parsed.storyYear, 1928);
});

test('P1-18 & P1-19: checkApiAuth enforces REQUIRE_API_AUTH opt-in without blocking default Vercel production and extractClientIp requires TRUST_PROXY', () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevReqAuth = process.env.REQUIRE_API_AUTH;
  const prevTrustProxy = process.env.TRUST_PROXY;
  try {
    process.env.REQUIRE_API_AUTH = 'true';
    assert.equal(checkApiAuth({}, '').ok, false);
    process.env.REQUIRE_API_AUTH = 'false';
    process.env.NODE_ENV = 'production';
    assert.equal(checkApiAuth({}, '').ok, true);
    assert.equal(checkApiAuth({}, 'valid-key').ok, false);
    assert.equal(checkApiAuth({ authorization: 'Bearer valid-key' }, 'valid-key').ok, true);

    process.env.TRUST_PROXY = 'false';
    assert.equal(
      extractClientIp({
        headers: { 'x-forwarded-for': '203.0.113.99' },
        socket: { remoteAddress: '10.0.0.1' },
      }),
      '10.0.0.1'
    );
    process.env.TRUST_PROXY = 'true';
    assert.equal(
      extractClientIp({
        headers: { 'x-forwarded-for': '203.0.113.99, 10.0.0.1' },
        socket: { remoteAddress: '10.0.0.1' },
      }),
      '203.0.113.99'
    );
  } finally {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevReqAuth === undefined) delete process.env.REQUIRE_API_AUTH;
    else process.env.REQUIRE_API_AUTH = prevReqAuth;
    if (prevTrustProxy === undefined) delete process.env.TRUST_PROXY;
    else process.env.TRUST_PROXY = prevTrustProxy;
  }
});

test('sortDnsCandidatesIpv4First places IPv4 records ahead of IPv6 for IPv4-only serverless runtimes', () => {
  const sorted = sortDnsCandidatesIpv4First([
    { address: '2606:4700:20::681a:56b', family: 6 },
    { address: '2606:4700:20::681a:46b', family: 6 },
    { address: '104.26.4.107', family: 4 },
    { address: '172.67.74.33', family: 4 },
  ]);
  assert.deepEqual(
    sorted.map((c) => c.family),
    [4, 4, 6, 6]
  );
  assert.equal(sorted[0].ip, '104.26.4.107');
});

test('buildSafeKeyDiagnostics masks secrets completely and flags whitespace or non-ASCII characters', () => {
  const secret = 'thk_live_exampleSecretValue1234567890';
  const fromBrowser = buildSafeKeyDiagnostics(` ${secret} `, secret, true);
  assert.equal(fromBrowser.keySource, 'browser_input');
  assert.equal(fromBrowser.keyHasWhitespace, true);
  assert.equal(fromBrowser.keyHasNonAscii, false);
  assert.equal(fromBrowser.keyLength, secret.length);
  assert.equal(fromBrowser.keyPrefix, 'thk_…');
  assert.ok(!JSON.stringify(fromBrowser).includes(secret));
  assert.equal(fromBrowser.keyFingerprint.length, 8);

  const fromEnv = buildSafeKeyDiagnostics('', secret, true);
  assert.equal(fromEnv.keySource, 'server_env');
  assert.equal(fromEnv.keyHasWhitespace, false);

  const missing = buildSafeKeyDiagnostics('', '', false);
  assert.equal(missing.keySource, 'none');
  assert.equal(missing.keyLength, 0);

  const nonAscii = buildSafeKeyDiagnostics('thk_کلید', 'thk_کلید', false);
  assert.equal(nonAscii.keyHasNonAscii, true);
});


