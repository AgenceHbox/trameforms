import { describe, expect, it } from "vitest";
import { buildZip, crc32 } from "./zip";

const encoder = new TextEncoder();

function u16(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function u32(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
}

function indexOfBytes(haystack: Uint8Array, needle: Uint8Array): number {
  outer: for (let i = 0; i <= haystack.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) continue outer;
    }
    return i;
  }
  return -1;
}

describe("crc32", () => {
  it("vérifie la valeur de contrôle IEEE (check value 0xCBF43926)", () => {
    expect(crc32(encoder.encode("123456789"))).toBe(0xcbf43926);
  });
});

describe("buildZip", () => {
  it("écrit une archive « stored » lisible : en-tête local, données, répertoire central, EOCD", () => {
    const data = encoder.encode("contenu de test");
    const zip = buildZip([{ name: "reponses.json", data }]);

    // En-tête local.
    expect(u32(zip, 0)).toBe(0x04034b50);
    expect(u16(zip, 8)).toBe(0); // méthode stored
    expect(u32(zip, 14)).toBe(crc32(data));
    expect(u32(zip, 18)).toBe(data.length); // taille compressée
    expect(u32(zip, 22)).toBe(data.length); // taille non compressée
    const nameLength = u16(zip, 26);
    const extraLength = u16(zip, 28);
    expect(new TextDecoder().decode(zip.slice(30, 30 + nameLength))).toBe("reponses.json");
    const dataOffset = 30 + nameLength + extraLength;
    expect(new TextDecoder().decode(zip.slice(dataOffset, dataOffset + data.length))).toBe("contenu de test");

    // Répertoire central + EOCD.
    const centralOffset = dataOffset + data.length;
    expect(u32(zip, centralOffset)).toBe(0x02014b50);
    const centralSize = zip.length - centralOffset - 22;
    const eocdOffset = centralOffset + centralSize;
    expect(u32(zip, eocdOffset)).toBe(0x06054b50);
    expect(u16(zip, eocdOffset + 10)).toBe(1); // 1 entrée
  });

  it("embarque plusieurs entrées dans l'ordre, avec des noms UTF-8", () => {
    const zip = buildZip([
      { name: "a/é.json", data: encoder.encode("un") },
      { name: "b/ß.txt", data: encoder.encode("deux") },
    ]);
    // L'EOCD annonce deux entrées.
    expect(u16(zip, zip.length - 22 + 10)).toBe(2);
    // Les deux en-têtes locaux sont présents, dans l'ordre.
    expect(u32(zip, 0)).toBe(0x04034b50);
    const firstData = indexOfBytes(zip, encoder.encode("un"));
    const secondData = indexOfBytes(zip, encoder.encode("deux"));
    expect(firstData).toBeGreaterThan(0);
    expect(secondData).toBeGreaterThan(firstData);
  });

  it("n'altère jamais les octets binaires (aller-retour des données)", () => {
    const bytes = new Uint8Array(256);
    for (let i = 0; i < bytes.length; i++) bytes[i] = i;
    const zip = buildZip([{ name: "bin.bin", data: bytes }]);
    const nameLength = u16(zip, 26);
    const dataOffset = 30 + nameLength;
    const roundtrip = zip.slice(dataOffset, dataOffset + bytes.length);
    expect([...roundtrip]).toEqual([...bytes]);
  });
});
