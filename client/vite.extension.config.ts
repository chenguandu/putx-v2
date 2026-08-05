import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { copyFileSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';

const root = import.meta.dirname;

// 构建完成后整理产物：复制 Manifest / 后台脚本 / 正式图标（来源 extension/assets/icons）
// 说明：HTML 保留在 extension/ 子目录（Vite 按其位置计算相对资源路径，Manifest 引用带子目录）
function copyExtensionAssets(): Plugin {
  return {
    name: 'copy-extension-assets',
    closeBundle() {
      const out = path.join(root, 'dist-extension');

      // 复制正式图标（替代占位纯色块）
      const iconSrcDir = path.join(root, 'extension', 'assets', 'icons');
      const iconOutDir = path.join(out, 'icons');
      mkdirSync(iconOutDir, { recursive: true });
      for (const file of readdirSync(iconSrcDir)) {
        if (file.endsWith('.png')) {
          copyFileSync(path.join(iconSrcDir, file), path.join(iconOutDir, file));
        }
      }

      copyFileSync(path.join(root, 'extension/manifest.json'), path.join(out, 'manifest.json'));
      copyFileSync(path.join(root, 'extension/background.js'), path.join(out, 'background.js'));
      console.log('✓ 产物整理完成：manifest / background / 正式图标就位');
    },
  };
}

export default defineConfig({
  plugins: [react(), copyExtensionAssets()],
  base: './', // 相对路径：chrome-extension:// 协议必需
  build: {
    outDir: 'dist-extension',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        newtab: path.join(root, 'extension/newtab.html'),
        options: path.join(root, 'extension/options.html'),
      },
    },
  },
});
