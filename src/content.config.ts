import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { toolSchema } from './lib/tool-schema';

const tools = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/data/tools' }),
  schema: toolSchema,
});

export const collections = { tools };
