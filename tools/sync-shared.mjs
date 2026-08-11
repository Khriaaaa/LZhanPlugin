#!/usr/bin/env node
// L 站插件的 Chrome/Edge 版与 Firefox 版共用同一套源码，只有 manifest.json 因浏览器而异。
// 以 Chrome/Edge 目录为唯一来源同步到 Firefox 目录，避免同一个修复要手工改多遍而漂移。
//
//   node tools/sync-shared.mjs           以 Chrome/Edge 目录为准覆盖 Firefox 目录
//   node tools/sync-shared.mjs --check   只校验不写入，有差异时退出码为 1

import { createHash } from "node:crypto";
import { copyFile, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const CANONICAL = "L站帖子查找增强";
const SYNC_TARGETS = ["L站帖子查找增强-火狐版"];
// 已发布版本的冻结存档：只校验它没被改动，永不作为同步目标。
const FROZEN_ARCHIVES = [{ dir: "L站帖子查找增强-谷歌版-2.5.1", version: "2.5.1" }];

// manifest.json 不在此列：Firefox 需要 background.scripts 与 browser_specific_settings。
const SHARED_FILES = [
  "background.js",
  "content.js",
  "options.css",
  "options.html",
  "options.js",
  "styles.css",
  "icons/icon-16.png",
  "icons/icon-32.png",
  "icons/icon-48.png",
  "icons/icon-128.png"
];

const checkOnly = process.argv.includes("--check");

const hashOf = async (absolutePath) => {
  const buffer = await readFile(absolutePath);
  return createHash("sha256").update(buffer).digest("hex");
};

const manifestVersionOf = async (dir) => {
  const raw = await readFile(path.join(ROOT, dir, "manifest.json"), "utf8");
  return JSON.parse(raw).version;
};

const syncTarget = async (target) => {
  const drifted = [];
  for (const file of SHARED_FILES) {
    const source = path.join(ROOT, CANONICAL, file);
    const destination = path.join(ROOT, target, file);
    let destinationHash = "";
    try {
      destinationHash = await hashOf(destination);
    } catch (_) {
      // 目标文件缺失，按差异处理并补齐。
    }
    if (destinationHash === (await hashOf(source))) {
      continue;
    }
    drifted.push(file);
    if (!checkOnly) {
      await copyFile(source, destination);
    }
  }
  return drifted;
};

const main = async () => {
  const canonicalVersion = await manifestVersionOf(CANONICAL);
  console.log(`来源：${CANONICAL}（v${canonicalVersion}）`);

  let problems = 0;

  for (const target of SYNC_TARGETS) {
    const drifted = await syncTarget(target);
    const targetVersion = await manifestVersionOf(target);
    if (!drifted.length) {
      console.log(`  ${target}：${SHARED_FILES.length} 个共享文件一致`);
    } else if (checkOnly) {
      problems += drifted.length;
      console.log(`  ${target}：${drifted.length} 个文件与来源不一致 -> ${drifted.join(", ")}`);
    } else {
      console.log(`  ${target}：已同步 ${drifted.length} 个文件 -> ${drifted.join(", ")}`);
    }
    if (targetVersion !== canonicalVersion) {
      problems += 1;
      console.log(`  ${target}：manifest 版本为 ${targetVersion}，与来源 ${canonicalVersion} 不一致，请手动对齐`);
    }
  }

  for (const { dir, version } of FROZEN_ARCHIVES) {
    const archivedVersion = await manifestVersionOf(dir);
    if (archivedVersion !== version) {
      problems += 1;
      console.log(`  ${dir}：冻结存档应为 v${version}，实际为 v${archivedVersion}，它不该被修改`);
    } else {
      console.log(`  ${dir}：冻结存档 v${version} 未被改动`);
    }
  }

  if (problems) {
    console.log(checkOnly ? "\n校验未通过：请运行 node tools/sync-shared.mjs 后重新提交。" : "\n仍有需要手动处理的问题，见上。");
    process.exitCode = 1;
    return;
  }
  console.log("\n全部一致。");
};

main().catch((error) => {
  console.error(`同步失败：${error.message}`);
  process.exitCode = 1;
});
