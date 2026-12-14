import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';

const repository = process.env.GITHUB_REPOSITORY?.split('/')[1] ?? 'sast-tool-comparison';
const owner = process.env.GITHUB_REPOSITORY_OWNER;
const base =
  owner && repository.toLowerCase() === `${owner.toLowerCase()}.github.io` ? '/' : `/${repository}`;

export default defineConfig({
  site: owner ? `https://${owner}.github.io` : undefined,
  base,
  output: 'static',
  trailingSlash: 'always',
  vite: { plugins: [tailwindcss()] },
});
