import fs from "node:fs";
import path from "node:path";

const sourceDir = path.resolve(process.cwd(), "node_modules/@mediapipe/tasks-vision/wasm");
const targetDir = path.resolve(process.cwd(), "public/wasm");

if (!fs.existsSync(sourceDir)) {
  console.warn("[postinstall] @mediapipe/tasks-vision/wasm not found, skipping copy.");
  process.exit(0);
}

fs.mkdirSync(targetDir, { recursive: true });
for (const entry of fs.readdirSync(sourceDir)) {
  const src = path.join(sourceDir, entry);
  const dst = path.join(targetDir, entry);
  if (fs.statSync(src).isFile()) {
    fs.copyFileSync(src, dst);
  }
}

console.log(`[postinstall] Copied MediaPipe WASM files to ${targetDir}`);
