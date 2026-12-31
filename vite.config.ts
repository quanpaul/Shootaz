import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
export default defineConfig({
  base: './',
  assetsInclude: ['**/*.bin'], // the saved character bodies
  plugins: [viteSingleFile()],
  build: { outDir: 'docs', emptyOutDir: true },
});
