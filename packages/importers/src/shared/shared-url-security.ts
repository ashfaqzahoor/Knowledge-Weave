import { isIP } from "node:net";

function ipv4Number(address: string): number | undefined {
  const parts = address.split(".").map(Number);
  if (
    parts.length !== 4 ||
    parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  ) {
    return undefined;
  }
  return parts.reduce((value, part) => value * 256 + part, 0) >>> 0;
}

function inIpv4Range(value: number, base: string, bits: number): boolean {
  const baseValue = ipv4Number(base);
  if (baseValue === undefined) return false;
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return (value & mask) === (baseValue & mask);
}

function ipv6Parts(address: string): number[] | undefined {
  const zoneIndex = address.indexOf("%");
  const value = zoneIndex === -1 ? address : address.slice(0, zoneIndex);
  const [left = "", right = ""] = value.split("::", 2);
  if (value.split("::").length > 2) return undefined;
  const expand = (part: string): string[] => (part === "" ? [] : part.split(":"));
  const convertIpv4Tail = (parts: string[]): string[] | undefined => {
    const last = parts.at(-1);
    if (last === undefined || !last.includes(".")) return parts;
    const numeric = ipv4Number(last);
    if (numeric === undefined) return undefined;
    return [
      ...parts.slice(0, -1),
      ((numeric >>> 16) & 0xffff).toString(16),
      (numeric & 0xffff).toString(16),
    ];
  };
  const convertedLeft = convertIpv4Tail(expand(left));
  const convertedRight = convertIpv4Tail(expand(right));
  if (convertedLeft === undefined || convertedRight === undefined) return undefined;
  const missing = 8 - convertedLeft.length - convertedRight.length;
  if ((value.includes("::") && missing < 1) || (!value.includes("::") && missing !== 0)) {
    return undefined;
  }
  const parts = [
    ...convertedLeft,
    ...Array.from({ length: missing }, () => "0"),
    ...convertedRight,
  ];
  const numbers = parts.map((part) => Number.parseInt(part, 16));
  return numbers.length === 8 &&
    numbers.every((part) => Number.isInteger(part) && part >= 0 && part <= 0xffff)
    ? numbers
    : undefined;
}

export function isPublicNetworkAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) {
    const value = ipv4Number(address);
    if (value === undefined) return false;
    const blocked: readonly [string, number][] = [
      ["0.0.0.0", 8],
      ["10.0.0.0", 8],
      ["100.64.0.0", 10],
      ["127.0.0.0", 8],
      ["169.254.0.0", 16],
      ["172.16.0.0", 12],
      ["192.0.0.0", 24],
      ["192.0.2.0", 24],
      ["192.168.0.0", 16],
      ["198.18.0.0", 15],
      ["198.51.100.0", 24],
      ["203.0.113.0", 24],
      ["224.0.0.0", 4],
      ["240.0.0.0", 4],
    ];
    return !blocked.some(([base, bits]) => inIpv4Range(value, base, bits));
  }
  if (family === 6) {
    const parts = ipv6Parts(address);
    if (parts === undefined) return false;
    if (parts.slice(0, 5).every((part) => part === 0) && parts[5] === 0xffff) {
      const part6 = parts[6] ?? 0;
      const part7 = parts[7] ?? 0;
      const mapped = `${part6 >>> 8}.${part6 & 0xff}.${part7 >>> 8}.${part7 & 0xff}`;
      return isPublicNetworkAddress(mapped);
    }
    const allZero = parts.every((part) => part === 0);
    const loopback = parts.slice(0, 7).every((part) => part === 0) && parts[7] === 1;
    const first = parts[0] ?? 0;
    const documentation = first === 0x2001 && parts[1] === 0x0db8;
    return !(
      allZero ||
      loopback ||
      (first & 0xfe00) === 0xfc00 ||
      (first & 0xffc0) === 0xfe80 ||
      (first & 0xff00) === 0xff00 ||
      documentation
    );
  }
  return false;
}
