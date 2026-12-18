/** A WAV file of 16-bit samples, for tests: `rate` and `channels` as given, and chunks to put before the data. */
export function aWav(
  samples: readonly number[],
  { rate = 16000, channels = 1, bits = 16, format = 1, before = [] as readonly Uint8Array[] } = {},
): Uint8Array {
  const data = new Uint8Array(samples.length * 2);
  const dataView = new DataView(data.buffer);
  samples.forEach((sample, index) => {
    dataView.setInt16(index * 2, sample, true);
  });
  const fmt = new Uint8Array(16);
  const fmtView = new DataView(fmt.buffer);
  fmtView.setUint16(0, format, true);
  fmtView.setUint16(2, channels, true);
  fmtView.setUint32(4, rate, true);
  fmtView.setUint32(8, (rate * channels * bits) / 8, true);
  fmtView.setUint16(12, (channels * bits) / 8, true);
  fmtView.setUint16(14, bits, true);
  const chunk = (id: string, body: Uint8Array) => {
    const head = new Uint8Array(8 + body.length + (body.length % 2));
    head.set(new TextEncoder().encode(id), 0);
    new DataView(head.buffer).setUint32(4, body.length, true);
    head.set(body, 8);
    return head;
  };
  const parts = [
    chunk('fmt ', fmt),
    ...before.map((body) => chunk('LIST', body)),
    chunk('data', data),
  ];
  const length = parts.reduce((total, part) => total + part.length, 4);
  const file = new Uint8Array(8 + length);
  file.set(new TextEncoder().encode('RIFF'), 0);
  new DataView(file.buffer).setUint32(4, length, true);
  file.set(new TextEncoder().encode('WAVE'), 8);
  let at = 12;
  for (const part of parts) {
    file.set(part, at);
    at += part.length;
  }
  return file;
}
