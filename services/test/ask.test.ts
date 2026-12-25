// The chat tool loop against a stand-in model server.
import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.OPENROUTER_API_KEY = 'test-key';
const { ask } = await import('../src/ask.ts');

test('runs a requested tool and returns the final answer', async (t) => {
  const bodies: any[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: { body: string }) => {
    bodies.push(JSON.parse(init.body));
    const message = bodies.length === 1
      ? { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'nope', arguments: '{}' } }] }
      : { role: 'assistant', content: 'done' };
    return new Response(JSON.stringify({ choices: [{ message }] }));
  });
  assert.equal(await ask('hello'), 'done');
  assert.equal(bodies[0].tools[0].type, 'function');
  const last = bodies[1].messages.at(-1);
  assert.equal(last.role, 'tool');
  assert.equal(last.tool_call_id, 'c1');
  assert.match(last.content, /unknown tool/);
});
