// Read DSH session transcripts straight from disk.
//
// DSH keeps each conversation as `~/.dsh/sessions/<workspace>/session.v4.jsonl.zstd`:
// a sequence of concatenated zstd frames, one per append, each frame holding one
// or more JSONL records. That is why a single zstd decompress only returns the
// first frame — the files are not one frame of one stream.
//
// Usage:
//   node scripts/dev/dsh-session.mjs list [--workspace <substr>]
//   node scripts/dev/dsh-session.mjs read <session.jsonl.zstd|sessionId> [--json]
//   node scripts/dev/dsh-session.mjs grep <pattern> [--workspace <substr>]
//
// Read-only by design: this never writes to ~/.dsh.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { zstdDecompressSync } from "node:zlib";

const ZSTD_MAGIC = 0xfd2fb528;
const SESSION_FILE = "session.v4.jsonl.zstd";

/** Resolve the DSH home the same way the CLI does. */
function dshHome() {
	return process.env.DSH_HOME?.trim() || join(homedir(), ".dsh");
}

/**
 * Return the end offset of the zstd frame starting at `start`.
 *
 * A frame is magic(4) | frame-header | blocks | optional checksum, and the block
 * headers are what say where it ends. Walking them is what makes every append
 * readable; decompressing the file as one stream stops after the first frame.
 */
function frameEnd(buffer, start) {
	if (buffer.readUInt32LE(start) !== ZSTD_MAGIC) {
		throw new Error(`bad zstd magic at ${start}`);
	}
	const descriptor = buffer[start + 4];
	const contentSizeFlag = descriptor >> 6;
	const singleSegment = (descriptor >> 5) & 1;
	const hasChecksum = (descriptor >> 2) & 1;
	const dictionaryIdFlag = descriptor & 3;

	let position = start + 5;
	if (!singleSegment) position += 1;
	position += [0, 1, 2, 4][dictionaryIdFlag];
	position += [singleSegment ? 1 : 0, 2, 4, 8][contentSizeFlag];

	for (;;) {
		const header = buffer[position] | (buffer[position + 1] << 8) | (buffer[position + 2] << 16);
		const lastBlock = header & 1;
		const blockType = (header >> 1) & 3;
		const blockSize = header >>> 3;
		position += 3;
		// An RLE block carries a single byte regardless of blockSize.
		position += blockType === 1 ? 1 : blockSize;
		if (lastBlock) break;
	}
	if (hasChecksum) position += 4;
	return position;
}

/** Split a transcript into its frames and decompress each one. */
function decodeFrames(buffer) {
	const chunks = [];
	let offset = 0;
	while (offset < buffer.length && buffer.readUInt32LE(offset) === ZSTD_MAGIC) {
		const end = frameEnd(buffer, offset);
		chunks.push(zstdDecompressSync(buffer.subarray(offset, end)).toString("utf8"));
		offset = end;
	}
	if (offset !== buffer.length) {
		throw new Error(`trailing ${buffer.length - offset} bytes are not a zstd frame`);
	}
	return chunks;
}

/** Decode one transcript file into its JSONL records. */
function readTranscript(file) {
	const text = decodeFrames(readFileSync(file)).join("");
	return text
		.split("\n")
		.filter((line) => line.trim().length > 0)
		.map((line, index) => {
			try {
				return JSON.parse(line);
			} catch {
				return { type: "unparsed", line: index, raw: line };
			}
		});
}

/**
 * List every transcript on disk, newest first.
 *
 * The layout is `sessions/<escaped-cwd>/<session-uuid>/session.v4.jsonl.zstd`,
 * so a workspace holds one directory per conversation.
 */
function listSessions(filter) {
	const root = join(dshHome(), "sessions");
	let workspaces;
	try {
		workspaces = readdirSync(root);
	} catch {
		return [];
	}
	const rows = [];
	for (const workspace of workspaces) {
		if (filter && !workspace.toLowerCase().includes(filter.toLowerCase())) continue;
		const workspaceDirectory = join(root, workspace);
		let sessions;
		try {
			sessions = readdirSync(workspaceDirectory);
		} catch {
			continue;
		}
		for (const sessionId of sessions) {
			const file = join(workspaceDirectory, sessionId, SESSION_FILE);
			let stats;
			try {
				stats = statSync(file);
			} catch {
				continue;
			}
			rows.push({
				workspace,
				sessionId,
				file,
				bytes: stats.size,
				modified: stats.mtime.toISOString(),
			});
		}
	}
	return rows.sort((left, right) => right.modified.localeCompare(left.modified));
}

