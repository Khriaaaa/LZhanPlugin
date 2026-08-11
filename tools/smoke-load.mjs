#!/usr/bin/env node
// 冒烟测试：node --check 只验证语法，这里再确认两个 content script 在非目标站点上
// 能真正执行到「提前返回」而不抛异常（顶层引用错误、常量重复声明等只有执行才会暴露）。
//
//   node tools/smoke-load.mjs

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// 两个脚本都会先检查 hostname，用一个不匹配的域名让它们立刻返回。
const CASES = [
  { file: "L站帖子查找增强/content.js", hostname: "example.invalid" },
  { file: "链动小铺货源增强筛选/content.js", hostname: "example.invalid" }
];

const makeSandbox = (hostname) => {
  const noop = () => undefined;
  const storage = {
    getItem: () => null,
    setItem: noop,
    removeItem: noop
  };
  const sandbox = {
    console,
    location: { hostname, pathname: "/", href: `https://${hostname}/`, origin: `https://${hostname}` },
    localStorage: storage,
    document: {
      getElementById: () => null,
      documentElement: null,
      body: null,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => ({ style: {}, dataset: {}, classList: { add: noop, remove: noop, toggle: noop } }),
      addEventListener: noop,
      removeEventListener: noop
    },
    setTimeout: noop,
    setInterval: noop,
    clearTimeout: noop,
    clearInterval: noop,
    matchMedia: () => ({ matches: false, addEventListener: noop, removeEventListener: noop }),
    indexedDB: undefined,
    fetch: () => Promise.reject(new Error("smoke test: no network")),
    chrome: { runtime: { getURL: (value) => value, onMessage: { addListener: noop } } }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  return sandbox;
};

let failures = 0;

for (const { file, hostname } of CASES) {
  const source = await readFile(path.join(ROOT, file), "utf8");
  try {
    vm.runInNewContext(source, makeSandbox(hostname), { filename: file, timeout: 5000 });
    console.log(`${file}：在 ${hostname} 上正常提前返回`);
  } catch (error) {
    failures += 1;
    console.log(`${file}：执行抛出异常 -> ${error.message}`);
  }
}

console.log(failures ? `\n冒烟测试未通过：${failures} 项。` : "\n冒烟测试通过。");
process.exitCode = failures ? 1 : 0;
