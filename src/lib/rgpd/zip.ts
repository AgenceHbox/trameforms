// Archive ZIP écrite à la main, méthode « stored » (aucune compression), sans dépendance. Servie à
// l'export RGPD (sélection de réponses, export d'espace) : un fichier JSON d'index + les pièces
// jointes. Les noms d'entrée sont encodés en UTF-8 (bit 11 de « general purpose flag » posé) ; les
// octets ne sont jamais réinterprétés.
//
// Format : en-têtes locaux + données, répertoire central, enregistrement de fin (EOCD). Le CRC-32
// est celui des données **non compressées**, calculé sur la table standard IEEE 802.3.

const LOCAL_SIGNATURE = 0x04034b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const EOCD_SIGNATURE = 0x06054b50;

// Table CRC-32 (polynôme 0xEDB88320, réflexion), générée une fois.
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[i] = c >>> 0;
}

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export type ZipEntry = {
  // Nom d'entrée, sans chemin absolu ni « ../ » (séparateurs « / »). Ex. « reponses.json »,
  // « pieces/<clé>/<nom> ». Jamais interprété par le système de fichiers : l'archive est construite
  // en mémoire et téléchargée, jamais décompressée côté serveur.
  name: string;
  data: Uint8Array;
};

// Date DOS (années depuis 1980, mois 1-12, jour 1-31, heure/min/sec) à partir d'un timestamp.
function dosDateTime(date: Date): { time: number; date: number } {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  const year = Math.max(0, date.getFullYear() - 1980);
  const dateBits = (year << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { time: time & 0xffff, date: dateBits & 0xffff };
}

// Écriture d'entiers little-endian dans un tampon extensible.
class ByteWriter {
  private chunks: Uint8Array[] = [];
  length = 0;

  u16(value: number): void {
    const buf = new Uint8Array(2);
    buf[0] = value & 0xff;
    buf[1] = (value >>> 8) & 0xff;
    this.push(buf);
  }

  u32(value: number): void {
    const buf = new Uint8Array(4);
    buf[0] = value & 0xff;
    buf[1] = (value >>> 8) & 0xff;
    buf[2] = (value >>> 16) & 0xff;
    buf[3] = (value >>> 24) & 0xff;
    this.push(buf);
  }

  bytes(bytes: Uint8Array): void {
    this.push(bytes);
  }

  private push(buf: Uint8Array): void {
    this.chunks.push(buf);
    this.length += buf.length;
  }

  toUint8Array(): Uint8Array {
    const out = new Uint8Array(this.length);
    let offset = 0;
    for (const chunk of this.chunks) {
      out.set(chunk, offset);
      offset += chunk.length;
    }
    return out;
  }
}

const encoder = new TextEncoder();

// Construit une archive ZIP « stored ». Chaque entrée est écrite telle quelle ; le répertoire
// central et l'EOCD référencent les mêmes octets. Aucune compression, aucun chiffrement.
export function buildZip(entries: ZipEntry[], now: Date = new Date()): Uint8Array {
  const writer = new ByteWriter();
  const central: { entry: ZipEntry; crc: number; offset: number; date: { time: number; date: number } }[] = [];

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const data = entry.data;
    const crc = crc32(data);
    const offset = writer.length;
    const { time, date } = dosDateTime(now);

    // En-tête local : bit 3 (data descriptor) non posé (tailles connues), bit 11 = noms UTF-8.
    writer.u32(LOCAL_SIGNATURE);
    writer.u16(20); // version needed (2.0)
    writer.u16(0x0800); // general purpose flag : UTF-8
    writer.u16(0); // méthode stored
    writer.u16(time);
    writer.u16(date);
    writer.u32(crc);
    writer.u32(data.length); // taille compressée = taille (stored)
    writer.u32(data.length); // taille non compressée
    writer.u16(nameBytes.length);
    writer.u16(0); // extra field length
    writer.bytes(nameBytes);
    writer.bytes(data);

    central.push({ entry, crc, offset, date: { time, date } });
  }

  const centralOffset = writer.length;
  for (const item of central) {
    const nameBytes = encoder.encode(item.entry.name);
    writer.u32(CENTRAL_SIGNATURE);
    writer.u16(20); // version made by (2.0)
    writer.u16(20); // version needed
    writer.u16(0x0800); // UTF-8
    writer.u16(0); // stored
    writer.u16(item.date.time);
    writer.u16(item.date.date);
    writer.u32(item.crc);
    writer.u32(item.entry.data.length);
    writer.u32(item.entry.data.length);
    writer.u16(nameBytes.length);
    writer.u16(0); // extra
    writer.u16(0); // comment
    writer.u16(0); // disk number start
    writer.u16(0); // internal attrs
    writer.u32(0); // external attrs
    writer.u32(item.offset);
    writer.bytes(nameBytes);
  }
  const centralSize = writer.length - centralOffset;

  writer.u32(EOCD_SIGNATURE);
  writer.u16(0); // disk
  writer.u16(0); // disk with central dir
  writer.u16(central.length); // entries on this disk
  writer.u16(central.length); // total entries
  writer.u32(centralSize);
  writer.u32(centralOffset);
  writer.u16(0); // comment length

  return writer.toUint8Array();
}
