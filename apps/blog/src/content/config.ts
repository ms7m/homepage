import { defineCollection, z } from "astro:content";

const posts = defineCollection({
  type: "content",
  schema: z.object({
    title: z.string(),
    description: z.string().optional(),
    pubDate: z.coerce.date(),
    updatedDate: z.coerce.date().optional(),
    tags: z.array(z.string()).default([]),
    draft: z.boolean().default(false),
    // Built and reachable at its URL, but kept off the index and out of search engines.
    unlisted: z.boolean().default(false),
    // "letter" renders with the minimal Letter layout (title + text only).
    layout: z.enum(["post", "letter"]).default("post"),
  }),
});

export const collections = { posts };
