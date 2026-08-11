#!/usr/bin/env node
// 提交前自检：所有扩展的 JS 能解析、manifest 是合法 JSON 且字段齐全、
// 共享文件在 Chrome 与 Firefox 目录之间没有漂移。
//
//   node tools/verify.mjs

import { execFileSync } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EXTENSION_DIRS = [
  "L站帖子查找增强",
  "L站帖子查找增强-火狐版",
  "L站帖子查找增强-谷歌版-2.5.1",
  "链动小铺货源增强筛选"
];

let failures = 0;

const fail = (message) => {
  failures += 1;
  console.log(`  [失败] ${message}`);
};

const collectJsFiles = async (dir) => {
  const entries = await readdir(path.join(ROOT, dir), { withFileTypes: true, recursive: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".js"))
    .map((entry) => path.relative(path.join(ROOT, dir), path.join(entry.parentPath ?? entry.path, entry.name)));
};

const checkJs = async (dir) => {
  const files = await collectJsFiles(dir);
  for (const file of files) {
    try {
      execFileSync(process.execPath, ["--check", path.join(ROOT, dir, file)], { stdio: "pipe" });
    } catch (error) {
      fail(`${dir}/${file} 语法错误：${String(error.stderr || error.message).trim().split("\n")[0]}`);
    }
  }
  return files.length;
};

const checkManifest = async (dir) => {
  const raw = await readFile(path.join(ROOT, dir, "manifest.json"), "utf8");
  let manifest;
  try {
    manifest = JSON.parse(raw);
  } catch (error) {
    fail(`${dir}/manifest.json 不是合法 JSON：${error.message}`);
    return null;
  }
  if (manifest.manifest_version !== 3) {
    fail(`${dir}/manifest.json 的 manifest_version 应为 3，实际为 ${manifest.manifest_version}`);
  }
  if (!manifest.version) {
    fail(`${dir}/manifest.json 缺少 version`);
  }
  // manifest 里引用到的文件必须真实存在，否则扩展加载会报错。
  const referenced = [
    ...Object.values(manifest.icons || {}),
    ...(manifest.background?.scripts || []),
    manifest.background?.service_worker,
    manifest.options_ui?.page,
    ...(manifest.content_scripts || []).flatMap((entry) => [...(entry.js || []), ...(entry.css || [])]),
    ...(manifest.web_accessible_resources || []).flatMap((entry) => entry.resources || [])
  ].filter(Boolean);
  for (const file of referenced) {
    try {
      await readFile(path.join(ROOT, dir, file));
    } catch (_) {
      fail(`${dir}/manifest.json 引用了不存在的文件：${file}`);
    }
  }
  // Firefox 不支持扩展 service worker，只声明 service_worker 的话后台脚本不会启动。
  const isFirefox = Boolean(manifest.browser_specific_settings?.gecko);
  if (isFirefox && manifest.background && !manifest.background.scripts) {
    fail(`${dir}/manifest.json 是 Firefox 构建，background 必须使用 scripts 而不是 service_worker`);
  }
  if (!isFirefox && manifest.background && !manifest.background.service_worker) {
    fail(`${dir}/manifest.json 是 Chromium 构建，background 必须使用 service_worker`);
  }
  return manifest;
};

const main = async () => {
  for (const dir of EXTENSION_DIRS) {
    const jsCount = await checkJs(dir);
    const manifest = await checkManifest(dir);
    console.log(`${dir}：${jsCount} 个 JS 文件${manifest?.version ? ` · v${manifest.version}` : ""}`);
  }

  console.log("\n加载冒烟测试：");
  try {
    execFileSync(process.execPath, [path.join(ROOT, "tools", "smoke-load.mjs")], { stdio: "inherit" });
  } catch (_) {
    failures += 1;
  }

  console.log("\n共享文件漂移校验：");
  try {
    execFileSync(process.execPath, [path.join(ROOT, "tools", "sync-shared.mjs"), "--check"], { stdio: "inherit" });
  } catch (_) {
    failures += 1;
  }

  console.log(failures ? `\n自检未通过：${failures} 项问题。` : "\n自检通过。");
  process.exitCode = failures ? 1 : 0;
};

main().catch((error) => {
  console.error(`自检执行失败：${error.message}`);
  process.exitCode = 1;
});
