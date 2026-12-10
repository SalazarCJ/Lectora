import { type ImageType } from './byte-source.ts';

export type ParsedCover = {
  bytes: Uint8Array;
  mediaType: string;
  ext: ImageType['ext'];
};

/** Resultado común de todos los parsers de formato. Todo es opcional: hay fallbacks. */
export type ParsedBookMetadata = {
  title?: string;
  author?: string;
  language?: string;
  description?: string;
  pageCount?: number;
  cover?: ParsedCover;
};
