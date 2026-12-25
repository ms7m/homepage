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
    // Letter layout: full-screen sections after the letter, entered with a bit
    // of scroll resistance (see components/LetterChapters.astro).
    chapters: z
      .array(
        z.discriminatedUnion("kind", [
          z.object({ kind: z.literal("title"), title: z.string(), subtitle: z.string().optional() }),
          z.object({
            kind: z.literal("photos"),
            title: z.string(),
            subtitle: z.string().optional(),
            photos: z.array(z.string()),
          }),
          z.object({
            kind: z.literal("places"),
            title: z.string(),
            subtitle: z.string().optional(),
            places: z.array(
              z.object({
                name: z.string(),
                meta: z.string(),
                url: z.string().url(),
                image: z.string(),
                // A note on the back of the card; tapping the card flips it.
                memo: z.string().optional(),
              }),
            ),
          }),
        ]),
      )
      .default([]),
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
