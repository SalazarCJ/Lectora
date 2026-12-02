// Re-exporta los tipos de formato sin acoplar los parsers a drizzle (los tests corren en Node).
export const BOOK_FORMATS = ['pdf', 'epub', 'txt', 'cbz', 'mobi'] as const;
export type BookFormat = (typeof BOOK_FORMATS)[number];
