// Small ZIP writer. Entries are stored uncompressed (JPEGs do not compress further).
(function (root) {
  const table = new Uint32Array(256).map((_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n >>> 0;
  });
  function crc32(b) {
    let c = 0xffffffff;
    for (let i = 0; i < b.length; i++) c = table[(c ^ b[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  // files: [{name, data: string | Uint8Array, date: Date}]
  function makeZip(files) {
    const enc = new TextEncoder(), parts = [], central = [];
    let offset = 0, cdSize = 0;
    const header = (size, fields) => {
      const v = new DataView(new ArrayBuffer(size));
      for (const [off, len, val] of fields) len === 2 ? v.setUint16(off, val, true) : v.setUint32(off, val, true);
      return new Uint8Array(v.buffer);
    };
    for (const f of files) {
      const name = enc.encode(f.name);
      const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
      const d = f.date || new Date();
      const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
      const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
      const crc = crc32(data), n = data.length;
      const local = header(30, [[0,4,0x04034b50],[4,2,20],[6,2,0x800],[10,2,time],[12,2,date],[14,4,crc],[18,4,n],[22,4,n],[26,2,name.length]]);
      const cd = header(46, [[0,4,0x02014b50],[4,2,20],[6,2,20],[8,2,0x800],[12,2,time],[14,2,date],[16,4,crc],[20,4,n],[24,4,n],[28,2,name.length],[42,4,offset]]);
      parts.push(local, name, data);
      central.push(cd, name);
      offset += 30 + name.length + n;
      cdSize += 46 + name.length;
    }
    const end = header(22, [[0,4,0x06054b50],[8,2,files.length],[10,2,files.length],[12,4,cdSize],[16,4,offset]]);
    return new Blob([...parts, ...central, end], { type: 'application/zip' });
  }
  if (typeof module !== 'undefined') module.exports = { makeZip }; else root.makeZip = makeZip;
})(this);
