/**
 * 以"盘符大写"的工作目录启动 Vitest。
 *
 * ## 为什么需要这个包装器
 *
 * Windows 上 Node 的 ESM 模块缓存**按 URL 区分大小写**。Vitest 5.1.0 会把
 * 测试文件里的 `import ... from 'vitest'` 外部化成一个 `file://` URL，而 Vite
 * 解析路径时用的是**大写盘符**（例如 `D:/...`），Node 自己加载 Vitest 时用的
 * 却是**当前工作目录的盘符大小写**（Git Bash 下通常是 `d:/...`）。
 *
 * 两个 URL 指向同一个文件，却在 Node 的模块缓存里是**两个模块实例**。于是
 * 测试文件拿到的 `describe` 与收集阶段用的 `describe` 不是同一份，收集上下文
 * （runner）丢失，表现为：
 *
 * - `TypeError: Cannot read properties of undefined (reading 'config')`
 * - `Error: Vitest failed to find the runner. ...`
 *
 * 这个现象与测试代码无关，只要工作目录的盘符大小写与 Vite 的规范形式不一致
 * 就会复现（Vitest 4.1.12 同样复现）。
 *
 * ## 做法
 *
 * 用**大写盘符**的绝对路径启动 Vitest，并让子进程的工作目录也是同一个路径。
 * 这样 Node 与 Vite 得到的 URL 完全一致，模块实例也就只有一份。
 *
 * 非 Windows 平台不受影响，直接原样启动。
 *
 * 用法：`node scripts/run-tests.mjs [传给 vitest 的参数...]`
 */

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(scriptDir, '..');

/** 把盘符规范成大写；其它部分保持原样。 */
function normalizeRoot(target) {
	return /^[a-z]:/.test(target) ? target[0].toUpperCase() + target.slice(1) : target;
}

const normalizedRoot = normalizeRoot(projectRoot);
const vitestBin = path.join(normalizedRoot, 'node_modules', 'vitest', 'vitest.mjs');

const child = spawn(process.execPath, [vitestBin, ...process.argv.slice(2)], {
	cwd: normalizedRoot,
	stdio: 'inherit',
});

child.on('error', (error) => {
	console.error(`[run-tests] 无法启动 Vitest：${error.message}`);
	process.exit(1);
});

child.on('exit', (code, signal) => {
	if (signal) {
		console.error(`[run-tests] Vitest 被信号 ${signal} 终止`);
		process.exit(1);
	}
	process.exit(code ?? 1);
});
