// Halve the sample rate of 48 kHz 16-bit PCM voice recordings for the Windows
// package. The recordings carry almost no energy above 11 kHz, so a 24 kHz copy
// sounds the same in speech while taking half the space. Every recording in a
// package ends at one rate, which keeps GreetingAudio.Join able to splice clips.
// Files in any other format are returned unchanged.

const SOURCE_RATE = 48000, TARGET_RATE = 24000;
const CUTOFF = 11000, TAPS = 161, BETA = 7.86; // about 80 dB stopband from 12.5 kHz

function besselI0(x) {
  let sum = 1, term = 1;
  for (let k = 1; k < 50; k++) { term *= (x / (2 * k)) ** 2; sum += term; if (term < 1e-12 * sum) break; }
  return sum;
}

const filter = (() => {
  const h = new Float64Array(TAPS), mid = (TAPS - 1) / 2, fc = CUTOFF / SOURCE_RATE;
  let total = 0;
  for (let n = 0; n < TAPS; n++) {
    const m = n - mid;
    const sinc = m === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * m) / (Math.PI * m);
    const window = besselI0(BETA * Math.sqrt(1 - (m / mid) ** 2)) / besselI0(BETA);
    total += h[n] = sinc * window;
  }
  for (let n = 0; n < TAPS; n++) h[n] /= total;
  return h;
})();

function chunks(buffer) {
  if (buffer.length < 12 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') return null;
  const list = [];
  for (let pos = 12; pos + 8 <= buffer.length;) {
    const id = buffer.toString('ascii', pos, pos + 4), size = buffer.readUInt32LE(pos + 4);
    if (pos + 8 + size > buffer.length) return null;
    list.push({id, start: pos + 8, size});
    pos += 8 + size + (size & 1);
  }
  return list;
}

export function compactWav(buffer) {
  const list = chunks(buffer);
  const fmt = list?.find(c => c.id === 'fmt '), data = list?.find(c => c.id === 'data');
  if (!fmt || !data || fmt.size < 16) return buffer;
  const format = buffer.readUInt16LE(fmt.start), channels = buffer.readUInt16LE(fmt.start + 2);
  const rate = buffer.readUInt32LE(fmt.start + 4), bits = buffer.readUInt16LE(fmt.start + 14);
  if (format !== 1 || bits !== 16 || rate !== SOURCE_RATE || channels < 1 || channels > 2) return buffer;
  const frames = Math.floor(data.size / (2 * channels)), out = Math.ceil(frames / 2);
  const pcm = new Int16Array(buffer.buffer.slice(buffer.byteOffset + data.start, buffer.byteOffset + data.start + frames * 2 * channels));
  const result = new Int16Array(out * channels), mid = (TAPS - 1) / 2;
  for (let c = 0; c < channels; c++) {
    const x = new Float64Array(frames);
    for (let i = 0; i < frames; i++) x[i] = pcm[i * channels + c];
    for (let j = 0; j < out; j++) {
      const centre = 2 * j, from = Math.max(0, centre - mid), to = Math.min(frames - 1, centre + mid);
      let acc = 0;
      for (let i = from; i <= to; i++) acc += filter[i - centre + mid] * x[i];
      result[j * channels + c] = Math.max(-32768, Math.min(32767, Math.round(acc)));
    }
  }
  const bytes = result.length * 2, header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii'); header.writeUInt32LE(36 + bytes, 4); header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii'); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(TARGET_RATE, 24); header.writeUInt32LE(TARGET_RATE * 2 * channels, 28); header.writeUInt16LE(2 * channels, 32); header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii'); header.writeUInt32LE(bytes, 40);
  return Buffer.concat([header, Buffer.from(result.buffer, result.byteOffset, bytes)]);
}
