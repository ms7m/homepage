// Shapes for the sections that follow a letter (see LetterChapters.astro).

export type Place = {
  name: string;
  meta: string;
  url: string;
  image: string;
  memo?: string;
};

export type Chapter =
  | { kind: "title"; title: string; subtitle?: string }
  | { kind: "photos"; title: string; subtitle?: string; photos: string[] }
  | { kind: "places"; title: string; subtitle?: string; places: Place[] };
