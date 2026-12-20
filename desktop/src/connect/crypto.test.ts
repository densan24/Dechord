import { describe, expect, it } from 'vitest';
import { agree, Channel, generateKeyPair, pairingCode, pairingKey, sessionKeys, transcript } from './crypto';

/**
 * Dechord's pairing vector: the exact bytes this implementation must produce
 * for the fixed keys and nonces below. It pins the `dechord-connect/v1 *`
 * context strings in crypto.ts — the wire contract with the phone's
 * ConnectCrypto.kt, whose ConnectCryptoTest must carry these same numbers.
 * Change a context string and both tests change together, or a phone and a PC
 * can never pair.
 *
 * The numbers differ from BitChord upstream's vector on purpose: the rebrand
 * changed exactly the three context strings, so the old vector (still on
 * upstream's `bitchord-connect/v1 *` strings) can never be produced here.
 */
const hex = (s: string) => Buffer.from(s, 'hex');

describe('Connect crypto', () => {
  it('matches the phone', () => {
    const client = generateKeyPair(hex('11'.repeat(32)));
    const server = generateKeyPair(hex('22'.repeat(32)));
    const clientNonce = hex('000102030405060708090a0b0c0d0e0f');
    const serverNonce = hex('101112131415161718191a1b1c1d1e1f');
    expect(client.pub.toString('hex')).toBe(
      '040217e617f0b6443928278f96999e69a23a4f2c152bdf6d6cdf66e5b80282d4ed194a7debcb97712d2dda3ca85aa8765a56f45fc758599652f2897c65306e5794',
    );
    const shared = agree(client.ecdh, server.pub);
    expect(shared.equals(agree(server.ecdh, client.pub))).toBe(true);
    expect(shared.toString('hex')).toBe('ccfc261f58193c98ca4ad4a53bbac6f0ee29bc4d48438090446908622ca79af6');

    const script = transcript('pc-1', 'phone-1', clientNonce, serverNonce, client.pub, server.pub);
    expect(script.toString('hex')).toBe('072bb57ea1c051c747e78c6291a97240803059dd6e174fe88a96574336493d6d');
    expect(pairingCode(shared, script)).toBe('126670');

    const key = pairingKey(shared, script);
    expect(key.toString('hex')).toBe('c1b9939c777476636532b20d0b2f22b3ad8a44ee64ef5d0255b8bff71c1b052d');
    const [c2s, s2c] = sessionKeys(key, clientNonce, serverNonce);
    expect(c2s.toString('hex')).toBe('effedc7b03719ffca513903764004f6642c7306ece3c71c508a884bd85eac2b0');
    expect(s2c.toString('hex')).toBe('9a5748a399e3508a92a1ee421336b8038d472a912466faf52a526804bdcbda60');

    const frame = new Channel(c2s, s2c).seal(Buffer.from('{"t":"ready"}'));
    expect(frame.toString('hex')).toBe('0000000000000001336372c15ecd9b8b69c7c6feaa6ba6b646b7bd92be7b45472d8ad5ddd7');
    const phone = new Channel(s2c, c2s);
    expect(phone.open(frame)?.toString()).toBe('{"t":"ready"}');
    expect(phone.open(frame)).toBeNull();
  });
});
