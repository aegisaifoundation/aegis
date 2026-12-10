import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { AegisMessageRouter } from '@aegis/runtime';
import { MessageDeliveryState } from '@aegis/sdk';

const targetNodeId = `aegis://${randomUUID()}`;

function failingRouter() {
  return new AegisMessageRouter(`aegis://${randomUUID()}`, () => ({
    async sendPeerMessage() {
      throw new Error('Transport unavailable');
    }
  }));
}

test('transport failure settles acknowledgement and releases its pending slot', async () => {
  const router = failingRouter();
  const envelope = router.getFactory().createMessage({
    messageType: 'ENGINE.test.event', targetNodeId, payload: {}, requiresAck: true
  });
  await assert.rejects(router.send(envelope, { maxAttempts: 1 }), /Transport unavailable/);
  assert.equal(router.getAckManager().getSize(), 0);
});

test('transport failure releases pending request correlation immediately', async () => {
  const router = failingRouter();
  await assert.rejects(router.request(targetNodeId, 'ENGINE.test.event', {}, { timeoutMs: 200 }), /Transport unavailable/);
  assert.equal(router.getRequestCorrelationManager().getSize(), 0);
});

test('message delivery diagnostics retain a bounded recent history', async () => {
  const router = failingRouter();
  const create = () => router.getFactory().createMessage({ messageType: 'ENGINE.test.event', payload: {} });
  const oldest = create();
  await router.send(oldest);
  for (let index = 0; index < 4999; index++) await router.send(create());
  assert.equal(router.getMessageState(oldest.messageId), MessageDeliveryState.COMPLETED);
  const latest = create();
  await router.send(latest);
  assert.equal(router.getMessageState(oldest.messageId), undefined);
  assert.equal(router.getMessageState(latest.messageId), MessageDeliveryState.COMPLETED);
});
