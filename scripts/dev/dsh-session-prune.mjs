// Prune old DSH session transcripts, keeping the index consistent.
//
// A transcript lives at `~/.dsh/sessions/<escaped-cwd>/<session-id>/session.v4.jsonl.zstd`.
// The session id is also recorded in `~/.dsh/storages/workspace.json`, in three
// places, so deleting the folder alone leaves dangling ids behind:
//   - tables.workspaces[<workspaceId>].sessionIds
//   - global.archivedSessionIds
//   - global.pinnedSessionIds
//
// Safety rules this script follows, because transcripts are user data:
//   - dry run unless --apply is passed;
//   - refuses to touch pinned sessions;
//   - refuses to delete anything not strictly inside ~/.dsh/sessions;
//   - backs up workspace.json before rewriting it;
//   - refuses to rewrite the index while the DeepSeek Harness app is running,
//     since the app holds that state in memory and would overwrite the file.
//
// Usage:
//   node scripts/dev/dsh-session-prune.mjs --older-than 14            # dry run
//   node scripts/dev/dsh-session-prune.mjs --older-than 14 --apply
//   node scripts/dev/dsh-session-prune.mjs --workspace <substr> --older-than 7 --apply
//   node scripts/dev/dsh-session-prune.mjs --keep-latest 3 --older-than 14 --apply
import { copyFileSync, existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { join, resolve, sep } from "node:path";

const SESSION_FILE = "session.v4.jsonl.zstd";

function dshHome() {
	return process.env.DSH_HOME?.trim() || join(homedir(), ".dsh");
}

function parseArgs(argv) {
	const options = {
		apply: false,
		olderThanDays: Number.NaN,
		workspace: "",
		keepLatest: 0,
		dryRunExplicit: false,
	};
	for (let index = 0; index < argv.length; index += 1) {
		const arg = argv[index];
		switch (arg) {
			case "--apply":
				options.apply = true;
				break;
			case "--dry-run":
				options.dryRunExplicit = true;
				break;
			case "--older-than":
				options.olderThanDays = Number(argv[index + 1]);
				index += 1;
				break;
			case "--workspace":
				options.workspace = argv[index + 1] ?? "";
				if (!options.workspace || options.workspace.startsWith("--")) {
					throw new Error("--workspace needs a value, e.g. --workspace framegendev");
				}
				index += 1;
				break;
			case "--keep-latest":
				options.keepLatest = Number(argv[index + 1]);
				index += 1;
				break;
			default:
				throw new Error(`unknown argument ${JSON.stringify(arg)}`);
		}
	}
	if (!Number.isFinite(options.olderThanDays) || options.olderThanDays < 0) {
		throw new Error("--older-than <days> is required, e.g. --older-than 14");
	}
	if (options.apply && options.dryRunExplicit) {
		throw new Error("--apply and --dry-run are mutually exclusive");
	}
	return options;
}

/** Every transcript on disk, with the parsed session id. */
function listTranscripts(workspaceFilter) {
	const root = join(dshHome(), "sessions");
	if (!existsSync(root)) return [];
	const rows = [];
	for (const workspace of readdirSync(root)) {
		if (workspaceFilter && !workspace.toLowerCase().includes(workspaceFilter.toLowerCase())) continue;
		const workspaceDirectory = join(root, workspace);
		let sessions;
		try {
			sessions = readdirSync(workspaceDirectory, { withFileTypes: true });
		} catch {
			continue;
		}
		for (const entry of sessions) {
			if (!entry.isDirectory()) continue;
			const directory = join(workspaceDirectory, entry.name);
			const file = join(directory, SESSION_FILE);
			let stats;
			try {
				stats = statSync(file);
			} catch {
				continue;
			}
			rows.push({
				workspace,
				sessionId: entry.name,
				directory,
				file,
				bytes: stats.size,
				modified: stats.mtime,
			});
		}
	}
	return rows;
}

/** Refuse to operate outside the sessions directory. */
function assertInsideSessions(target) {
	const root = resolve(dshHome(), "sessions");
	const full = resolve(target);
	if (full !== root && !full.startsWith(root + sep)) {
		throw new Error(`refusing to touch ${full}: outside ${root}`);
	}
	return full;
}

function formatBytes(bytes) {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
	return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function isHarnessRunning() {
	// The app keeps workspace.json in memory; rewriting it underneath a running
	// app loses the change or corrupts the view, so treat it as a hard stop.
	try {
		const output = execFileSync(
			"powershell",
			[
				"-NoProfile",
				"-Command",
				"(Get-Process -Name 'DeepSeek Harness' -ErrorAction SilentlyContinue | Measure-Object).Count",
			],
			{ encoding: "utf8" },
		);
		return Number(output.trim()) > 0;
	} catch {
		// Checking is best effort: on a platform without powershell, continue.
		return false;
	}
}

function main(argv) {
	const options = parseArgs(argv);
	const cutoff = new Date(Date.now() - options.olderThanDays * 24 * 60 * 60 * 1000);
	const all = listTranscripts(options.workspace).sort((left, right) => right.modified - left.modified);

	// Never delete the newest few sessions even if they are old: the most recent
	// conversation is the one a user is most likely still reading.
	const keep = new Set(all.slice(0, Math.max(0, options.keepLatest)).map((row) => row.sessionId));

	const indexFile = join(dshHome(), "storages", "workspace.json");
	const index = existsSync(indexFile) ? JSON.parse(readFileSync(indexFile, "utf8")) : null;
	const pinned = new Set(index?.global?.pinnedSessionIds ?? []);

	const candidates = all.filter((row) => {
		if (keep.has(row.sessionId)) return false;
		if (pinned.has(row.sessionId)) return false;
		return row.modified < cutoff;
	});
	const skippedPinned = all.filter((row) => pinned.has(row.sessionId)).length;
	const keptLatest = all.filter((row) => keep.has(row.sessionId)).length;

	if (candidates.length === 0) {
		console.log(`没有早于 ${options.olderThanDays} 天的可删会话。`);
		return;
	}

	const bytes = candidates.reduce((sum, row) => sum + row.bytes, 0);
	console.log(`候选 ${candidates.length} 个会话，共 ${formatBytes(bytes)}（保留最近 ${keptLatest} 个、跳过 ${skippedPinned} 个置顶）`);
	for (const row of candidates.slice(0, 10)) {
		console.log(`  ${row.modified.toISOString().slice(0, 10)}  ${formatBytes(row.bytes).padStart(8)}  ${row.sessionId}  ${row.workspace}`);
	}
	if (candidates.length > 10) console.log(`  … 其余 ${candidates.length - 10} 个`);

	if (!options.apply) {
		console.log("\n这是演练，没有删除任何文件。确认无误后加 --apply 执行。");
		return;
	}

	if (isHarnessRunning()) {
		throw new Error("DeepSeek Harness 正在运行：它会用内存里的状态覆盖索引，请先完全退出该应用再执行 --apply");
	}

	// Back up the index before touching it; deleting transcripts is already
	// irreversible, so at least the index edit must be recoverable.
	if (index) {
		const backup = `${indexFile}.before-prune-${Date.now()}.bak`;
		copyFileSync(indexFile, backup);
		console.log(`已备份索引：${backup}`);
	}

	const removed = new Set(candidates.map((row) => row.sessionId));
	const deletedIds = new Set();
	for (const row of candidates) {
		const directory = assertInsideSessions(row.directory);
		rmSync(directory, { recursive: true, force: true });
		deletedIds.add(row.sessionId);
	}

	if (index) {
		// Mirror the deletion into all three index locations, or the UI keeps
		// listing sessions whose transcripts no longer exist.
		index.global.archivedSessionIds = (index.global.archivedSessionIds ?? []).filter((id) => !removed.has(id));
		index.global.pinnedSessionIds = (index.global.pinnedSessionIds ?? []).filter((id) => !removed.has(id));
		for (const workspace of Object.values(index.tables?.workspaces ?? {})) {
			if (!Array.isArray(workspace.sessionIds)) continue;
			workspace.sessionIds = workspace.sessionIds.filter((id) => !removed.has(id));
		}
		writeFileSync(indexFile, JSON.stringify(index, null, 2), "utf8");
		console.log("索引已同步更新。");
	}

	console.log(`\n完成：删除 ${deletedIds.size} 个会话，释放 ${formatBytes(bytes)}。`);
}

try {
	main(process.argv.slice(2));
} catch (error) {
	console.error(`dsh-session-prune: ${error.message}`);
	process.exitCode = 1;
}
