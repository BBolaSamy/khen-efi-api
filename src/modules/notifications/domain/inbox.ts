/** A notification as the app shows it in its inbox. */
export interface InboxRecord {
  id: string;
  profileId: string;
  kind: string;
  title: string;
  body: string;
  data: Record<string, string>;
  createdAt: Date;
  readAt: Date | null;
}
