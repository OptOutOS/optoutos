import { generateKeyPairSync, randomBytes, sign as cryptoSign } from "node:crypto";

function encodeLen(len: number): Buffer {
  if (len < 0x80) return Buffer.from([len]);
  const bytes: number[] = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}
const tag = (t: number, body: Buffer): Buffer => Buffer.concat([Buffer.from([t]), encodeLen(body.length), body]);
const seq = (...items: Buffer[]): Buffer => tag(0x30, Buffer.concat(items));
const set = (...items: Buffer[]): Buffer => tag(0x31, Buffer.concat(items));
const int = (raw: Buffer): Buffer => {
  let s = 0;
  while (s < raw.length - 1 && raw[s] === 0) s++;
  const slice = raw.subarray(s);
  return tag(0x02, (slice[0] ?? 0) & 0x80 ? Buffer.concat([Buffer.from([0]), slice]) : slice);
};
const bitStr = (b: Buffer): Buffer => tag(0x03, Buffer.concat([Buffer.from([0]), b]));
const utf8 = (t: string): Buffer => tag(0x0c, Buffer.from(t, "utf8"));
const oid = (o: string): Buffer => {
  const parts = o.split(".").map(Number);
  const out = [parts[0]! * 40 + parts[1]!];
  for (const part of parts.slice(2)) {
    const enc = [part & 0x7f];
    let v = part >>> 7;
    while (v > 0) {
      enc.unshift(0x80 | (v & 0x7f));
      v >>>= 7;
    }
    out.push(...enc);
  }
  return tag(0x06, Buffer.from(out));
};
const utcTime = (d: Date): Buffer => {
  const p = (n: number): string => String(n).padStart(2, "0");
  const str = `${p(d.getUTCFullYear() % 100)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
  return tag(0x17, Buffer.from(str, "ascii"));
};

/** Generates an ephemeral self-signed ECDSA P-256 cert/key pair strictly for loopback TLS unit tests. */
export function generateLoopbackTestCert(): { cert: string; key: string } {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const spki = publicKey.export({ type: "spki", format: "der" }) as Buffer;
  const sigAlg = seq(oid("1.2.840.10045.4.3.2")); // ecdsa-with-SHA256
  const name = seq(set(seq(oid("2.5.4.3"), utf8("127.0.0.1"))));
  const now = new Date();
  const later = new Date(now.getTime() + 86_400_000);
  const tbs = seq(
    tag(0xa0, int(Buffer.from([2]))), // v3
    int(randomBytes(8)),
    sigAlg,
    name,
    seq(utcTime(new Date(now.getTime() - 60_000)), utcTime(later)),
    name,
    spki,
  );
  const sig = cryptoSign("sha256", tbs, privateKey);
  const certDer = seq(tbs, sigAlg, bitStr(sig));
  const pem = `-----BEGIN CERTIFICATE-----\n${certDer.toString("base64").replace(/.{1,64}/g, "$&\n")}-----END CERTIFICATE-----\n`;
  const keyPem = privateKey.export({ type: "pkcs8", format: "pem" }) as string;
  return { cert: pem, key: keyPem };
}