/** Resolve an argument that may be a path, a session id, or a workspace fragment. */
function resolveTranscript(target) {
	if (target.endsWith(".zstd")) return target;
	const rows = listSessions();
	const match =
		rows.find((row) => row.sessionId === target) ??
		rows.find((row) => row.sessionId.startsWith(target)) ??
		rows.find((row) => row.workspace.includes(target));
	if (!match) throw new Error(`no transcript matches ${JSON.stringify(target)}`);
	return match.file;
}

/** Flatten the content blocks DSH stores into plain text. */
function contentText(content) {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.map((block) => {
			if (!block || typeof block !== "object") return "";
			if (typeof block.text === "string") return block.text;
			// Tool traffic is the bulk of a transcript; name the call instead of
			// dumping its payload.
			if (block.type === "tool-call") return `[tool ${block.name ?? block.toolName ?? "?"}]`;
			if (block.type === "tool-result") return "[tool result]";
			return "";
		})
		.filter(Boolean)
		.join(" ");
}

/** Turn one record into a readable line. */
function describe(record) {
	const type = record.type ?? "?";
	// Every record is {type, seq, time, data}; the payload shape depends on type.
	const data = record.data ?? {};
	const message = data.message ?? data;

	let body = "";
	switch (type) {
		case "session":
			body = `${record.id} at ${record.cwd}`;
			break;
		case "system/message":
		case "user/message":
		case "assistant/message":
			body = contentText(message.content ?? data.content);
			break;
		case "session/title":
			body = data.title ?? "";
			break;
		case "request/context":
			body = `${data.provider ?? "?"}/${data.model ?? "?"}`;
			break;
		case "session/title-llm-request":
			body = `${data.route?.provider ?? "?"}/${data.route?.model ?? "?"}`;
			break;
		default:
			body = contentText(data.content) || (data.title ?? "");
	}

	const text = String(body).replace(/\s+/g, " ").trim();
	if (!text) return null;
	const when = record.time ? new Date(record.time).toISOString().slice(11, 19) : "--:--:--";
	return `${when} ${type}: ${text.slice(0, 400)}`;
}

function formatBytes(bytes) {
	return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function main(argv) {
	const [command = "list", ...rest] = argv;
	const workspaceFlag = rest.indexOf("--workspace");
	const workspace = workspaceFlag >= 0 ? rest[workspaceFlag + 1] : "";
	if (workspaceFlag >= 0 && (!workspace || workspace.startsWith("--"))) {
		throw new Error("--workspace needs a value, e.g. --workspace framegendev");
	}
	// Drop the flag and its value; index 0 must stay when the flag is absent.
	const positional = rest.filter(
		(arg, index) => !arg.startsWith("--") && (workspaceFlag < 0 || index !== workspaceFlag + 1),
	);

	switch (command) {
		case "list": {
			const rows = listSessions(workspace);
			if (rows.length === 0) {
				console.log("no transcripts found under " + join(dshHome(), "sessions"));
				return;
			}
			for (const row of rows) {
				console.log(
					`${row.modified.slice(0, 19)}  ${formatBytes(row.bytes).padStart(8)}  ${row.sessionId}  ${row.workspace}`,
				);
			}
			const total = rows.reduce((sum, row) => sum + row.bytes, 0);
			console.log(`\n${rows.length} transcript(s), ${formatBytes(total)} total`);
			return;
		}
		case "read": {
			const target = positional[0];
			if (!target) throw new Error("read needs a transcript path or a workspace substring");
			const file = resolveTranscript(target);
			const records = readTranscript(file);
			console.log(`# ${file}`);
			console.log(`# ${records.length} record(s)`);
			for (const record of records) {
				const line = describe(record);
				if (line) console.log(line);
			}
			return;
		}
		case "grep": {
			const pattern = positional[0];
			if (!pattern) throw new Error("grep needs a pattern");
			const regex = new RegExp(pattern, "iu");
			for (const row of listSessions(workspace)) {
				let records;
				try {
					records = readTranscript(row.file);
				} catch (error) {
					console.log(`${row.workspace}: unreadable (${error.message})`);
					continue;
				}
				records.forEach((record, index) => {
					const line = describe(record);
					if (line && regex.test(line)) console.log(`${row.sessionId}#${index} ${line}`);
				});
			}
			return;
		}
		default:
			throw new Error(`unknown command ${JSON.stringify(command)}; use list, read, or grep`);
	}
}

try {
	main(process.argv.slice(2));
} catch (error) {
	console.error(`dsh-session: ${error.message}`);
	process.exitCode = 1;
}
