import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

const source = resolve(
  "node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs",
);

if (!existsSync(source)) {
  console.error(`[postbuild] pdf.js worker not found: ${source}`);
  process.exit(1);
}

const targets = [
  // 本地 public 目录，开发环境与静态托管使用
  resolve("public/pdf.worker.min.mjs"),
  // Next.js 构建产物，随 .next 一起部署，避免 EdgeOne 漏传 public
  resolve(".next/static/pdf.worker.min.mjs"),
  // .js 副本，规避部分静态托管对 .mjs MIME 类型处理不正确
  resolve(".next/static/pdf.worker.min.js"),
];

for (const target of targets) {
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(source, target);
  console.log(`[postbuild] copied pdf.js worker -> ${target}`);
}
