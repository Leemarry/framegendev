export interface ZipEntry {
	name: string;
	data: Uint8Array;
}

const encoder = new TextEncoder();

const crcTable = (() => {
	const table = new Uint32Array(256);
	for (let index = 0; index < 256; index += 1) {
		let value = index;
		for (let bit = 0; bit < 8; bit += 1) {
			value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
		}
		table[index] = value >>> 0;
	}
	return table;
})();

const crc32 = (data: Uint8Array): number => {
	let value = 0xffffffff;
	for (const byte of data) {
		value = crcTable[(value ^ byte) & 0xff] ^ (value >>> 8);
	}
	return (value ^ 0xffffffff) >>> 0;
};

const uniqueEntries = (entries: ZipEntry[]): ZipEntry[] => {
	const used = new Map<string, number>();
	return entries.map((entry) => {
		const name = entry.name.trim() || "file";
		const count = used.get(name) ?? 0;
		used.set(name, count + 1);
		if (count === 0) return { ...entry, name };
		const dot = name.lastIndexOf(".");
		const uniqueName =
			dot > 0 ? `${name.slice(0, dot)} (${count})${name.slice(dot)}` : `${name} (${count})`;
		return { ...entry, name: uniqueName };
	});
};

const writeU16 = (view: DataView, offset: number, value: number) => {
	view.setUint16(offset, value, true);
};

const writeU32 = (view: DataView, offset: number, value: number) => {
	view.setUint32(offset, value >>> 0, true);
};

/**
 * Builds a standards-compliant store-only ZIP. Generated videos are already
 * compressed, so deflating again would add CPU and memory without saving much.
 */
export function zipStore(entries: ZipEntry[]): Uint8Array {
	if (entries.length === 0) throw new Error("ZIP 至少需要一个文件");
	const files = uniqueEntries(entries).map((entry) => ({
		...entry,
		nameBytes: encoder.encode(entry.name),
		crc: crc32(entry.data),
	}));
	const localSize = files.reduce(
		(total, file) => total + 30 + file.nameBytes.length + file.data.length,
		0,
	);
	const centralSize = files.reduce((total, file) => total + 46 + file.nameBytes.length, 0);
	const bytes = new Uint8Array(localSize + centralSize + 22);
	const view = new DataView(bytes.buffer);
	let offset = 0;
	const localOffsets: number[] = [];

	for (const file of files) {
		localOffsets.push(offset);
		writeU32(view, offset, 0x04034b50);
		writeU16(view, offset + 4, 20);
		writeU16(view, offset + 6, 0x0800);
		writeU16(view, offset + 8, 0);
		writeU16(view, offset + 10, 0);
		writeU16(view, offset + 12, 0);
		writeU32(view, offset + 14, file.crc);
		writeU32(view, offset + 18, file.data.length);
		writeU32(view, offset + 22, file.data.length);
		writeU16(view, offset + 26, file.nameBytes.length);
		writeU16(view, offset + 28, 0);
		offset += 30;
		bytes.set(file.nameBytes, offset);
		offset += file.nameBytes.length;
		bytes.set(file.data, offset);
		offset += file.data.length;
	}

	const centralOffset = offset;
	files.forEach((file, index) => {
		writeU32(view, offset, 0x02014b50);
		writeU16(view, offset + 4, 20);
		writeU16(view, offset + 6, 20);
		writeU16(view, offset + 8, 0x0800);
		writeU16(view, offset + 10, 0);
		writeU16(view, offset + 12, 0);
		writeU16(view, offset + 14, 0);
		writeU32(view, offset + 16, file.crc);
		writeU32(view, offset + 20, file.data.length);
		writeU32(view, offset + 24, file.data.length);
		writeU16(view, offset + 28, file.nameBytes.length);
		writeU16(view, offset + 30, 0);
		writeU16(view, offset + 32, 0);
		writeU16(view, offset + 34, 0);
		writeU16(view, offset + 36, 0);
		writeU32(view, offset + 38, 0);
		writeU32(view, offset + 42, localOffsets[index] ?? 0);
		offset += 46;
		bytes.set(file.nameBytes, offset);
		offset += file.nameBytes.length;
	});

	writeU32(view, offset, 0x06054b50);
	writeU16(view, offset + 4, 0);
	writeU16(view, offset + 6, 0);
	writeU16(view, offset + 8, files.length);
	writeU16(view, offset + 10, files.length);
	writeU32(view, offset + 12, centralSize);
	writeU32(view, offset + 16, centralOffset);
	writeU16(view, offset + 20, 0);
	return bytes;
}

export const createZipBlob = (entries: ZipEntry[]): Blob => {
	const bytes = zipStore(entries);
	return new Blob([bytes.slice().buffer], { type: "application/zip" });
};
