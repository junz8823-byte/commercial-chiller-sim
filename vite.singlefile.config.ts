import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

/**
 * 单文件离线独立打包配置：
 * 将全部 JS / CSS 内联进唯一一个 HTML 文件，支持拷贝至任意 Windows / Mac 电脑
 * 无需 Node.js、无需联网，直接双击通过浏览器（Chrome / Edge）运行。
 */
export default defineConfig({
  plugins: [react(), tailwindcss(), viteSingleFile()],
  build: {
    outDir: 'dist-singlefile',
    emptyOutDir: true,
    cssCodeSplit: false,
    assetsInlineLimit: 100_000_000,
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
      },
    },
  },
});
