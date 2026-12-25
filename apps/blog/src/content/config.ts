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
    // Letter layout: folder with encrypted polaroid photos (see scripts/encrypt-photos.mjs).
    photoVault: z.string().optional(),
    // Letter layout: the photo vault also holds locked sections that follow
    // the letter (see components/LetterChapters.astro, scripts/encrypt-lyss.mjs).
    vaultChapters: z.boolean().default(false),
    // Static link card for a tweet, shown at the end of a letter. Static on
    // purpose: no X embed script, so visits aren't reported to X.
    tweet: z
      .object({
        url: z.string().url(),
        author: z.string(),
        handle: z.string(),
        text: z.string(),
        date: z.coerce.date(),
        images: z.array(z.string()).default([]),
      })
      .optional(),
  }),
});

export const collections = { posts };
