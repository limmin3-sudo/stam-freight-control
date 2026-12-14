import test from 'node:test';
import assert from 'node:assert/strict';
import {compactWav} from '../scripts/compact-wav.mjs';

function wav(rate, channels, frames, sample) {
  const data = Buffer.alloc(frames * channels * 2);
  for (let i = 0; i < frames; i++) for (let c = 0; c < channels; c++) data.writeInt16LE(sample(i, c), (i * channels + c) * 2);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii'); header.writeUInt32LE(36 + data.length, 4); header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii'); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(rate, 24); header.writeUInt32LE(rate * 2 * channels, 28); header.writeUInt16LE(2 * channels, 32); header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii'); header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}
const samples = buffer => new Int16Array(buffer.buffer.slice(buffer.byteOffset + 44, buffer.byteOffset + buffer.length));
const level = (x, from = 1000, to = x.length - 1000) => Math.sqrt(x.slice(from, to).reduce((s, v) => s + v * v, 0) / (to - from));

test('speech-band tones keep their level at 24 kHz', () => {
  const tone = f => wav(48000, 1, 48000, i => Math.round(10000 * Math.sin(2 * Math.PI * f * i / 48000)));
  for (const f of [300, 1000, 4000, 9000]) {
    const out = compactWav(tone(f));
    assert.equal(out.readUInt32LE(24), 24000);
    assert.equal(out.length, 44 + 24000 * 2);
    const ratio = level(samples(out)) / (10000 / Math.SQRT2);
    assert.ok(Math.abs(ratio - 1) < 0.01, `${f} Hz kept ${ratio}`);
  }
});

test('content above the new Nyquist limit does not fold back', () => {
  const out = compactWav(wav(48000, 1, 48000, i => Math.round(10000 * Math.sin(2 * Math.PI * 14000 * i / 48000))));
  assert.ok(level(samples(out)) < 10000 / Math.SQRT2 / 1000, 'a 14 kHz tone is at least 60 dB down');
});

test('stereo channels stay separate and splice-ready headers are written', () => {
  const out = compactWav(wav(48000, 2, 4800, (i, c) => c ? 0 : Math.round(8000 * Math.sin(2 * Math.PI * 500 * i / 48000))));
  assert.equal(out.readUInt16LE(22), 2);
  assert.equal(out.readUInt32LE(28), 24000 * 4);
  const x = samples(out), left = [], right = [];
  for (let i = 0; i < x.length; i += 2) { left.push(x[i]); right.push(x[i + 1]); }
  assert.ok(level(left, 100, left.length - 100) > 5000);
  assert.equal(Math.max(...right.map(Math.abs)), 0);
});

test('other formats are left untouched', () => {
  const already = wav(24000, 1, 100, i => i);
  assert.equal(compactWav(already), already);
  const notWave = Buffer.from('not a wave file');
  assert.equal(compactWav(notWave), notWave);
});
