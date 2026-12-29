import { secp256k1 } from '@noble/curves/secp256k1.js'
import {
  Input, Network, Output, PrivateKey, Script, SIGHASH_ALL, SIGHASH_ALL_ANYONECANPAY,
  SIGHASH_ANYONECANPAY, Transaction, utils
} from '../index.js'

describe('Transaction.signInput', () => {
  const key = PrivateKey.fromBytes(utils.hexToBytes('00'.repeat(31) + '01'), Network.Testnet)
  const prevoutHex = '76a914751e76e8199196d454941c45d1b3a323f1433bd688ac'
  const prevout = Script.fromHex(prevoutHex)

  function buildTransaction (): Transaction {
    return new Transaction([
      new Input('11'.repeat(32), 1, prevout, 0xffffffff),
      new Input('22'.repeat(32), 2, new Script(), 0xfffffffe)
    ], [new Output(1000n), new Output(2000n)], 42, 2)
  }

  it.each([0x01, 0x81])('verifies a low-S DER signature for sighash %i', type => {
    const tx = buildTransaction()
    const [other, selected] = tx.inputs
    const original = other.hex()
    tx.signInput(1, key, prevout, type)
    expect(tx.inputs[0]).toBe(other)
    expect(other.scriptSig).toBe(prevout)
    expect(other.hex()).toBe(original)
    expect(tx.inputs[1]).toBe(selected)

    // Assemble the wire bytes independently of Transaction.bytes().
    const preimage = '02000000' +
      (type === 0x81 ? '01' : '02' + '11'.repeat(32) + '0100000000ffffffff') +
      '22'.repeat(32) + '0200000019' + prevoutHex + 'feffffff' +
      '02e80300000000000000d00700000000000000' +
      '2a000000' + (type === 0x81 ? '81000000' : '01000000')
    const digest = utils.doubleSHA256(utils.hexToBytes(preimage))
    const script = selected.scriptSig.bytes()
    const size = script[0]
    expect(script[size]).toBe(type)
    expect(script[size + 1]).toBe(33)
    expect(script.slice(size + 2)).toEqual(key.getPublicKey().inner)
    expect(secp256k1.verify(script.slice(1, size), digest, key.getPublicKey().inner, {
      format: 'der', prehash: false, lowS: true
    })).toBe(true)
  })

  it('matches sign() for default and explicit SIGHASH_ALL', () => {
    const tx = buildTransaction()
    tx.signInput(0, key, prevout)
    tx.signInput(1, key, prevout, SIGHASH_ALL)
    for (const keys of [key, [key, key]]) {
      const signed = buildTransaction()
      signed.inputs[1].scriptSig = prevout
      signed.sign(keys)
      expect(signed.hex()).toBe(tx.hex())
    }
  })

  it('ignores other inputs with ANYONECANPAY but commits to outputs and locktime', () => {
    const tx = buildTransaction()
    const sign = (): string => {
      tx.signInput(1, key, prevout, SIGHASH_ALL_ANYONECANPAY)
      return tx.inputs[1].hex()
    }
    const original = sign()
    tx.inputs[0].sequence--
    tx.addInput(new Input('33'.repeat(32), 0, new Script(), 1))
    expect(sign()).toBe(original)
    tx.outputs[1].satoshis++
    expect(sign()).not.toBe(original)
    tx.outputs[1].satoshis--
    tx.nLockTime = 43
    expect(sign()).not.toBe(original)
  })

  it.each([0, 2, 3, SIGHASH_ANYONECANPAY, 0x82, 0x181])('rejects sighash %i without mutation', type => {
    const tx = buildTransaction()
    const original = tx.hex()
    expect(() => tx.signInput(1, key, prevout, type)).toThrow('Unsupported sighash')
    expect(tx.hex()).toBe(original)
  })
})
