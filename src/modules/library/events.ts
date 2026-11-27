import { defineEvent } from '../../platform/outbox/event';

/**
 * The priest added a book and asked to tell its readers (S-082). After the commit the library
 * asks programs for a notification to each profile of the book's stages. Ids only.
 */
export const BookAdded = defineEvent<'library.book_added', { book_id: string }>(
  'library.book_added',
);
