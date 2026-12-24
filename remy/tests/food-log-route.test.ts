import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { coachRequestSchema } from '../lib/coach-model';

const origin = 'https://remy.example.invalid', owner = '10000000-0000-4000-8000-000000000000';
const input = { id: '10000000-0000-4000-8000-000000000001', date: '2026-10-20', message: 'A bean bowl.', style: 'short', consent: true };
const compiled = ts.transpileModule(readFileSync(new URL('../app/api/food-log/route.ts', import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;
function harness(options: { denied?: boolean; value?: unknown; key?: string | null; replay?: boolean; serviceFailure?: number | 'unknown'; resetDuringBody?: boolean } = {}) {
  const events: string[] = [];
  let generation = 1, settings: unknown;
  const fail = (message: string, status: number) => Object.assign(new Error(message), { status });
  const store = { operationGuard: async (user: string) => { assert.equal(user, owner); events.push('guard'); return { generation }; } };
  const dependencies: Record<string, unknown> = {
    '@/lib/http': {
      authorize: async (request: Request, write: boolean) => {
        assert.equal(write, true); events.push('authorize');
        if (options.denied) throw fail('Sign in.', 401);
        if (request.headers.get('origin') !== origin) throw fail('Wrong origin.', 403);
        return { userId: owner };
      },
      body: async () => { events.push('body'); if (options.resetDuringBody) generation++; return options.value ?? input; },
      json: (value: unknown, status = 200) => Response.json(value, { status }),
      failure: (error: Error & { status?: number }) => Response.json({ error: error.message }, { status: error.status ?? 400 }),
    },
    '@/lib/store': store,
    '@/lib/coach-model': {
      coachRequestSchema,
      generateCoach: async (_message: unknown, _context: unknown, value: unknown) => { settings = value; events.push('generate'); return {}; },
    },
    '@/lib/food-log-service': {
      logFood: async (user: string, request: unknown, guard: { generation: number }, suppliedStore: unknown, generate: (message: unknown, context: unknown) => Promise<unknown>) => {
        events.push('service'); assert.equal(user, owner); assert.equal(suppliedStore, store); assert.deepEqual(request, input);
        if (guard.generation !== generation) throw fail('Journal generation changed.', 409);
        if (options.serviceFailure) throw options.serviceFailure === 'unknown' ? new Error('Lost save response.') : fail('Retry this request.', options.serviceFailure);
        if (!options.replay) await generate(request, {});
        return { status: 'saved', meals: [], message: 'Food saved.' };
      },
    },
  };
  const exported: { POST?: (request: Request) => Promise<Response> } = {};
  runInNewContext(compiled, {
    exports: exported, process: { env: { OPENAI_API_KEY: options.key === null ? undefined : options.key ?? 'synthetic-key', OPENAI_MODEL: 'synthetic-model' } },
    require: (name: string) => { if (!(name in dependencies)) throw new Error(`Unexpected dependency: ${name}`); return dependencies[name]; },
  });
  return { events, settings: () => settings, call: (requestOrigin = origin) => exported.POST!(new Request(`${origin}/api/food-log`, { method: 'POST', headers: { origin: requestOrigin } })) };
}

test('direct logging authorizes same-origin writes and captures deletion guard before reading the body', async () => {
  const h = harness(); const response = await h.call();
  assert.equal(response.status, 200); assert.equal((await response.json()).status, 'saved');
  assert.deepEqual(h.events, ['authorize', 'guard', 'body', 'service', 'generate']);
  assert.equal(JSON.stringify(h.settings()), JSON.stringify({ apiKey: 'synthetic-key', model: 'synthetic-model', mode: 'food-log' }));
  const reset = harness({ resetDuringBody: true });
  const stale = await reset.call(); assert.equal(stale.status, 409); assert.equal((await stale.json()).retrySameRequest, true);
  assert.equal(reset.events.includes('generate'), false);
});

test('unauthorized, cross-origin and invalid payloads fail before service execution', async () => {
  const denied = harness({ denied: true }); assert.equal((await denied.call()).status, 401); assert.deepEqual(denied.events, ['authorize']);
  const crossOrigin = harness(); assert.equal((await crossOrigin.call('https://other.example.invalid')).status, 403); assert.deepEqual(crossOrigin.events, ['authorize']);
  for (const value of [{ ...input, consent: false }, { ...input, id: 'bad' }, { ...input, date: '2026-02-30' }, { ...input, message: '' }]) {
    const invalid = harness({ value }); const response = await invalid.call();
    assert.equal(response.status, 400); assert.equal((await response.json()).retrySameRequest, undefined);
    assert.deepEqual(invalid.events, ['authorize', 'guard', 'body']);
  }
});

test('durable replay works without AI credentials; only a fresh generation requires the key', async () => {
  const replay = harness({ key: null, replay: true }); assert.equal((await replay.call()).status, 200); assert.equal(replay.events.includes('generate'), false);
  const fresh = harness({ key: null }); const response = await fresh.call();
  assert.equal(response.status, 503); assert.equal((await response.json()).retrySameRequest, true); assert.equal(fresh.events.includes('generate'), false);
});

test('all service-stage failures require the same request ID, including uncertain commits and conflicts', async () => {
  for (const serviceFailure of ['unknown', 400, 409, 422, 429, 500] as const) {
    const h = harness({ serviceFailure }); const response = await h.call(); const payload = await response.json();
    assert.equal(response.status, serviceFailure === 409 || serviceFailure === 429 ? serviceFailure : 503);
    assert.equal(payload.retrySameRequest, true); assert.equal(typeof payload.error, 'string');
    assert.equal(JSON.stringify(payload).includes('synthetic-key'), false);
  }
});
