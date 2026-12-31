import assert from 'node:assert/strict';
import { test } from 'node:test';

const environments = {
  dev: ['https://genfactory.gnosisai.ru', 'https://api.gnosisai.ru/api'],
  test: ['https://genfactory-test.ru', 'https://ai.genfactory-test.ru/api'],
  prod: ['https://genfactory.ru', 'https://ai.genfactory.ru/api'],
};
const stage = process.env.GENFACTORY_STAGE;
assert.ok(Object.hasOwn(environments, stage), 'Set GENFACTORY_STAGE to dev, test or prod');
const [origin, api] = environments[stage];
const headers = ['authorization', 'content-type', 'x-request-id'];

for (const path of ['/task', '/conversation/1/message']) {
  test(`${stage} allows generation from ${origin} to ${api}${path}`, async () => {
    const response = await fetch(api + path, {
      method: 'OPTIONS',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      headers: {
        Origin: origin,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': headers.join(','),
      },
    });
    assert.ok(response.ok, `OPTIONS returned HTTP ${response.status}`);
    assert.equal(response.headers.get('access-control-allow-origin'), origin);
    const methods = response.headers
      .get('access-control-allow-methods')
      ?.split(',')
      .map((item) => item.trim());
    assert.ok(methods?.includes('POST'), 'CORS does not allow POST');
    const allowed = response.headers
      .get('access-control-allow-headers')
      ?.toLowerCase()
      .split(',')
      .map((item) => item.trim());
    for (const header of headers) {
      assert.ok(allowed?.includes(header), `CORS does not allow ${header}`);
    }
  });
}
